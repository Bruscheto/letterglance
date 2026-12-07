import { htmlToParagraphs, textToParagraphs } from "./mailBody.js";
import { RECONNECT_MESSAGE, accountToken, forgetAccountToken } from "./accountAuth.js";

const base = "https://gmail.googleapis.com/gmail/v1/users/me/";

export async function withDeadline(promise, ms, message) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(message)), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

let pendingToken;
async function getToken(account) {
  if (account !== "primary") return accountToken(account);
  if (!pendingToken) {
    pendingToken = withDeadline(
      chrome.identity.getAuthToken({ interactive: false }).catch((error) => {
        throw new Error("Chrome sign-in: " + error.message);
      }),
      10000, "Chrome took too long to check your Google sign-in."
    ).finally(() => { pendingToken = undefined; });
  }
  return pendingToken;
}

export async function gmail(path, options = {}, account = "primary") {
  for (let attempt = 0; attempt < 2; attempt++) {
    const { token } = await getToken(account);
    const signal = AbortSignal.timeout(15000);
    let response;
    try {
      response = await fetch(base + path, {
        ...options, signal,
        headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        cache: "no-store",
      });
      if (response.ok) return await response.json();
    } catch (error) {
      if (signal.aborted) throw new Error("Gmail took too long to respond. Retry the inbox.");
      throw error;
    }
    if (response.status === 401 && account !== "primary") {
      // Google can revoke a token early; drop it and let accountToken renew it silently once.
      if (attempt === 0) {
        await forgetAccountToken(account);
        continue;
      }
      throw new Error(RECONNECT_MESSAGE);
    }
    if (response.status === 401 && attempt === 0) {
      await withDeadline(chrome.identity.removeCachedAuthToken({ token }), 10000, "Chrome could not refresh your Google sign-in.");
      continue;
    }
    if (!response.ok) {
      const message = response.status === 403
        ? "Gmail access was denied. Check the Gmail API and consent settings in your Google Cloud project."
        : "Gmail could not complete the request. Please try again.";
      throw Object.assign(new Error(message), { status: response.status });
    }

  }
}

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", apos: "'", nbsp: " " };

// The background service worker has no DOMParser, so fall back to the entities Gmail snippets actually use.
function decodeEntities(text) {
  if (typeof DOMParser !== "undefined") return new DOMParser().parseFromString(text, "text/html").documentElement.textContent || "";
  return text.replace(/&(#\d+|#x[\da-f]+|\w+);/gi, (match, code) => {
    if (ENTITIES[code.toLowerCase()]) return ENTITIES[code.toLowerCase()];
    if (code[0] === "#") return String.fromCodePoint(code[1] === "x" ? parseInt(code.slice(2), 16) : Number(code.slice(1)));
    return match;
  });
}

const AUTOMATED = /no-?reply|notifications?@|updates?@|news(letter)?@|mailer|orders?@|billing@|receipts?@/i;

export function isAutomated(email = "") {
  return AUTOMATED.test(email);
}

function parseFrom(value = "") {
  const match = value.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/);
  if (match) return { name: match[1].trim() || match[2], email: match[2] };
  return { name: value.trim() || "Unknown sender", email: value.trim() };
}

/** Unread and total counts for the inbox. Works with the gmail.labels scope alone. */
export async function loadCounts(account = "primary") {
  const inbox = await gmail("labels/INBOX", {}, account);
  return { unread: inbox.messagesUnread || 0, total: inbox.messagesTotal || 0 };
}

export async function listUnread(account = "primary", max = 10) {
  const page = await gmail(`messages?labelIds=INBOX&labelIds=UNREAD&maxResults=${max}`, {}, account);
  return page.messages || [];
}

export async function loadMessage(id, account = "primary") {
  const item = await gmail("messages/" + encodeURIComponent(id) +
    "?format=metadata&metadataHeaders=Subject&metadataHeaders=From", {}, account);
  const header = name => item.payload?.headers?.find(h => h.name.toLowerCase() === name)?.value;
  return {
    id, threadId: item.threadId, accountId: account,
    subject: header("subject") || "(No subject)",
    from: parseFrom(header("from")),
    snippet: decodeEntities(item.snippet || ""),
    receivedAt: Number(item.internalDate),
    unread: (item.labelIds || []).includes("UNREAD"),
  };
}

export async function loadInbox(account = "primary") {
  const [profile, counts, page] = await Promise.all([
    gmail("profile", {}, account), loadCounts(account), listUnread(account),
  ]);
  const messages = await Promise.all(page.map(({ id }) => loadMessage(id, account)));
  return { email: profile.emailAddress, total: counts.unread, messages };
}

function decodeBase64Url(data) {
  const binary = atob(data.replace(/-/g, "+").replace(/_/g, "/"));
  return new TextDecoder().decode(Uint8Array.from(binary, (c) => c.charCodeAt(0)));
}

function findPart(part, type) {
  if (!part) return null;
  if (part.mimeType === type && part.body?.data) return part;
  for (const child of part.parts || []) {
    const found = findPart(child, type);
    if (found) return found;
  }
  return null;
}

/**
 * The message as paragraphs of text and link segments, for the in-popup preview.
 * HTML is preferred because it keeps link text ("Verify your email") and layout breaks.
 */
export async function loadBody(id, account = "primary") {
  const item = await gmail("messages/" + encodeURIComponent(id) + "?format=full", {}, account);
  const html = findPart(item.payload, "text/html");
  if (html) {
    const paragraphs = htmlToParagraphs(decodeBase64Url(html.body.data));
    if (paragraphs.length) return paragraphs;
  }
  const plain = findPart(item.payload, "text/plain");
  return textToParagraphs(plain ? decodeBase64Url(plain.body.data) : decodeEntities(item.snippet || ""));
}

function modify(id, body, account) {
  return gmail("messages/" + encodeURIComponent(id) + "/modify", { method: "POST", body: JSON.stringify(body) }, account);
}

export function changeRead(id, read, account = "primary") {
  return modify(id, read ? { removeLabelIds: ["UNREAD"] } : { addLabelIds: ["UNREAD"] }, account);
}

export function changeArchived(id, archived, account = "primary") {
  return modify(id, archived ? { removeLabelIds: ["INBOX"] } : { addLabelIds: ["INBOX"] }, account);
}
