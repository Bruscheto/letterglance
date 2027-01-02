import { knownKey } from "../src/shared/messageKey.ts";
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

// ---- Fake Chrome and Gmail -------------------------------------------------
const env = {};

// The waits between retries pass a hundred times faster.
const realSetTimeout = globalThis.setTimeout;
globalThis.setTimeout = (run, ms = 0, ...args) => realSetTimeout(run, ms >= 1000 ? ms / 100 : ms, ...args);

// Higher ids arrived later, like Gmail's internalDate. Mail is addressed to the inbox's owner unless `to` says otherwise.
function message(id, name, email, subject, to) {
  return { id, threadId: "t" + id, from: `${name} <${email}>`, subject, to, receivedAt: 1_700_000_000_000 + Number(id) * 60_000 };
}

const grant = (email) => ({ ["grant:" + email]: { token: email, expires: Date.now() + 3_600_000 } });
const ME = "me@gmail.com";

function reset({ mail = {}, local = {}, forbidMessages = false, session = { ...grant(ME), ...grant("work@co.com") }, googleSignedIn = [], tokenOwner = null,
  sent = [], starred = [], labels = [], labelled = {} } = {}) {
  env.mail = mail; // accountId -> message[]
  // These tests count all unread and notify about mail from people unless they say otherwise; the "Needs you"
  // defaults have their own tests.
  env.local = structuredClone({ ...local, "lg:settings": { badge: "all", notify: "people", ...local["lg:settings"] } });
  env.failLookups = false; // sender history lookups answer with a server error
  env.sent = sent; // addresses the user has written to
  env.starred = starred; // senders whose mail the user starred
  env.labels = labels; // Gmail labels: { id, name }
  env.labelled = labelled; // label id -> message ids
  env.lookups = [];
  env.session = structuredClone(session);
  env.googleSignedIn = googleSignedIn; // accounts Google can renew silently
  env.tokenOwner = tokenOwner; // force silent sign-in to return another account's token
  env.authFlows = 0;
  env.badge = null;
  env.notifications = [];
  env.alarms = {};
  env.modified = [];
  env.forbidMessages = forbidMessages;
  env.detailFetches = 0;
  env.onList = null;
  env.hosts = new Set();
  env.batched = [];
  env.onLookup = null;
  env.offline = false;
  env.asked = []; // subjects in each request to the AI provider
  env.assistant = null; // () => the provider's answer
  env.chimes = 0;
  env.sentDrafts = [];
  env.draftStatus = 200; // what drafts/send answers
  env.draftLeft = () => 200; // what looking for the draft answers afterwards; 0 is no connection
  env.draftLooks = 0;
  env.spam = {}; // accountId -> message[] in spam, with optional extra headers
  env.spamReads = 0;
  env.browser = { left: 100, top: 50, width: 1200, state: "normal" }; // the browser window used last
  env.windows = []; // the popup in a window of its own
  env.told = []; // messages the worker sent to extension pages
  env.fail = null; // (path) => { status, reason } to answer with an error, or nothing
  env.refuseNotification = null; // (id) => true when Chrome refuses to show it
}

const ok = (body) => ({ ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) });

globalThis.fetch = async (url, options = {}) => {
  env.hosts.add(new URL(url, "chrome-extension://ext/").host);
  if (url.endsWith("account-picker.json")) return ok({ clientId: "web-client" });
  if (url.startsWith("https://api.openai.com/")) {
    env.asked.push([...JSON.parse(options.body).input.matchAll(/^Subject: (.*)$/gm)].map(([, subject]) => subject));
    return env.assistant();
  }
  if (env.offline) throw new TypeError("Failed to fetch");
  const token = options.headers.Authorization.slice("Bearer ".length);
  if (token === "stale") return { ok: false, status: 401, json: async () => ({}) };
  const inbox = env.mail[token] ?? [];
  const path = new URL(url).pathname.replace("/gmail/v1/users/me/", "");
  const failure = env.fail?.(path);
  if (failure) return { ok: false, status: failure.status, json: async () => ({ error: { errors: [{ reason: failure.reason }] } }) };
  if (path === "profile") return ok({ emailAddress: token });
  if (path === "labels/INBOX") return ok({ messagesUnread: inbox.length, messagesTotal: inbox.length + 20 });
  if (env.forbidMessages && path.startsWith("messages")) return { ok: false, status: 403, json: async () => ({}) };
  if (path === "drafts/send") {
    if (env.draftStatus !== 200) return { ok: false, status: env.draftStatus, json: async () => ({}), text: async () => "" };
    env.sentDrafts.push({ id: JSON.parse(options.body).id, token });
    return ok({ id: "sent" });
  }
  if (path.startsWith("drafts/")) {
    const status = env.draftLeft(++env.draftLooks);
    if (!status) throw new TypeError("Failed to fetch");
    return status === 200 ? ok({ id: path.slice("drafts/".length) }) : { ok: false, status, json: async () => ({}) };
  }
  if (path === "settings/sendAs") return ok({ sendAs: [{ sendAsEmail: token }] });
  if (path === "labels" && options.method === "POST") {
    const label = { id: "L" + (env.labels.length + 1), name: JSON.parse(options.body).name };
    env.labels.push(label);
    return ok(label);
  }
  if (path === "labels") return ok({ labels: env.labels });
  // Gmail answers batchModify with an empty body.
  if (path === "messages/batchModify") {
    env.batched.push(JSON.parse(options.body));
    return { ok: true, status: 204, text: async () => "" };
  }
  const params = new URL(url).searchParams;
  if (path === "messages" && params.get("q")) {
    const q = params.get("q");
    if (q === "has:attachment") {
      if (env.failLookups) return { ok: false, status: 503, json: async () => ({}), text: async () => "" };
      return ok({ messages: inbox.filter((m) => m.file).map((m) => ({ id: m.id, threadId: m.threadId })) });
    }
    env.lookups.push(q);
    env.onLookup?.();
    if (env.failLookups) return { ok: false, status: 503, json: async () => ({}), text: async () => "" };
    const sent = q.match(/^in:sent to:(.+)$/)?.[1];
    const starredFrom = q.match(/^from:(.+) is:starred$/)?.[1];
    const hit = sent ? env.sent.includes(sent) : starredFrom ? env.starred.includes(starredFrom) : false;
    return ok({ messages: hit ? [{ id: "found", threadId: "found" }] : [] });
  }
  if (path === "messages" && params.getAll("labelIds").includes("SPAM")) {
    env.spamReads += 1;
    return ok({ messages: (env.spam[token] ?? []).map((m) => ({ id: m.id, threadId: m.threadId })) });
  }
  const custom = params.getAll("labelIds").find((l) => !["INBOX", "UNREAD", "STARRED"].includes(l));
  if (path === "messages" && custom) {
    const ids = env.labelled[custom] ?? [];
    const limit = Number(params.get("maxResults"));
    return ok({ messages: ids.slice(0, limit).map((id) => ({ id, threadId: "t" + id })), nextPageToken: ids.length > limit ? "more" : undefined });
  }
  if (path === "messages") {
    const starredOnly = params.getAll("labelIds").includes("STARRED");
    const newestFirst = inbox.filter((m) => !starredOnly || m.labels?.includes("STARRED")).sort((a, b) => b.receivedAt - a.receivedAt).slice(0, Number(params.get("maxResults")));
    const listed = ok({ messages: newestFirst.map((m) => ({ id: m.id, threadId: m.threadId })) });
    if (!starredOnly) env.onList?.();
    return listed;
  }
  const modify = path.match(/^messages\/(.+)\/modify$/);
  if (modify) {
    env.modified.push({ id: modify[1], token, body: JSON.parse(options.body) });
    return ok({});
  }
  env.detailFetches += 1;
  const id = decodeURIComponent(path.slice("messages/".length));
  const m = inbox.find((x) => x.id === id) ?? env.spam[token]?.find((x) => x.id === id);
  return ok({
    threadId: m?.threadId, internalDate: String(m?.receivedAt ?? 1_700_000_000_000), snippet: "Hi &amp; hello",
    labelIds: m ? ["INBOX", "UNREAD", ...(m.labels ?? [])] : ["INBOX"],
    payload: { headers: [{ name: "From", value: m?.from ?? "" }, { name: "To", value: m?.to ?? token }, { name: "Subject", value: m?.subject ?? "" }, ...(m?.headers ?? [])] },
  });
};

// Each account's token is its id, so the fake Gmail can tell accounts apart.
globalThis.chrome = {
  identity: {
    getRedirectURL: () => "https://ext.chromiumapp.org/",
    launchWebAuthFlow: async ({ url, interactive }) => {
      env.authFlows += 1;
      const params = new URL(url).searchParams;
      const hint = params.get("login_hint");
      if (interactive || params.get("prompt") !== "none" || !env.googleSignedIn.includes(hint)) throw new Error("User interaction required.");
      return `https://ext.chromiumapp.org/#access_token=${env.tokenOwner ?? hint}&expires_in=3599&state=${params.get("state")}`;
    },
  },
  runtime: {
    ContextType: { OFFSCREEN_DOCUMENT: "OFFSCREEN_DOCUMENT" }, getContexts: async () => [{}],
    getURL: (path) => "chrome-extension://ext/" + path,
    sendMessage: async (message) => {
      if (message.type !== "play-mail-sound") {
        env.told.push(message);
        return undefined;
      }
      env.chimes += 1;
      return true;
    },
    onInstalled: { addListener() {} }, onStartup: { addListener() {} }, onMessage: { addListener() {} }, onConnect: { addListener() {} },
    getPlatformInfo: async () => ({}),
  },
  permissions: { contains: async () => true },
  storage: {
    session: {
      getKeys: async () => Object.keys(env.session),
      get: async (keys) => Object.fromEntries((keys === null ? Object.keys(env.session) : [keys].flat()).filter((k) => k in env.session)
        .map((k) => [k, structuredClone(env.session[k])])),
      set: async (patch) => Object.assign(env.session, structuredClone(patch)),
      remove: async (keys) => [keys].flat().forEach((key) => delete env.session[key]),
    },
    onChanged: { addListener() {} },
    local: {
      get: async (keys) => Object.fromEntries((keys === null ? Object.keys(env.local) : [keys].flat()).filter((k) => k in env.local)
        .map((k) => [k, structuredClone(env.local[k])])),
      set: async (patch) => Object.assign(env.local, structuredClone(patch)),
      remove: async (keys) => [keys].flat().forEach((k) => delete env.local[k]),
    },
  },
  alarms: {
    create: async (name, info) => { env.alarms[name] = info; },
    clear: async (name) => delete env.alarms[name],
    get: async (name) => env.alarms[name],
    onAlarm: { addListener() {} },
  },
  action: {
    setBadgeText: async ({ text }) => { env.badge = text; }, setBadgeBackgroundColor: async () => {},
    setTitle: async ({ title }) => { env.title = title; },
  },
  notifications: {
    create: async (id, options) => {
      if (env.refuseNotification?.(id)) throw new Error("Unable to show the notification.");
      env.notifications.push({ id, ...options });
    },
    clear: async () => {},
    onClicked: { addListener() {} }, onButtonClicked: { addListener() {} },
  },
  tabs: { create: async ({ url }) => { env.opened = url; } },
  commands: { onCommand: { addListener() {} } },
  windows: {
    getLastFocused: async () => env.browser,
    get: async (id) => {
      const found = env.windows.find((w) => w.id === id);
      if (!found) throw new Error("No window with id: " + id);
      return found;
    },
    create: async (options) => {
      if (options.left > 3000) throw new Error("Invalid value for bounds.");
      const created = { ...options, id: env.windows.length + 1 };
      env.windows.push(created);
      return created;
    },
    update: async (id, patch) => Object.assign(env.windows.find((w) => w.id === id), patch),
  },
  offscreen: { Reason: { AUDIO_PLAYBACK: "AUDIO_PLAYBACK" }, createDocument: async () => {} },
};

const { checkMail, chimeFor, markReadFromNotification, openFromNotification, updateToolbarTitle, wakeSnoozed } = await import("../src/extension/checker.ts");
const { addSnooze } = await import("../src/shared/store.ts");
const { contextFrom, setSenderMark } = await import("../src/gmail/glance.ts");
const { runOutbox, tellUnsent } = await import("../src/extension/outbox.ts");
const { toggleQuickWindow } = await import("../src/extension/quickWindow.ts");
const { checkSpam } = await import("../src/extension/spamCheck.ts");
const { forgetJudged, judgeForPopup } = await import("../src/extension/judging.ts");
const { toStored } = await import("../src/ai/store.ts");
const { generateVaultKey } = await import("../src/ai/vault.ts");
const { addPending, forgetPending, listPending, listUnsent, takePending } = await import("../src/shared/outbox.ts");

const ACCOUNTS = [
  { id: ME, label: "Personal", email: "me@gmail.com", badge: true, notify: true },
  { id: "work@co.com", label: "Work", email: "work@co.com", badge: true, notify: true },
];
const priya = message("1", "Priya", "priya@co.com", "Design review");
const receipt = message("2", "Shop", "orders@shop.com", "Your order");
const jamie = message("3", "Jamie", "jamie@gmail.com", "Hike?");

beforeEach(() => reset());

test("first check sets the badge without notifying about existing mail", async () => {
  reset({ mail: { [ME]: [jamie], "work@co.com": [priya, receipt] }, local: { "lg:accounts": ACCOUNTS } });
  await checkMail();
  assert.equal(env.badge, "3");
  assert.equal(env.notifications.length, 0);
});

test("a fresh install never asks Google for a token during background checks", async () => {
  reset({ mail: { [ME]: [jamie] } });
  assert.deepEqual(await checkMail(), []);
  assert.equal(env.authFlows, 0);
});

test("removing the last account clears the badge and stops checking mail", async () => {
  reset({ mail: { [ME]: [jamie] }, local: { "lg:accounts": [] } });
  env.badge = "1";
  assert.deepEqual(await checkMail(), []);
  assert.equal(env.badge, "");
  assert.equal(env.session["lg:inbox:" + ME], undefined);
});

test("new mail from people notifies; automated mail stays quiet by default", async () => {
  reset({ mail: { [ME]: [], "work@co.com": [] }, local: { "lg:accounts": ACCOUNTS } });
  await checkMail();
  env.mail["work@co.com"] = [priya, receipt];
  await checkMail();
  assert.deepEqual(env.notifications.map((n) => n.title), ["Priya"]);
  assert.equal(env.notifications[0].contextMessage, "Work");
  assert.equal(env.badge, "2");
});

test("muted accounts and Notify off send nothing", async () => {
  const muted = ACCOUNTS.map((a) => (a.id === "work@co.com" ? { ...a, notify: false } : a));
  reset({ mail: { [ME]: [], "work@co.com": [] }, local: { "lg:accounts": muted } });
  await checkMail();
  env.mail["work@co.com"] = [priya];
  env.mail[ME] = [jamie];
  await checkMail();
  assert.deepEqual(env.notifications.map((n) => n.title), ["Jamie"]);

  env.local["lg:settings"] = { badge: "all", notify: "off" };
  env.mail[ME] = [jamie, message("4", "Ana", "ana@gmail.com", "Lunch")];
  await checkMail();
  assert.equal(env.notifications.length, 1);
});

test("notifications and the toolbar title follow the interface language; sender and subject stay as written", async () => {
  const chinese = { "lg:accounts": ACCOUNTS, "lg:settings": { interfaceLanguage: "zh-Hans" } };
  reset({ mail: { [ME]: [], "work@co.com": [] }, local: chinese });
  await checkMail();
  env.mail["work@co.com"] = [priya];
  await checkMail();
  assert.equal(env.notifications[0].title, "Priya");
  assert.equal(env.notifications[0].message, "Design review");
  assert.deepEqual(env.notifications[0].buttons, [{ title: "标为已读" }]);
  await updateToolbarTitle();
  assert.equal(env.title, "打开 Letterglance");

  env.local["lg:settings"] = { ...env.local["lg:settings"], interfaceLanguage: "en" };
  env.mail[ME] = [jamie];
  await checkMail();
  assert.deepEqual(env.notifications.at(-1).buttons, [{ title: "Mark as read" }]);
  await updateToolbarTitle();
  assert.equal(env.title, "Open Letterglance");
});

test("quiet hours hold back notifications but not the badge", async () => {
  const hour = new Date().getHours();
  const quiet = { quietHours: true, quietFrom: hour, quietTo: (hour + 1) % 24 };
  reset({ mail: { [ME]: [], "work@co.com": [] }, local: { "lg:accounts": ACCOUNTS, "lg:settings": quiet } });
  await checkMail();
  env.mail["work@co.com"] = [priya];
  await checkMail();
  assert.equal(env.notifications.length, 0);
  assert.equal(env.badge, "1");

  env.local["lg:settings"] = { badge: "all", notify: "people", ...quiet, quietHours: false };
  env.mail[ME] = [jamie];
  await checkMail();
  assert.deepEqual(env.notifications.map((n) => n.title), ["Jamie"]);
});

test("badge follows the badge setting and per-account opt-out", async () => {
  const noWork = ACCOUNTS.map((a) => (a.id === "work@co.com" ? { ...a, badge: false } : a));
  reset({ mail: { [ME]: [jamie, receipt], "work@co.com": [priya] }, local: { "lg:accounts": noWork, "lg:settings": { badge: "people" } } });
  await checkMail();
  assert.equal(env.badge, "1");
  env.local["lg:settings"] = { badge: "off" };
  await checkMail();
  assert.equal(env.badge, "");
});

test("snoozed mail is left out of the badge and comes back with a reminder", async () => {
  reset({ mail: { [ME]: [jamie], "work@co.com": [priya] }, local: { "lg:accounts": ACCOUNTS } });
  await addSnooze({ id: "1", accountId: "work@co.com", threadId: "t1", subject: "Design review", from: { name: "Priya" } }, Date.now() + 1000);
  const key = knownKey("work@co.com", "1");
  assert.ok(env.alarms["snooze:" + key]);
  await checkMail();
  assert.equal(env.badge, "1");

  await wakeSnoozed(key);
  assert.equal(env.local["lg:snooze:" + key], undefined);
  assert.equal(env.notifications.at(-1).title, "Priya");
  assert.equal(env.notifications.at(-1).contextMessage, "Snoozed message in Work");
  assert.equal(env.badge, "2");
});

test("each check leaves the popup a snapshot and only fetches messages it has not seen", async () => {
  reset({ mail: { [ME]: [jamie], "work@co.com": [priya, receipt] }, local: { "lg:accounts": ACCOUNTS } });
  await checkMail();
  assert.deepEqual(env.session["lg:inbox:work@co.com"].messages.map((m) => m.subject), ["Your order", "Design review"]);
  assert.equal(env.session["lg:inbox:work@co.com"].total, 2);
  assert.equal(env.detailFetches, 3);

  env.mail[ME] = [jamie, message("4", "Ana", "ana@gmail.com", "Lunch")];
  await checkMail();
  assert.equal(env.detailFetches, 4, "only the new message is fetched");
  assert.deepEqual(env.notifications.map((n) => n.title), ["Ana"]);
});

test("older unread mail that resurfaces after newer mail is read does not notify", async () => {
  // Only the newest few unread are listed; Nina is older and waits below them.
  const nina = { ...message("0", "Nina", "nina@gmail.com", "Old thread"), receivedAt: jamie.receivedAt - 24 * 60 * 60_000 };
  reset({ mail: { [ME]: [jamie, priya] }, local: { "lg:accounts": [ACCOUNTS[0]] } });
  await checkMail();
  env.mail[ME] = [nina];
  await checkMail();
  assert.equal(env.notifications.length, 0);

  env.mail[ME] = [message("5", "Ana", "ana@gmail.com", "Lunch"), nina];
  await checkMail();
  assert.deepEqual(env.notifications.map((n) => n.title), ["Ana"]);
});

test("snoozes that wake at the same moment all come back", async () => {
  reset({ mail: { [ME]: [jamie, priya] }, local: { "lg:accounts": [ACCOUNTS[0]] } });
  const until = Date.now() + 1000;
  await addSnooze({ id: "3", accountId: ME, threadId: "t3" }, until);
  await addSnooze({ id: "1", accountId: ME, threadId: "t1" }, until);
  await Promise.all([wakeSnoozed(knownKey(ME, "3")), wakeSnoozed(knownKey(ME, "1"))]);
  assert.deepEqual(Object.keys(env.local).filter((k) => k.startsWith("lg:snooze:")), []);
  assert.deepEqual(env.notifications.map((n) => n.title).sort(), ["Jamie", "Priya"]);
  assert.equal(env.badge, "2");
});

test("a check requested while one is running runs again afterwards with the new state", async () => {
  reset({ mail: { [ME]: [jamie, priya] }, local: { "lg:accounts": [ACCOUNTS[0]] } });
  let second;
  env.onList = () => {
    // Priya's message is read elsewhere after the first check already counted it.
    env.onList = null;
    env.mail[ME] = [jamie];
    second = checkMail();
    assert.equal(checkMail(), second, "further requests share the queued check");
  };
  await checkMail();
  assert.equal(env.badge, "2", "the first check saw the old state");
  await second;
  assert.equal(env.badge, "1");
});

test("the worker schedules the mail check whenever it starts, if Chrome dropped the alarm", async () => {
  reset({ local: { "lg:accounts": [ACCOUNTS[0]] } });
  await import("../src/extension/background.ts");
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(env.alarms.check, { periodInMinutes: 0.5 });
});

test("an alarm left by a version with another interval is replaced", async () => {
  reset({ local: { "lg:accounts": [ACCOUNTS[0]] } });
  env.alarms.check = { periodInMinutes: 1 };
  await import("../src/extension/background.ts?updated");
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(env.alarms.check, { periodInMinutes: 0.5 });
});

test("the any-app shortcut opens one window, brings it back to the front and asks it to close", async () => {
  await Promise.all([toggleQuickWindow(), toggleQuickWindow()]);
  assert.equal(env.windows.length, 1);
  assert.deepEqual([env.windows[0].type, env.windows[0].left, env.windows[0].top], ["popup", 844, 134]);
  assert.deepEqual(env.told, [{ type: "quick-close" }]);
  env.windows[0].focused = false;
  await toggleQuickWindow();
  assert.equal(env.windows[0].focused, true);
  assert.equal(env.told.length, 1);
  env.windows[0].id = null; // closed by the user
  await toggleQuickWindow();
  assert.equal(env.windows.length, 2);
});

test("the any-app window still opens when its place is off screen or no browser window is open", async () => {
  env.browser = { left: 4000, top: 0, width: 1200, state: "normal" };
  await toggleQuickWindow();
  assert.equal(env.windows[0].left, undefined);
  env.session = {};
  env.browser = undefined;
  await toggleQuickWindow();
  assert.equal(env.windows.length, 2);
});

test("with only the labels scope the badge still works", async () => {
  reset({ mail: { [ME]: [jamie, priya] }, local: { "lg:accounts": [ACCOUNTS[0]] }, forbidMessages: true });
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
  reset({ mail: { [ME]: [jamie], "work@co.com": [priya] }, local: { "lg:accounts": ACCOUNTS }, session: grant(ME), googleSignedIn: ["work@co.com"] });
  await checkMail();
  assert.equal(env.badge, "2");
  assert.equal(env.session["grant:work@co.com"].token, "work@co.com");
  await checkMail();
  assert.equal(env.authFlows, 1, "the renewed token is reused");
});

test("an account that is signed out of Google is skipped, not counted", async () => {
  reset({ mail: { [ME]: [jamie], "work@co.com": [priya] }, local: { "lg:accounts": ACCOUNTS }, session: grant(ME) });
  await checkMail();
  assert.equal(env.badge, "1");
  assert.equal(env.session["grant:work@co.com"], undefined);
});

test("a silently returned token for a different account is rejected", async () => {
  reset({ mail: { [ME]: [], "work@co.com": [priya] }, local: { "lg:accounts": ACCOUNTS }, session: grant(ME), googleSignedIn: ["work@co.com"], tokenOwner: "other@co.com" });
  await checkMail();
  assert.equal(env.badge, "");
  assert.equal(env.session["grant:work@co.com"], undefined);
});

test("a token Google revoked early is replaced once and the check succeeds", async () => {
  reset({
    mail: { [ME]: [], "work@co.com": [priya] }, local: { "lg:accounts": ACCOUNTS },
    session: { ...grant(ME), "grant:work@co.com": { token: "stale", expires: Date.now() + 3_600_000 } }, googleSignedIn: ["work@co.com"],
  });
  await checkMail();
  assert.equal(env.badge, "1");
  assert.equal(env.session["grant:work@co.com"].token, "work@co.com");
});

test("the Needs you badge counts direct mail from people the user knows, until it is seen", async () => {
  const lunch = message("4", "Ana", "ana@gmail.com", "Lunch", "friends@lists.example");
  reset({
    mail: { [ME]: [jamie, lunch], "work@co.com": [priya, receipt] },
    local: { "lg:accounts": ACCOUNTS, "lg:settings": { badge: "needs" } },
    sent: ["priya@co.com", "ana@gmail.com"],
  });
  await checkMail();
  // Priya: written to before. Jamie: a stranger. Ana: not addressed to the user. The receipt: automated.
  assert.equal(env.badge, "1");
  assert.deepEqual(env.lookups.sort(), ["from:jamie@gmail.com is:starred", "in:sent to:jamie@gmail.com", "in:sent to:priya@co.com"]);

  env.session["lg:glanced"] = ["1"];
  await checkMail();
  assert.equal(env.badge, "");
  assert.equal(env.lookups.length, 3, "sender history is looked up once per browser session");
});

test("a sender marked Doesn't need me in Gmail stops counting; Always show counts even automated mail", async () => {
  reset({
    mail: { [ME]: [], "work@co.com": [priya, receipt] },
    local: { "lg:accounts": ACCOUNTS, "lg:settings": { badge: "needs" } },
    sent: ["priya@co.com"],
    labels: [{ id: "L1", name: "Letterglance/Doesn't need me" }, { id: "L2", name: "Letterglance/Always show" }],
    labelled: { L1: ["1"], L2: ["2"] },
  });
  await checkMail();
  assert.equal(env.badge, "1");
  const cache = env.session["lg:glance:work@co.com"];
  assert.deepEqual(Object.values(cache.marked).map((m) => [m.mark, m.from]).sort(), [["always", "orders@shop.com"], ["never", "priya@co.com"]]);
  assert.deepEqual(Object.keys(env.local).filter((key) => key.includes("glance")), [], "sender choices never go to disk");
});

test("Needs you notifications: mail from a correspondent notifies, other direct mail does not", async () => {
  const stranger = message("5", "Lee", "lee@gmail.com", "Coffee sometime?");
  reset({
    mail: { [ME]: [], "work@co.com": [] },
    local: { "lg:accounts": ACCOUNTS, "lg:settings": { badge: "needs", notify: "needs" } },
    sent: ["priya@co.com"],
  });
  await checkMail();
  env.mail = { [ME]: [stranger], "work@co.com": [priya, receipt] };
  await checkMail();
  assert.deepEqual(env.notifications.map((n) => n.title), ["Priya"]);
  assert.equal(env.badge, "1");
});

test("a sign-in code and a person's reply notify and count; an automatic reply doesn't", async () => {
  reset({ mail: { [ME]: [] }, local: { "lg:accounts": [ACCOUNTS[0]], "lg:settings": { badge: "needs", notify: "needs" } }, sent: ["office@school.example"] });
  await checkMail();
  const now = Date.now();
  env.mail[ME] = [
    { ...message("51", "Fieldnote", "no-reply@fieldnote.example", "Your verification code"), labels: ["CATEGORY_UPDATES"], receivedAt: now },
    { ...message("52", "Lee", "lee@gmail.com", "Re: Coffee"), headers: [{ name: "In-Reply-To", value: "<a@mail>" }], receivedAt: now },
    { ...message("53", "Office", "office@school.example", "Re: Form"), headers: [{ name: "Auto-Submitted", value: "auto-replied" }], receivedAt: now },
  ];
  await checkMail();
  assert.deepEqual(env.notifications.map((n) => n.title).sort(), ["Fieldnote", "Lee"]);
  assert.equal(env.badge, "2");
});

test("Needs you is the default, and a pinned automated sender still notifies", async () => {
  const order = message("7", "Shop", "orders@shop.com", "Order shipped");
  reset({
    mail: { [ME]: [], "work@co.com": [receipt] },
    local: { "lg:accounts": ACCOUNTS },
    labels: [{ id: "L2", name: "Letterglance/Always show" }],
    labelled: { L2: ["2"] },
  });
  delete env.local["lg:settings"].notify;
  await checkMail();
  env.mail["work@co.com"] = [priya, order, receipt];
  await checkMail();
  // Priya is a stranger here; the shop is pinned with Always show.
  assert.deepEqual(env.notifications.map((n) => n.title), ["Shop"]);
});

test("a reply from someone the user wrote to notifies even when Gmail files it under Updates", async () => {
  reset({ mail: { [ME]: [] }, local: { "lg:accounts": [ACCOUNTS[0]], "lg:settings": { notify: "needs" } }, sent: ["office@school.example"] });
  await checkMail();
  const filed = (id, name, email) => ({ ...message(id, name, email, "Re: Fee waiver"), labels: ["CATEGORY_UPDATES", "IMPORTANT"] });
  env.mail[ME] = [filed("41", "Admissions Office", "office@school.example"), filed("42", "Other School", "hello@other.example")];
  await checkMail();
  assert.deepEqual(env.notifications.map((n) => n.title), ["Admissions Office"]);
});

test("Needs you notifications wait out quiet hours like every other mode", async () => {
  const hour = new Date().getHours();
  const quiet = { badge: "needs", notify: "needs", quietHours: true, quietFrom: hour, quietTo: (hour + 1) % 24 };
  reset({ mail: { [ME]: [], "work@co.com": [] }, local: { "lg:accounts": ACCOUNTS, "lg:settings": quiet }, sent: ["priya@co.com"] });
  await checkMail();
  env.mail["work@co.com"] = [priya];
  await checkMail();
  assert.equal(env.notifications.length, 0);
  assert.equal(env.badge, "1");
});

test("when a sender lookup fails, Needs you still notifies direct mail from a person", async () => {
  reset({ mail: { [ME]: [], "work@co.com": [] }, local: { "lg:accounts": ACCOUNTS, "lg:settings": { notify: "needs" } } });
  await checkMail();
  env.failLookups = true;
  env.mail["work@co.com"] = [priya, receipt];
  await checkMail();
  assert.deepEqual(env.notifications.map((n) => n.title), ["Priya"]);
});

test("seen ids are dropped once the mail is no longer unread", async () => {
  reset({ mail: { [ME]: [], "work@co.com": [priya] }, local: { "lg:accounts": ACCOUNTS }, session: { ...grant(ME), ...grant("work@co.com"), "lg:glanced": ["1", "gone"] } });
  await checkMail();
  assert.deepEqual(env.session["lg:glanced"], ["1"]);
});

test("after a browser restart, mail that arrived meanwhile notifies and seen ids never go to disk", async () => {
  const late = message("6", "Lee", "lee@gmail.com", "While you were away");
  reset({ mail: { [ME]: [jamie] }, local: { "lg:accounts": [ACCOUNTS[0]] } });
  await checkMail();
  assert.deepEqual(Object.keys(env.session["lg:known"][ME]), ["3"]);
  assert.equal("lg:known" in env.local, false);

  // Chrome clears session memory when the browser closes.
  env.session = grant(ME);
  env.mail[ME] = [jamie, late];
  await checkMail();
  assert.deepEqual(env.notifications.map((n) => n.title), ["Lee"]);
});

test("background checks never reach an AI provider, even with Assist set up", async () => {
  const assist = { provider: "anthropic", model: "claude-opus-5-5", sealedKey: { iv: "aXY=", data: "ZGF0YQ==" }, consentVersion: 1, consentedAt: 1 };
  reset({ mail: { [ME]: [], "work@co.com": [] }, local: { "lg:accounts": ACCOUNTS, "lg:assist": assist } });
  await checkMail();
  env.mail["work@co.com"] = [priya, receipt];
  await checkMail();
  assert.equal(env.notifications.length, 1);
  assert.deepEqual([...env.hosts].filter((host) => !host.endsWith("googleapis.com") && host !== "ext"), []);
});

// Node has no IndexedDB; the vault only ever holds this one key.
const vault = await generateVaultKey();
const settled = (result) => {
  const request = { result };
  queueMicrotask(() => request.onsuccess());
  return request;
};
globalThis.indexedDB = { open: () => settled({ close() {}, transaction: () => ({ objectStore: () => ({ get: () => settled(vault) }) }) }) };

const judging = { setup: "openai:gpt-6-luna:1", language: "en", items: ["a", "b"].map((id) => ({
  key: "k:" + id, input: { from: "Office", subject: id, preview: "", arrived: "2027-01-01, today", facts: [] },
})) };
const ASSIST = await toStored({ provider: "openai", model: "gpt-6-luna", apiKey: "sk-test", consentVersion: 1, consentedAt: 1, judge: true }, vault);
const sorted = (kinds) => ({ ...ok({}), text: async () => "event: response.completed\ndata: " + JSON.stringify({ type: "response.completed", response: {
  output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify({ emails: kinds.map((kind, i) => ({ n: i + 1, kind, ask: "" })) }) }] }],
} }) + "\n\n" });
const until = async (isDone) => { while (!isDone()) await new Promise((resolve) => setImmediate(resolve)); };

test("an answer that comes after the popup closed is kept, and a popup opened meanwhile waits for it", async () => {
  reset({ local: { "lg:assist": ASSIST } });
  const answer = Promise.withResolvers();
  env.assistant = () => answer.promise;
  let isOpen = true;
  const first = judgeForPopup(judging, () => isOpen);
  await until(() => env.asked.length);
  isOpen = false;
  const second = judgeForPopup(judging, () => true);
  answer.resolve(sorted(["todo", "other"]));
  await Promise.all([first, second]);
  await judgeForPopup(judging, () => true);
  assert.deepEqual(env.asked, [["a", "b"]]);
  assert.deepEqual(env.session["lg:judged"].judged, { "k:a": { kind: "todo" }, "k:b": { kind: "other" } });
});

test("nothing is sent once the popup has closed, not even a retry", async () => {
  reset({ local: { "lg:assist": ASSIST } });
  let isOpen = true;
  env.assistant = () => {
    isOpen = false;
    return { ok: false, status: 503 };
  };
  await assert.rejects(judgeForPopup(judging, () => isOpen));
  assert.equal(env.asked.length, 1);
  reset({ local: { "lg:assist": ASSIST } });
  await assert.rejects(judgeForPopup(judging, () => false));
  assert.equal(env.asked.length, 0);
  assert.deepEqual(env.session["lg:judged"].tried, [], "asked again the next time the popup opens");
});

test("judging sends nothing when it is off or set up differently, and an answer to cleared mail is dropped", async () => {
  for (const assist of [{ ...ASSIST, judge: undefined }, { ...ASSIST, consentedAt: 2 }, { ...ASSIST, consentVersion: 0 }]) {
    reset({ local: { "lg:assist": assist } });
    await judgeForPopup(judging, () => true);
    assert.equal(env.asked.length, 0);
  }
  reset({ local: { "lg:assist": ASSIST } });
  const answer = Promise.withResolvers();
  env.assistant = () => answer.promise;
  const asked = judgeForPopup(judging, () => true);
  await until(() => env.asked.length);
  await forgetJudged();
  answer.resolve(sorted(["todo", "other"]));
  await asked;
  assert.deepEqual(env.session["lg:judged"].judged, {});
});

test("Assist waits for aliases and a complete, current list of excluded senders", async () => {
  reset({ mail: { [ME]: [jamie] }, local: { "lg:accounts": [ACCOUNTS[0]] } });
  const cache = () => env.session["lg:glance:" + ME];
  env.fail = (path) => path === "settings/sendAs" ? { status: 403 } : null;
  await checkMail();
  assert.deepEqual(cache().self, [ME], "local rules still have the main address");
  assert.equal(contextFrom(cache()).exclusionsReady, false);
  env.fail = null;
  await checkMail();
  assert.equal(contextFrom(cache()).exclusionsReady, true);
  cache().marksAt = Date.now() - 600_000;
  assert.equal(contextFrom(cache()).exclusionsReady, false);
  env.labels = [{ id: "L1", name: "Letterglance/Doesn't need me" }];
  env.labelled.L1 = Array.from({ length: 101 }, (_, i) => String(i));
  await checkMail();
  assert.equal(contextFrom(cache()).exclusionsReady, false, "Gmail reports another page of excluded senders");
});

test("a sender choice is saved in Gmail even though Gmail answers with an empty body", async () => {
  reset({ mail: { [ME]: [], "work@co.com": [priya] }, local: { "lg:accounts": ACCOUNTS } });
  const cache = await setSenderMark("work@co.com", { name: "Priya", email: "priya@co.com" }, "never", "1");
  assert.deepEqual(env.batched, [{ ids: ["1"], addLabelIds: ["L1"] }]);
  assert.deepEqual(cache.marked, { 1: { mark: "never", from: "priya@co.com" } });
  assert.deepEqual(env.session["lg:glance:work@co.com"].marked, cache.marked);
});

test("a sender choice saved while a check runs is not overwritten by the check", async () => {
  reset({
    mail: { [ME]: [], "work@co.com": [priya] },
    local: { "lg:accounts": ACCOUNTS, "lg:settings": { badge: "needs" } },
    sent: ["priya@co.com"],
  });
  // The popup saves "Doesn't need me" for Priya while the worker is looking up her history.
  env.onLookup = () => {
    env.onLookup = null;
    env.labels.push({ id: "L1", name: "Letterglance/Doesn't need me" });
    env.labelled.L1 = ["1"];
    const key = "lg:glance:work@co.com";
    env.session[key] = { ...(env.session[key] ?? { self: [], sent: {}, starred: {}, labels: {}, marksAt: 0 }),
      marked: { 1: { mark: "never", from: "priya@co.com" } }, marksEdited: 1 };
  };
  await checkMail();
  assert.deepEqual(env.session["lg:glance:work@co.com"].marked, { 1: { mark: "never", from: "priya@co.com" } });
  await checkMail();
  assert.equal(env.badge, "", "Priya no longer counts as needing the user");
});

test("the badge clears once every account needs signing in again, but survives a network hiccup", async () => {
  const work = [ACCOUNTS[1]];
  reset({ mail: { "work@co.com": [priya] }, local: { "lg:accounts": work } });
  await checkMail();
  assert.equal(env.badge, "1");

  env.offline = true;
  await checkMail();
  assert.equal(env.badge, "1", "offline, the last count stays");

  env.offline = false;
  delete env.session["grant:work@co.com"];
  await checkMail();
  assert.equal(env.badge, "");
});

test("mail the open popup already chimed for notifies silently, and one check chimes once for all accounts", async () => {
  const ana = message("10", "Ana", "ana@gmail.com", "Lunch");
  const sam = message("11", "Sam", "sam@co.com", "Notes");
  reset({ mail: { [ME]: [], "work@co.com": [] }, local: { "lg:accounts": ACCOUNTS } });
  await checkMail();
  env.mail = { [ME]: [ana], "work@co.com": [sam] };
  // Well past any chime an earlier test played.
  const realNow = Date.now;
  Date.now = () => realNow() + 60_000;
  await chimeFor([knownKey(ME, "10")], "oxygen").finally(() => { Date.now = realNow; });
  assert.equal(env.chimes, 1);
  await checkMail();
  assert.equal(env.chimes, 1, "Ana was chimed for by the popup; Sam shares the chime just played");
  assert.deepEqual(env.notifications.map((n) => [n.title, n.silent]), [["Ana", true], ["Sam", true]]);
});

// ---- Replies waiting out their Undo window ----------------------------------
const settle = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms));
const waiting = (draftId, dueIn, accountId = "work@co.com") =>
  ({ draftId, accountId, threadId: "t9", to: "Priya", dueAt: Date.now() + dueIn });

test("checking waiting replies reads only outbox values and also works without getKeys", async (t) => {
  reset();
  const session = chrome.storage.session;
  const get = t.mock.method(session, "get");
  assert.deepEqual(await listPending(), []);
  assert.equal(get.mock.callCount(), 0);
  await addPending(waiting("later", 5000));
  await addPending(waiting("first", 1000));
  const pending = await listPending();
  assert.deepEqual(pending.map((entry) => entry.draftId), ["first", "later"]);
  assert.deepEqual(get.mock.calls.map((call) => call.arguments), [[["lg:outbox:later", "lg:outbox:first"]]]);
  const { getKeys } = session;
  t.after(() => { session.getKeys = getKeys; });
  delete session.getKeys;
  assert.deepEqual(await listPending(), pending);
});

test("a reply whose window ended while the worker was stopped is sent as soon as it starts", async () => {
  reset({ local: { "lg:accounts": ACCOUNTS } });
  await addPending(waiting("d1", -5_000));
  await runOutbox();
  await settle();
  assert.deepEqual(env.sentDrafts, [{ id: "d1", token: "work@co.com" }]);
  assert.deepEqual(env.told, [{ type: "reply-sent", draftId: "d1" }], "an open popup hears that it went");
  assert.deepEqual(await listPending(), []);
  assert.equal(env.alarms.outbox, undefined, "nothing left to wake for");
});

test("an answered message is marked as read once its reply went, and only then", async () => {
  reset({ local: { "lg:accounts": ACCOUNTS } });
  await addPending({ ...waiting("d2", -1), messageId: "m9" });
  await runOutbox();
  await settle();
  assert.deepEqual(env.modified, [{ id: "m9", token: "work@co.com", body: { removeLabelIds: ["UNREAD"] } }]);
  assert.deepEqual(env.told, [{ type: "reply-sent", draftId: "d2" }, { type: "reply-read", draftId: "d2", accountId: "work@co.com", messageId: "m9" }]);

  reset({ local: { "lg:accounts": ACCOUNTS } });
  env.draftStatus = 500;
  await addPending({ ...waiting("d3", -1), messageId: "m9" });
  await runOutbox();
  await settle(150);
  assert.deepEqual(env.modified, []);
});

test("a reply waits for its window, with an alarm in case the worker stops", async () => {
  reset({ local: { "lg:accounts": ACCOUNTS } });
  const entry = waiting("d2", 60);
  await addPending(entry);
  await runOutbox();
  await runOutbox();
  assert.deepEqual(env.sentDrafts, [], "not before the window ends");
  assert.equal(env.alarms.outbox.when, entry.dueAt);
  await settle(120);
  assert.deepEqual(env.sentDrafts.map((d) => d.id), ["d2"], "sent once, however often the worker is woken");
});

test("Undo inside the window means nothing is sent", async () => {
  reset({ local: { "lg:accounts": ACCOUNTS } });
  await addPending(waiting("d3", 30));
  await runOutbox();
  assert.equal((await takePending("d3"))?.draftId, "d3");
  assert.equal(await takePending("d3"), null, "a second Undo finds nothing");
  await settle(80);
  assert.deepEqual(env.sentDrafts, []);
  assert.deepEqual(env.notifications, []);
});

test("a failed send leaves the draft and says so; a draft Undo already deleted stays quiet", async () => {
  reset({ local: { "lg:accounts": ACCOUNTS, "lg:settings": { notify: "off", quietHours: true, quietFrom: 0, quietTo: 23 } } });
  env.draftStatus = 500;
  await addPending(waiting("d4", -1));
  await runOutbox();
  await settle(150);
  assert.equal(env.notifications.length, 1, "shown even with notifications off: it is about the user's own reply");
  assert.equal(env.notifications[0].title, "Your reply to Priya wasn't sent");
  assert.match(env.notifications[0].id, /^msg\|work@co.com\|\|t9$/, "clicking it opens the thread");
  assert.deepEqual(env.told, [{ type: "reply-failed", draftId: "d4", unsure: false }]);

  reset({ local: { "lg:accounts": ACCOUNTS } });
  env.draftStatus = 404;
  await addPending(waiting("d5", -1));
  await runOutbox();
  await settle();
  assert.deepEqual(env.notifications, []);
  assert.deepEqual(env.told, []);
});

test("a send Gmail didn't confirm counts as sent once its draft is gone, and is never sent twice", async () => {
  // Gone at once, or only on the last look because Gmail was still at work.
  for (const gone of [1, 3]) {
    reset({ local: { "lg:accounts": ACCOUNTS } });
    env.draftStatus = 503;
    env.draftLeft = (look) => (look >= gone ? 404 : 200);
    await addPending({ ...waiting("d10", -1), messageId: "m9" });
    await runOutbox();
    await settle(150);
    assert.deepEqual(env.notifications, []);
    assert.deepEqual(env.told.map((m) => m.type), ["reply-sent", "reply-read"]);
    assert.equal(env.draftLooks, gone);
  }
});

test("a send nobody can confirm says so instead of claiming it failed", async () => {
  reset({ local: { "lg:accounts": ACCOUNTS } });
  env.draftStatus = 503;
  env.draftLeft = () => 0;
  await addPending({ ...waiting("d11", -1), messageId: "m9" });
  await runOutbox();
  await settle(150);
  assert.deepEqual(env.told, [{ type: "reply-failed", draftId: "d11", unsure: true }]);
  assert.deepEqual(env.notifications.map((n) => [n.title, n.message]),
    [["A reply may not have been sent", "Gmail didn't confirm your reply. Check Sent in Gmail before you send it again."]]);
  assert.deepEqual(env.modified, []);
});

test("a send Gmail refused is reported at once", async () => {
  reset({ local: { "lg:accounts": ACCOUNTS } });
  env.draftStatus = 400;
  await addPending(waiting("d12", -1));
  await runOutbox();
  await settle();
  assert.deepEqual(env.told, [{ type: "reply-failed", draftId: "d12", unsure: false }]);
  assert.equal(env.draftLooks, 0);
});

test("after a restart, a reply Chrome closed on is told about once, and its mark names only the account", async () => {
  reset({ local: { "lg:accounts": ACCOUNTS, "lg:settings": { notify: "off" } } });
  await addPending(waiting("d6", 5_000));
  const marks = () => Object.entries(env.local).filter(([key]) => key.startsWith("lg:unsent:"));
  assert.deepEqual(marks().map(([, value]) => value), [{ accountId: "work@co.com" }]);
  assert.match(marks()[0][0], /^lg:unsent:[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/, "a random name: no draft, conversation or person on disk");
  await tellUnsent();
  assert.deepEqual([await listUnsent(), env.notifications], [[], []], "still waiting, nothing to tell");

  env.session = {}; // Chrome closed
  await tellUnsent();
  await tellUnsent();
  assert.deepEqual(env.notifications.map((n) => [n.id, n.title]), [["drafts|work@co.com", "A reply may not have been sent"]]);
  assert.deepEqual(env.sentDrafts, [], "it isn't sent behind the user's back");
  await openFromNotification("drafts|work@co.com");
  assert.match(env.opened, /authuser=work%40co\.com#drafts$/);
  assert.deepEqual(marks(), []);

  // A removed account leaves nothing behind.
  await addPending(waiting("d7", 5_000, "gone@co.com"));
  env.session = {};
  env.notifications = [];
  await tellUnsent();
  assert.deepEqual([marks(), env.notifications], [[], []]);
});

test("a reply that was sent, refused or undone leaves no mark", async () => {
  for (const status of [200, 500, 404]) {
    reset({ local: { "lg:accounts": ACCOUNTS } });
    env.draftStatus = status;
    await addPending(waiting("d8", -1));
    await runOutbox();
    await settle(150);
    assert.deepEqual([...Object.keys(env.local), ...Object.keys(env.session)].filter((key) => /unsent|sending/.test(key)), [], "status " + status);
  }
  await addPending(waiting("d9", 5_000));
  await forgetPending(await takePending("d9"));
  env.session = {};
  assert.deepEqual(await listUnsent(), []);
});

test("a star changed in Gmail or here reaches mail the worker already knows", async () => {
  const mail = [{ ...priya, labels: [] }, { ...jamie, labels: ["STARRED"] }];
  reset({ mail: { [ME]: mail }, local: { "lg:accounts": [ACCOUNTS[0]] } });
  const stars = () => Object.fromEntries(env.session["lg:inbox:" + ME].messages.map((m) => [m.id, m.starred]));
  await checkMail();
  assert.deepEqual(stars(), { [priya.id]: false, [jamie.id]: true });
  const fetched = env.detailFetches;
  mail[0].labels = ["STARRED"];
  mail[1].labels = [];
  await checkMail();
  assert.deepEqual(stars(), { [priya.id]: true, [jamie.id]: false });
  assert.equal(env.detailFetches, fetched, "no message is read again for it");
});

test("same Gmail ID can be snoozed and woken independently in two accounts", async () => {
  const home = message("1", "Home", "home@example.invalid", "Home note");
  reset({ mail: { [ME]: [home], "work@co.com": [priya] }, local: { "lg:accounts": ACCOUNTS } });
  for (const account of ACCOUNTS) await addSnooze({ accountId: account.id, id: "1" }, Date.now() + 5000);
  await checkMail();
  assert.equal(env.badge, "");
  await wakeSnoozed(knownKey(ME, "1"));
  assert.equal(env.badge, "1");
  assert.equal(env.notifications.at(-1).title, "Home");
  await wakeSnoozed(knownKey("work@co.com", "1"));
  assert.equal(env.badge, "2");
  assert.equal(env.notifications.at(-1).title, "Priya");
});

test("legacy snooze alarms still wake only their original account", async () => {
  reset({ mail: { [ME]: [priya], "work@co.com": [priya] }, local: {
    "lg:accounts": ACCOUNTS, "lg:snooze:1": { accountId: "work@co.com", until: Date.now() + 5000 },
  } });
  await checkMail();
  assert.equal(env.badge, "1");
  await wakeSnoozed("1");
  assert.equal(env.badge, "2");
  assert.equal(env.notifications.at(-1).contextMessage, "Snoozed message in Work");
});

test("seeing a message in one account keeps its same-ID counterpart in the badge", async () => {
  reset({ mail: { [ME]: [priya], "work@co.com": [priya] }, sent: ["priya@co.com"],
    local: { "lg:accounts": ACCOUNTS, "lg:settings": { badge: "needs" } } });
  await checkMail();
  assert.equal(env.badge, "2");
  env.session["lg:glanced"] = [knownKey(ME, "1")];
  await checkMail();
  assert.equal(env.badge, "1");
  env.mail[ME] = [];
  await checkMail();
  assert.deepEqual(env.session["lg:glanced"], []);
});

test("background reads cannot restore an account removed during the check", async () => {
  reset({ mail: { [ME]: [jamie] }, local: { "lg:accounts": [ACCOUNTS[0]] } });
  env.onList = () => { env.local["lg:accounts"] = []; };
  await checkMail();
  assert.equal(env.session["lg:inbox:" + ME], undefined);
  assert.equal(env.session["lg:known"]?.[ME], undefined);
  assert.equal(env.session["lg:glance:" + ME], undefined);
});

// ---- Mail in spam -----------------------------------------------------------
const auth = (value) => ({ name: "Authentication-Results", value: "mx.google.com; " + value });
const spamMail = (id, name, email, subject, headers = []) => ({ ...message(id, name, email, subject), headers });
const club = spamMail("21", "Robotics Club", "hello@club.example", "Interview on Tuesday?");
const MINUTES = 60_000;
/** Lets the next check run without waiting 15 minutes. */
const spamIsDue = () => {
  for (const key of Object.keys(env.session)) if (key.startsWith("lg:spam:")) env.session[key].at -= 15 * MINUTES;
};
const spamIn = (account = ME) => env.session["lg:spam:" + account]?.matches.map((m) => m.id);

test("mail already in spam is listed without notifying; new matches notify once, also after a restart", async () => {
  reset({ local: { "lg:accounts": [ACCOUNTS[0]] } });
  env.spam[ME] = [club, spamMail("20", "Deals", "win@deals.example", "You won a phone")];
  await checkSpam();
  assert.deepEqual(spamIn(), ["21"]);
  assert.equal(env.notifications.length, 0, "the first check only lists");

  env.spam[ME] = [spamMail("22", "Acme Hiring", "jo@acme.example", "Interview for the internship"), ...env.spam[ME]];
  await checkSpam();
  assert.equal(env.spamReads, 1, "not due yet");
  spamIsDue();
  await checkSpam();
  assert.deepEqual(spamIn(), ["21", "22"]);
  assert.equal(env.notifications.length, 1);
  assert.equal(env.notifications[0].title, "In spam: Acme Hiring");
  assert.match(env.notifications[0].message, /haven't written to this sender before\nGmail couldn't confirm the sender/);

  env.session = grant(ME);
  await checkSpam();
  assert.deepEqual(spamIn().sort(), ["21", "22"], "the list comes back after a restart");
  assert.equal(env.notifications.length, 1);
});

test("strangers notify once a day at most; contacts always, unless their domain rejects the mail", async () => {
  reset({ local: { "lg:accounts": [ACCOUNTS[0]] }, sent: ["sam@co.com", "ana@bank.example"] });
  await checkSpam();
  const later = (id, ...rest) => ({ ...spamMail(id, ...rest), receivedAt: Date.now() + Number(id) * 1000 });
  env.spam[ME] = [
    later("31", "Club A", "a@club.example", "Interview times"), later("32", "Club B", "b@club.example", "Interview times"),
    later("33", "Sam", "sam@co.com", "Notes"), later("34", "Ana", "ana@bank.example", "Wire this today", [auth("dmarc=fail (p=REJECT sp=REJECT dis=QUARANTINE) header.from=bank.example")]),
  ];
  spamIsDue();
  await checkSpam();
  assert.deepEqual(spamIn().sort(), ["31", "32", "33", "34"]);
  assert.deepEqual(env.notifications.map((n) => n.title).sort(), ["In spam: Club B", "In spam: Sam"]);
});

test("spam follows the notification settings, stays out of the badge, and nothing is read with the check off", async () => {
  reset({ local: { "lg:accounts": [ACCOUNTS[0]], "lg:settings": { notify: "off" } } });
  await checkSpam();
  env.spam[ME] = [{ ...club, receivedAt: Date.now() + 1000 }];
  spamIsDue();
  await checkMail();
  await checkSpam();
  assert.deepEqual(spamIn(), ["21"]);
  assert.equal(env.notifications.length, 0);
  assert.equal(env.badge, "");

  env.local["lg:settings"].checkSpam = false;
  const reads = env.spamReads;
  await checkSpam();
  assert.equal(spamIn(), undefined);
  assert.deepEqual(env.local["lg:spamSeen"], {});
  assert.equal(env.spamReads, reads);
});

test("no sender, subject or id from spam reaches the disk, and a message that left spam leaves the list", async () => {
  reset({ local: { "lg:accounts": [ACCOUNTS[0]] } });
  env.spam[ME] = [club];
  await checkSpam();
  assert.deepEqual(env.local["lg:spamSeen"], { [ME]: { newest: club.receivedAt } });
  assert.doesNotMatch(JSON.stringify(env.local), /club|Interview|"21"/i);
  env.spam[ME] = [];
  spamIsDue();
  await checkSpam();
  assert.deepEqual(spamIn(), []);
});

test("an account that can't renew its sign-in says so once, rests, and is checked again as soon as it works", async () => {
  const times = async (count) => { for (let i = 0; i < count; i++) await checkMail(); };
  reset({ mail: { "work@co.com": [priya] }, local: { "lg:accounts": ACCOUNTS }, session: grant(ME) });
  await times(5);
  assert.equal(env.notifications.length, 0, "a few failures can be a hiccup");
  await times(1);
  assert.deepEqual(env.notifications.map((n) => n.title), ["Work is signed out"]);
  assert.deepEqual(Object.keys(env.session["lg:checkedAt"]), [ME], "only the account that was read has a time");
  await openFromNotification(env.notifications[0].id);
  assert.equal(env.opened, "chrome-extension://ext/add-account.html?email=work%40co.com");

  const asked = env.authFlows;
  await times(4);
  assert.equal(env.authFlows, asked, "Google is not asked on every check");
  env.session["lg:signinFailures"]["work@co.com"].at -= 5 * 60_000;
  await times(2);
  assert.equal(env.authFlows, asked + 1, "but again after five minutes");
  assert.equal(env.notifications.length, 1);

  Object.assign(env.session, grant("work@co.com"));
  await times(1);
  assert.equal(env.badge, "1", "signed in again, it is checked at once");
  delete env.session["grant:work@co.com"];
  await times(6);
  assert.equal(env.notifications.filter((n) => n.title === "Work is signed out").length, 2);
});

test("a signed-out account stays quiet when its notifications are off, and a network failure is not a sign-out", async () => {
  reset({ local: { "lg:accounts": [{ ...ACCOUNTS[1], notify: false }] }, session: {} });
  for (let i = 0; i < 7; i++) await checkMail();
  assert.equal(env.notifications.length, 0);
  assert.equal(env.session["lg:checkedAt"], undefined, "nothing was read");

  reset({ local: { "lg:accounts": [ACCOUNTS[1]] } });
  env.offline = true;
  for (let i = 0; i < 7; i++) await checkMail();
  assert.equal(env.notifications.length, 0);
});

test("a stalled sound does not hold back the notification", async () => {
  reset({ mail: { [ME]: [] }, local: { "lg:accounts": [ACCOUNTS[0]] } });
  await checkMail();
  const { sendMessage } = chrome.runtime;
  chrome.runtime.sendMessage = () => new Promise(() => {});
  const realNow = Date.now;
  Date.now = () => realNow() + 120_000; // past the gap in which arrivals share a chime
  env.mail[ME] = [message("90", "Mina", "mina@co.com", "Lunch?")];
  await checkMail().finally(() => { chrome.runtime.sendMessage = sendMessage; Date.now = realNow; });
  assert.deepEqual(env.notifications.map((n) => [n.title, n.silent]), [["Mina", false]]);
});

// ---- Mail that must not be missed ---------------------------------------------
const onlyMe = { "lg:accounts": [ACCOUNTS[0]] };
const needsOnly = { ...onlyMe, "lg:settings": { badge: "needs", notify: "needs" } };
const fromPriya = (id, patch = {}) => ({ ...message(id, "Priya", "priya@co.com", "Hi " + id), ...patch });
const ana = message("8", "Ana", "ana@gmail.com", "Lunch");
const notified = () => env.notifications.map((n) => n.title);
const snoozeKeys = () => Object.keys(env.local).filter((key) => key.startsWith("lg:snooze:"));

test("a stranger the user has since written to needs them from the next message on", async () => {
  reset({ mail: { [ME]: [] }, local: needsOnly });
  await checkMail();
  env.mail[ME] = [fromPriya("4")];
  await checkMail();
  assert.deepEqual(notified(), []);
  const lookups = env.lookups.length;
  await checkMail();
  assert.equal(env.lookups.length, lookups, "the same message is not looked up again");

  env.sent = ["priya@co.com"];
  env.mail[ME] = [fromPriya("5")];
  await checkMail();
  assert.deepEqual(notified(), ["Priya"]);
  assert.equal(env.badge, "1");
});

test("mail that needs the user is found under a pile of newer newsletters", async () => {
  reset({ mail: { [ME]: [] }, local: needsOnly, sent: ["priya@co.com"] });
  await checkMail();
  const newsletters = Array.from({ length: 30 }, (_, i) => message(String(20 + i), "News", "news@x.com", "Issue " + i));
  env.mail[ME] = [fromPriya("10"), ...newsletters];
  await checkMail();
  assert.equal(env.badge, "1");
  assert.deepEqual(notified(), ["Priya"]);
});

test("a snooze that comes due offline is kept, and reminds once Gmail answers again", async () => {
  reset({ mail: { [ME]: [jamie] }, local: onlyMe });
  await checkMail();
  await addSnooze({ id: "3", accountId: ME, threadId: "t3" }, Date.now());
  env.offline = true;
  await wakeSnoozed(knownKey(ME, "3"));
  assert.deepEqual(notified(), []);
  assert.equal(snoozeKeys().length, 1);

  env.offline = false;
  await checkMail();
  await checkMail();
  assert.deepEqual(notified(), ["Jamie"]);
  assert.equal(env.notifications[0].contextMessage, "Snoozed message in Personal");
  assert.deepEqual(snoozeKeys(), []);
});

test("a snooze whose alarm Chrome dropped comes back with the next check; one not due yet stays hidden", async () => {
  reset({ mail: { [ME]: [jamie, priya] }, local: onlyMe });
  await checkMail();
  await addSnooze({ id: "3", accountId: ME, threadId: "t3" }, Date.now() - 1000);
  await addSnooze({ id: "1", accountId: ME, threadId: "t1" }, Date.now() + 60_000);
  env.alarms = {};
  await checkMail();
  assert.equal(env.badge, "1");
  assert.deepEqual(notified(), ["Jamie"]);
  assert.deepEqual(snoozeKeys(), ["lg:snooze:" + knownKey(ME, "1")]);
});

test("a snoozed message deleted in Gmail ends its snooze without a reminder", async () => {
  reset({ mail: { [ME]: [] }, local: onlyMe });
  await addSnooze({ id: "3", accountId: ME, threadId: "t3" }, Date.now());
  env.fail = (path) => (path === "messages/3" ? { status: 404, reason: "notFound" } : null);
  await wakeSnoozed(knownKey(ME, "3"));
  assert.deepEqual(notified(), []);
  assert.deepEqual(snoozeKeys(), []);
});

test("mail Gmail lists late, or with the same arrival time as mail already seen, still notifies", async () => {
  reset({ mail: { [ME]: [jamie] }, local: onlyMe });
  await checkMail();
  const nine = fromPriya("9");
  env.mail[ME] = [nine, jamie];
  await checkMail();
  env.mail[ME] = [nine, ana, jamie];
  await checkMail();
  env.mail[ME] = [nine, { ...message("11", "Sam", "sam@co.com", "Notes"), receivedAt: nine.receivedAt }, ana, jamie];
  await checkMail();
  assert.deepEqual(notified(), ["Priya", "Ana", "Sam"]);
});

test("mail marked unread again does not notify a second time", async () => {
  reset({ mail: { [ME]: [] }, local: onlyMe });
  await checkMail();
  env.mail[ME] = [jamie];
  await checkMail();
  env.mail[ME] = [];
  await checkMail();
  env.mail[ME] = [jamie];
  await checkMail();
  assert.deepEqual(notified(), ["Jamie"]);
});

test("after a restart, mail that came to an empty inbox notifies and mail already seen does not", async () => {
  reset({ mail: { [ME]: [] }, local: onlyMe });
  await checkMail();
  env.session = grant(ME);
  env.mail[ME] = [ana];
  await checkMail();
  assert.deepEqual(notified(), ["Ana"]);
  env.session = grant(ME);
  await checkMail();
  assert.deepEqual(notified(), ["Ana"]);
});

test("a notification Chrome refuses costs no other mail its own, and is tried again", async () => {
  reset({ mail: { [ME]: [], "work@co.com": [] }, local: { "lg:accounts": ACCOUNTS } });
  await checkMail();
  env.mail = { [ME]: [jamie, ana], "work@co.com": [priya] };
  env.refuseNotification = (id) => id.includes("|3|");
  await checkMail();
  assert.deepEqual(notified(), ["Ana", "Priya"]);
  env.refuseNotification = null;
  await checkMail();
  await checkMail();
  assert.deepEqual(notified(), ["Ana", "Priya", "Jamie"]);
});

test("a rate limit is not a missing permission: the badge and what was seen stay as they were", async () => {
  for (const failure of [{ status: 403, reason: "rateLimitExceeded" }, { status: 429 }]) {
    reset({ mail: { [ME]: [fromPriya("4")] }, local: needsOnly, sent: ["priya@co.com"] });
    await checkMail();
    assert.equal(env.badge, "1");
    env.fail = (path) => (path === "messages" ? failure : null);
    await checkMail();
    assert.equal(env.badge, "1", "the last count stays");
    env.fail = null;
    env.session["lg:glanced"] = [knownKey(ME, "4")];
    await checkMail();
    env.fail = (path) => (path === "messages" ? failure : null);
    await checkMail();
    env.fail = null;
    await checkMail();
    assert.equal(env.badge, "", "seen mail does not count again");
  }
});

test("a read that hits a server error is tried again within the same check; a change is not", async () => {
  reset({ mail: { [ME]: [jamie] }, local: onlyMe });
  let failures = 2;
  env.fail = (path) => (path === "messages" && failures-- > 0 ? { status: 503 } : null);
  await checkMail();
  assert.equal(env.badge, "1");

  let changes = 0;
  env.fail = (path) => (path.endsWith("/modify") ? { status: 503, count: changes++ } : null);
  await assert.rejects(markReadFromNotification("msg|" + ME + "|3|t3"));
  assert.equal(changes, 1);
});

test("one message Gmail can't serve does not hold back the others, and notifies once it can", async () => {
  reset({ mail: { [ME]: [jamie] }, local: onlyMe });
  await checkMail();
  env.mail[ME] = [fromPriya("9"), ana, jamie];
  env.fail = (path) => (path === "messages/8" ? { status: 500 } : null);
  await checkMail();
  assert.deepEqual(notified(), ["Priya"]);
  env.fail = null;
  await checkMail();
  assert.deepEqual(notified(), ["Priya", "Ana"]);
});

test("offline with an expired token, the badge stays and the account is not called signed out", async () => {
  reset({ mail: { [ME]: [jamie] }, local: onlyMe, googleSignedIn: [ME] });
  await checkMail();
  delete env.session["grant:" + ME];
  env.offline = true;
  for (let i = 0; i < 7; i++) await checkMail();
  assert.equal(env.badge, "1");
  assert.deepEqual(notified(), []);
});

test("a sign-in page that did not load is a network failure, not a sign-out", async () => {
  reset({ mail: { [ME]: [jamie] }, local: onlyMe });
  await checkMail();
  delete env.session["grant:" + ME];
  const { launchWebAuthFlow } = chrome.identity;
  chrome.identity.launchWebAuthFlow = async () => { throw new Error("Authorization page could not be loaded."); };
  await checkMail().finally(() => { chrome.identity.launchWebAuthFlow = launchWebAuthFlow; });
  assert.equal(env.badge, "1");
});

test("mail sent to a dotted or tagged form of the user's address is sent to the user", async () => {
  for (const to of ["m.e@gmail.com", "Me+work@googlemail.com"]) {
    reset({ mail: { [ME]: [fromPriya("4", { to })] }, local: needsOnly, sent: ["priya@co.com"] });
    await checkMail();
    assert.equal(env.badge, "1", to);
  }
});

test("each account keeps the time it was last read, so a failing one is not hidden by the others", async () => {
  reset({ mail: { [ME]: [jamie], "work@co.com": [priya] }, local: { "lg:accounts": ACCOUNTS } });
  await checkMail();
  env.session["lg:checkedAt"] = { [ME]: 1, "work@co.com": 1, "gone@co.com": 1 };
  delete env.session["grant:work@co.com"];
  await checkMail();
  const times = env.session["lg:checkedAt"];
  assert.ok(times[ME] > 1);
  assert.equal(times["work@co.com"], 1);
  assert.equal("gone@co.com" in times, false);
});

test("mail the popup closed on before its sender was looked up still notifies", async () => {
  reset({ mail: { [ME]: [jamie] }, local: needsOnly, sent: ["priya@co.com"] });
  await checkMail();
  // What the popup leaves behind: its snapshot lists the message, but it was not marked as seen.
  env.mail[ME] = [fromPriya("9"), jamie];
  const snapshot = env.session["lg:inbox:" + ME];
  env.session["lg:inbox:" + ME] = { ...snapshot, total: 2, messages: [{ ...snapshot.messages[0], id: "9", receivedAt: fromPriya("9").receivedAt,
    from: { name: "Priya", email: "priya@co.com" }, subject: "Hi" }, ...snapshot.messages] };
  await checkMail();
  assert.deepEqual(notified(), ["Priya"]);
});
