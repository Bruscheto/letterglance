import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

// ---- Fake Chrome and Gmail -------------------------------------------------
const env = {};

function message(id, name, email, subject) {
  return { id, threadId: "t" + id, from: `${name} <${email}>`, subject };
}

const VALID_GRANT = { token: "work@co.com", expires: Date.now() + 3_600_000 };

function reset({ mail = {}, local = {}, forbidMessages = false, session = { "grant:work@co.com": VALID_GRANT }, googleSignedIn = [], tokenOwner = null } = {}) {
  env.mail = mail; // accountId -> message[]
  env.local = structuredClone(local);
  env.session = structuredClone(session);
  env.googleSignedIn = googleSignedIn; // accounts Google can renew silently
  env.tokenOwner = tokenOwner; // force silent sign-in to return another account's token
  env.authFlows = 0;
  env.badge = null;
  env.notifications = [];
  env.alarms = {};
  env.modified = [];
  env.forbidMessages = forbidMessages;
}

const ok = (body) => ({ ok: true, status: 200, json: async () => body });

globalThis.fetch = async (url, options = {}) => {
  if (url.endsWith("account-picker.json")) return ok({ clientId: "web-client" });
  const token = options.headers.Authorization.slice("Bearer ".length);
  if (token === "stale") return { ok: false, status: 401, json: async () => ({}) };
  const inbox = env.mail[token] ?? [];
  const path = new URL(url).pathname.replace("/gmail/v1/users/me/", "");
  if (path === "profile") return ok({ emailAddress: token === "primary" ? "me@gmail.com" : token });
  if (path === "labels/INBOX") return ok({ messagesUnread: inbox.length, messagesTotal: inbox.length + 20 });
  if (env.forbidMessages && path.startsWith("messages")) return { ok: false, status: 403, json: async () => ({}) };
  if (path === "messages") return ok({ messages: inbox.map((m) => ({ id: m.id, threadId: m.threadId })) });
  const modify = path.match(/^messages\/(.+)\/modify$/);
  if (modify) {
    env.modified.push({ id: modify[1], token, body: JSON.parse(options.body) });
    return ok({});
  }
  const id = decodeURIComponent(path.slice("messages/".length));
  const m = inbox.find((x) => x.id === id);
  return ok({
    threadId: m?.threadId, internalDate: "1700000000000", snippet: "Hi &amp; hello",
    labelIds: m ? ["INBOX", "UNREAD"] : ["INBOX"],
    payload: { headers: [{ name: "From", value: m?.from ?? "" }, { name: "Subject", value: m?.subject ?? "" }] },
  });
};

// Each account's token is its id, so the fake Gmail can tell accounts apart.
globalThis.chrome = {
  identity: {
    getAuthToken: async () => ({ token: "primary" }),
    removeCachedAuthToken: async () => {},
    getRedirectURL: () => "https://ext.chromiumapp.org/",
    launchWebAuthFlow: async ({ url, interactive }) => {
      env.authFlows += 1;
      const params = new URL(url).searchParams;
      const hint = params.get("login_hint");
      if (interactive || params.get("prompt") !== "none" || !env.googleSignedIn.includes(hint)) throw new Error("User interaction required.");
      return `https://ext.chromiumapp.org/#access_token=${env.tokenOwner ?? hint}&expires_in=3599&state=${params.get("state")}`;
    },
  },
  runtime: { getURL: (path) => "chrome-extension://ext/" + path },
  storage: {
    session: {
      get: async (key) => (key in env.session ? { [key]: structuredClone(env.session[key]) } : {}),
      set: async (patch) => Object.assign(env.session, structuredClone(patch)),
      remove: async (key) => delete env.session[key],
    },
    local: {
      get: async (keys) => Object.fromEntries(keys.filter((k) => k in env.local).map((k) => [k, structuredClone(env.local[k])])),
      set: async (patch) => Object.assign(env.local, structuredClone(patch)),
    },
  },
  alarms: { create: async (name, info) => { env.alarms[name] = info; }, clear: async (name) => delete env.alarms[name] },
  action: { setBadgeText: async ({ text }) => { env.badge = text; }, setBadgeBackgroundColor: async () => {} },
  notifications: { create: async (id, options) => env.notifications.push({ id, ...options }), clear: async () => {} },
  tabs: { create: async () => {} },
};

const { checkMail, markReadFromNotification, wakeSnoozed } = await import("../src/extension/checker.js");
const { addSnooze } = await import("../src/extension/storage.js");

const ACCOUNTS = [
  { id: "primary", label: "Personal", email: "me@gmail.com", badge: true, notify: true },
  { id: "work@co.com", label: "Work", email: "work@co.com", badge: true, notify: true },
];
const priya = message("1", "Priya", "priya@co.com", "Design review");
const receipt = message("2", "Shop", "orders@shop.com", "Your order");
const jamie = message("3", "Jamie", "jamie@gmail.com", "Hike?");

beforeEach(() => reset());

test("first check sets the badge without notifying about existing mail", async () => {
  reset({ mail: { primary: [jamie], "work@co.com": [priya, receipt] }, local: { "lg:accounts": ACCOUNTS } });
  await checkMail();
  assert.equal(env.badge, "3");
  assert.equal(env.notifications.length, 0);
});

test("new mail from people notifies; automated mail stays quiet by default", async () => {
  reset({ mail: { primary: [], "work@co.com": [] }, local: { "lg:accounts": ACCOUNTS } });
  await checkMail();
  env.mail["work@co.com"] = [priya, receipt];
  await checkMail();
  assert.deepEqual(env.notifications.map((n) => n.title), ["Priya"]);
  assert.equal(env.notifications[0].contextMessage, "Work");
  assert.equal(env.badge, "2");
});

test("muted accounts and Notify off send nothing", async () => {
  const muted = ACCOUNTS.map((a) => (a.id === "work@co.com" ? { ...a, notify: false } : a));
  reset({ mail: { primary: [], "work@co.com": [] }, local: { "lg:accounts": muted } });
  await checkMail();
  env.mail["work@co.com"] = [priya];
  env.mail.primary = [jamie];
  await checkMail();
  assert.deepEqual(env.notifications.map((n) => n.title), ["Jamie"]);

  env.local["lg:settings"] = { notify: "off" };
  env.mail.primary = [jamie, message("4", "Ana", "ana@gmail.com", "Lunch")];
  await checkMail();
  assert.equal(env.notifications.length, 1);
});

test("badge follows the badge setting and per-account opt-out", async () => {
  const noWork = ACCOUNTS.map((a) => (a.id === "work@co.com" ? { ...a, badge: false } : a));
  reset({ mail: { primary: [jamie, receipt], "work@co.com": [priya] }, local: { "lg:accounts": noWork, "lg:settings": { badge: "people" } } });
  await checkMail();
  assert.equal(env.badge, "1");
  env.local["lg:settings"] = { badge: "off" };
  await checkMail();
  assert.equal(env.badge, "");
});

test("snoozed mail is left out of the badge and comes back with a reminder", async () => {
  reset({ mail: { primary: [jamie], "work@co.com": [priya] }, local: { "lg:accounts": ACCOUNTS } });
  await addSnooze({ id: "1", accountId: "work@co.com", threadId: "t1", subject: "Design review", from: { name: "Priya" } }, Date.now() + 1000);
  assert.ok(env.alarms["snooze:1"]);
  await checkMail();
  assert.equal(env.badge, "1");

  await wakeSnoozed("1");
  assert.deepEqual(env.local["lg:snoozed"], {});
  assert.equal(env.notifications.at(-1).title, "Priya");
  assert.equal(env.notifications.at(-1).contextMessage, "Snoozed message in Work");
  assert.equal(env.badge, "2");
});

test("with only the labels scope the badge still works", async () => {
  reset({ mail: { primary: [jamie, priya] }, local: { "lg:accounts": [ACCOUNTS[0]] }, forbidMessages: true });
  await checkMail();
  assert.equal(env.badge, "2");
  assert.equal(env.notifications.length, 0);
});

test("Mark as read on a notification marks the message read in Gmail", async () => {
  reset({ mail: { "work@co.com": [priya] }, local: { "lg:accounts": ACCOUNTS } });
  await markReadFromNotification("msg|work@co.com|1|t1");
  assert.deepEqual(env.modified, [{ id: "1", token: "work@co.com", body: { removeLabelIds: ["UNREAD"] } }]);
});

test("an added account with no saved token is renewed silently after a reload", async () => {
  reset({ mail: { primary: [jamie], "work@co.com": [priya] }, local: { "lg:accounts": ACCOUNTS }, session: {}, googleSignedIn: ["work@co.com"] });
  await checkMail();
  assert.equal(env.badge, "2");
  assert.equal(env.session["grant:work@co.com"].token, "work@co.com");
  await checkMail();
  assert.equal(env.authFlows, 1, "the renewed token is reused");
});

test("an account that is signed out of Google is skipped, not counted", async () => {
  reset({ mail: { primary: [jamie], "work@co.com": [priya] }, local: { "lg:accounts": ACCOUNTS }, session: {} });
  await checkMail();
  assert.equal(env.badge, "1");
  assert.equal(env.session["grant:work@co.com"], undefined);
});

test("a silently returned token for a different account is rejected", async () => {
  reset({ mail: { primary: [], "work@co.com": [priya] }, local: { "lg:accounts": ACCOUNTS }, session: {}, googleSignedIn: ["work@co.com"], tokenOwner: "other@co.com" });
  await checkMail();
  assert.equal(env.badge, "");
  assert.equal(env.session["grant:work@co.com"], undefined);
});

test("a token Google revoked early is replaced once and the check succeeds", async () => {
  reset({
    mail: { primary: [], "work@co.com": [priya] }, local: { "lg:accounts": ACCOUNTS },
    session: { "grant:work@co.com": { token: "stale", expires: Date.now() + 3_600_000 } }, googleSignedIn: ["work@co.com"],
  });
  await checkMail();
  assert.equal(env.badge, "1");
  assert.equal(env.session["grant:work@co.com"].token, "work@co.com");
});
