import { knownKey } from "../src/shared/messageKey.ts";
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

// ---- Fake Chrome and Gmail -------------------------------------------------
const env = {};

// Higher ids arrived later, like Gmail's internalDate. Mail is addressed to the inbox's owner unless `to` says otherwise.
function message(id, name, email, subject, to) {
  return { id, threadId: "t" + id, from: `${name} <${email}>`, subject, to, receivedAt: 1_700_000_000_000 + Number(id) * 60_000 };
}
const ownAddress = (token) => (token === "primary" ? "me@gmail.com" : token);

const VALID_GRANT = { token: "work@co.com", expires: Date.now() + 3_600_000 };

function reset({ mail = {}, local = {}, forbidMessages = false, session = { "grant:work@co.com": VALID_GRANT }, googleSignedIn = [], tokenOwner = null,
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
  env.chromeTokenRequests = 0;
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
  env.chimes = 0;
  env.sentDrafts = [];
  env.draftStatus = 200; // what drafts/send answers
  env.told = []; // messages the worker sent to extension pages
}

const ok = (body) => ({ ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) });

globalThis.fetch = async (url, options = {}) => {
  env.hosts.add(new URL(url, "chrome-extension://ext/").host);
  if (url.endsWith("account-picker.json")) return ok({ clientId: "web-client" });
  if (env.offline) throw new TypeError("Failed to fetch");
  const token = options.headers.Authorization.slice("Bearer ".length);
  if (token === "stale") return { ok: false, status: 401, json: async () => ({}) };
  const inbox = env.mail[token] ?? [];
  const path = new URL(url).pathname.replace("/gmail/v1/users/me/", "");
  if (path === "profile") return ok({ emailAddress: token === "primary" ? "me@gmail.com" : token });
  if (path === "labels/INBOX") return ok({ messagesUnread: inbox.length, messagesTotal: inbox.length + 20 });
  if (env.forbidMessages && path.startsWith("messages")) return { ok: false, status: 403, json: async () => ({}) };
  if (path === "drafts/send") {
    if (env.draftStatus !== 200) return { ok: false, status: env.draftStatus, json: async () => ({}), text: async () => "" };
    env.sentDrafts.push({ id: JSON.parse(options.body).id, token });
    return ok({ id: "sent" });
  }
  if (path === "settings/sendAs") return ok({ sendAs: [{ sendAsEmail: ownAddress(token) }] });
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
    env.lookups.push(q);
    env.onLookup?.();
    if (env.failLookups) return { ok: false, status: 503, json: async () => ({}), text: async () => "" };
    const sent = q.match(/^in:sent to:(.+)$/)?.[1];
    const starredFrom = q.match(/^from:(.+) is:starred$/)?.[1];
    const hit = sent ? env.sent.includes(sent) : starredFrom ? env.starred.includes(starredFrom) : false;
    return ok({ messages: hit ? [{ id: "found", threadId: "found" }] : [] });
  }
  const custom = params.getAll("labelIds").find((l) => !["INBOX", "UNREAD", "STARRED"].includes(l));
  if (path === "messages" && custom) return ok({ messages: (env.labelled[custom] ?? []).map((id) => ({ id, threadId: "t" + id })) });
  if (path === "messages") {
    const listed = ok({ messages: inbox.map((m) => ({ id: m.id, threadId: m.threadId })) });
    env.onList?.();
    return listed;
  }
  const modify = path.match(/^messages\/(.+)\/modify$/);
  if (modify) {
    env.modified.push({ id: modify[1], token, body: JSON.parse(options.body) });
    return ok({});
  }
  env.detailFetches += 1;
  const id = decodeURIComponent(path.slice("messages/".length));
  const m = inbox.find((x) => x.id === id);
  return ok({
    threadId: m?.threadId, internalDate: String(m?.receivedAt ?? 1_700_000_000_000), snippet: "Hi &amp; hello",
    labelIds: m ? ["INBOX", "UNREAD"] : ["INBOX"],
    payload: { headers: [{ name: "From", value: m?.from ?? "" }, { name: "To", value: m?.to ?? ownAddress(token) }, { name: "Subject", value: m?.subject ?? "" }] },
  });
};

// Each account's token is its id, so the fake Gmail can tell accounts apart.
globalThis.chrome = {
  identity: {
    getAuthToken: async () => { env.chromeTokenRequests++; return { token: "primary" }; },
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
  runtime: {
    getURL: (path) => "chrome-extension://ext/" + path,
    sendMessage: async (message) => {
      if (message.type !== "play-mail-sound") {
        env.told.push(message);
        return undefined;
      }
      env.chimes += 1;
      return true;
    },
    onInstalled: { addListener() {} }, onStartup: { addListener() {} }, onMessage: { addListener() {} },
  },
  storage: {
    session: {
      get: async (key) => (key === null ? structuredClone(env.session)
        : key in env.session ? { [key]: structuredClone(env.session[key]) } : {}),
      set: async (patch) => Object.assign(env.session, structuredClone(patch)),
      remove: async (key) => delete env.session[key],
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
    create: async (id, options) => env.notifications.push({ id, ...options }), clear: async () => {},
    onClicked: { addListener() {} }, onButtonClicked: { addListener() {} },
  },
  tabs: { create: async () => {} },
  offscreen: { Reason: { AUDIO_PLAYBACK: "AUDIO_PLAYBACK" }, hasDocument: async () => true, createDocument: async () => {} },
};

const { checkMail, chimeFor, markReadFromNotification, updateToolbarTitle, wakeSnoozed } = await import("../src/extension/checker.ts");
const { addSnooze } = await import("../src/shared/store.ts");
const { setSenderMark } = await import("../src/gmail/glance.ts");
const { runOutbox } = await import("../src/extension/outbox.ts");
const { addPending, listPending, takePending } = await import("../src/shared/outbox.ts");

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

test("a fresh install never requests the Chrome token during background checks", async () => {
  reset({ mail: { primary: [jamie] } });
  assert.deepEqual(await checkMail(), []);
  assert.equal(env.chromeTokenRequests, 0);
});

test("removing the last account clears the badge and stops checking Chrome mail", async () => {
  reset({ mail: { primary: [jamie] }, local: { "lg:accounts": [] } });
  env.badge = "1";
  assert.deepEqual(await checkMail(), []);
  assert.equal(env.badge, "");
  assert.equal(env.session["lg:inbox:primary"], undefined);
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

  env.local["lg:settings"] = { badge: "all", notify: "off" };
  env.mail.primary = [jamie, message("4", "Ana", "ana@gmail.com", "Lunch")];
  await checkMail();
  assert.equal(env.notifications.length, 1);
});

test("notifications and the toolbar title follow the interface language; sender and subject stay as written", async () => {
  const chinese = { "lg:accounts": ACCOUNTS, "lg:settings": { interfaceLanguage: "zh-Hans" } };
  reset({ mail: { primary: [], "work@co.com": [] }, local: chinese });
  await checkMail();
  env.mail["work@co.com"] = [priya];
  await checkMail();
  assert.equal(env.notifications[0].title, "Priya");
  assert.equal(env.notifications[0].message, "Design review");
  assert.deepEqual(env.notifications[0].buttons, [{ title: "标为已读" }]);
  await updateToolbarTitle();
  assert.equal(env.title, "打开 Letterglance");

  env.local["lg:settings"] = { ...env.local["lg:settings"], interfaceLanguage: "en" };
  env.mail.primary = [jamie];
  await checkMail();
  assert.deepEqual(env.notifications.at(-1).buttons, [{ title: "Mark as read" }]);
  await updateToolbarTitle();
  assert.equal(env.title, "Open Letterglance");
});

test("quiet hours hold back notifications but not the badge", async () => {
  const hour = new Date().getHours();
  const quiet = { quietHours: true, quietFrom: hour, quietTo: (hour + 1) % 24 };
  reset({ mail: { primary: [], "work@co.com": [] }, local: { "lg:accounts": ACCOUNTS, "lg:settings": quiet } });
  await checkMail();
  env.mail["work@co.com"] = [priya];
  await checkMail();
  assert.equal(env.notifications.length, 0);
  assert.equal(env.badge, "1");

  env.local["lg:settings"] = { badge: "all", notify: "people", ...quiet, quietHours: false };
  env.mail.primary = [jamie];
  await checkMail();
  assert.deepEqual(env.notifications.map((n) => n.title), ["Jamie"]);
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
  reset({ mail: { primary: [jamie], "work@co.com": [priya, receipt] }, local: { "lg:accounts": ACCOUNTS } });
  await checkMail();
  assert.deepEqual(env.session["lg:inbox:work@co.com"].messages.map((m) => m.subject), ["Design review", "Your order"]);
  assert.equal(env.session["lg:inbox:work@co.com"].total, 2);
  assert.equal(env.detailFetches, 3);

  env.mail.primary = [jamie, message("4", "Ana", "ana@gmail.com", "Lunch")];
  await checkMail();
  assert.equal(env.detailFetches, 4, "only the new message is fetched");
  assert.deepEqual(env.notifications.map((n) => n.title), ["Ana"]);
});

test("older unread mail that resurfaces after newer mail is read does not notify", async () => {
  // Only the newest few unread are listed; Nina is older and waits below them.
  const nina = message("0", "Nina", "nina@gmail.com", "Old thread");
  reset({ mail: { primary: [jamie, priya] }, local: { "lg:accounts": [ACCOUNTS[0]] } });
  await checkMail();
  env.mail.primary = [nina];
  await checkMail();
  assert.equal(env.notifications.length, 0);

  env.mail.primary = [message("5", "Ana", "ana@gmail.com", "Lunch"), nina];
  await checkMail();
  assert.deepEqual(env.notifications.map((n) => n.title), ["Ana"]);
});

test("snoozes that wake at the same moment all come back", async () => {
  reset({ mail: { primary: [jamie, priya] }, local: { "lg:accounts": [ACCOUNTS[0]] } });
  const until = Date.now() + 1000;
  await addSnooze({ id: "3", accountId: "primary", threadId: "t3" }, until);
  await addSnooze({ id: "1", accountId: "primary", threadId: "t1" }, until);
  await Promise.all([wakeSnoozed(knownKey("primary", "3")), wakeSnoozed(knownKey("primary", "1"))]);
  assert.deepEqual(Object.keys(env.local).filter((k) => k.startsWith("lg:snooze:")), []);
  assert.deepEqual(env.notifications.map((n) => n.title).sort(), ["Jamie", "Priya"]);
  assert.equal(env.badge, "2");
});

test("a check requested while one is running runs again afterwards with the new state", async () => {
  reset({ mail: { primary: [jamie, priya] }, local: { "lg:accounts": [ACCOUNTS[0]] } });
  let second;
  env.onList = () => {
    // Priya's message is read elsewhere after the first check already counted it.
    env.onList = null;
    env.mail.primary = [jamie];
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
  assert.deepEqual(env.alarms.check, { periodInMinutes: 1 });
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

test("the Needs you badge counts direct mail from people the user knows, until it is seen", async () => {
  const lunch = message("4", "Ana", "ana@gmail.com", "Lunch", "friends@lists.example");
  reset({
    mail: { primary: [jamie, lunch], "work@co.com": [priya, receipt] },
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
    mail: { primary: [], "work@co.com": [priya, receipt] },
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
    mail: { primary: [], "work@co.com": [] },
    local: { "lg:accounts": ACCOUNTS, "lg:settings": { badge: "needs", notify: "needs" } },
    sent: ["priya@co.com"],
  });
  await checkMail();
  env.mail = { primary: [stranger], "work@co.com": [priya, receipt] };
  await checkMail();
  assert.deepEqual(env.notifications.map((n) => n.title), ["Priya"]);
  assert.equal(env.badge, "1");
});

test("Needs you is the default, and a pinned automated sender still notifies", async () => {
  const order = message("7", "Shop", "orders@shop.com", "Order shipped");
  reset({
    mail: { primary: [], "work@co.com": [receipt] },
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

test("Needs you notifications wait out quiet hours like every other mode", async () => {
  const hour = new Date().getHours();
  const quiet = { badge: "needs", notify: "needs", quietHours: true, quietFrom: hour, quietTo: (hour + 1) % 24 };
  reset({ mail: { primary: [], "work@co.com": [] }, local: { "lg:accounts": ACCOUNTS, "lg:settings": quiet }, sent: ["priya@co.com"] });
  await checkMail();
  env.mail["work@co.com"] = [priya];
  await checkMail();
  assert.equal(env.notifications.length, 0);
  assert.equal(env.badge, "1");
});

test("when a sender lookup fails, Needs you still notifies direct mail from a person", async () => {
  reset({ mail: { primary: [], "work@co.com": [] }, local: { "lg:accounts": ACCOUNTS, "lg:settings": { notify: "needs" } } });
  await checkMail();
  env.failLookups = true;
  env.mail["work@co.com"] = [priya, receipt];
  await checkMail();
  assert.deepEqual(env.notifications.map((n) => n.title), ["Priya"]);
});

test("seen ids are dropped once the mail is no longer unread", async () => {
  reset({ mail: { primary: [], "work@co.com": [priya] }, local: { "lg:accounts": ACCOUNTS }, session: { "grant:work@co.com": VALID_GRANT, "lg:glanced": ["1", "gone"] } });
  await checkMail();
  assert.deepEqual(env.session["lg:glanced"], ["1"]);
});

test("after a browser restart, mail that arrived meanwhile notifies and seen ids never go to disk", async () => {
  const late = message("6", "Lee", "lee@gmail.com", "While you were away");
  reset({ mail: { primary: [jamie] }, local: { "lg:accounts": [ACCOUNTS[0]] } });
  await checkMail();
  assert.deepEqual(Object.keys(env.session["lg:known"].primary), ["3"]);
  assert.equal("lg:known" in env.local, false);

  // Chrome clears session memory when the browser closes.
  env.session = {};
  env.mail.primary = [jamie, late];
  await checkMail();
  assert.deepEqual(env.notifications.map((n) => n.title), ["Lee"]);
});

test("background checks never reach an AI provider, even with Assist set up", async () => {
  const assist = { provider: "anthropic", model: "claude-opus-5-5", sealedKey: { iv: "aXY=", data: "ZGF0YQ==" }, consentVersion: 1, consentedAt: 1 };
  reset({ mail: { primary: [], "work@co.com": [] }, local: { "lg:accounts": ACCOUNTS, "lg:assist": assist } });
  await checkMail();
  env.mail["work@co.com"] = [priya, receipt];
  await checkMail();
  assert.equal(env.notifications.length, 1);
  assert.deepEqual([...env.hosts].filter((host) => !host.endsWith("googleapis.com") && host !== "ext"), []);
});

test("a sender choice is saved in Gmail even though Gmail answers with an empty body", async () => {
  reset({ mail: { primary: [], "work@co.com": [priya] }, local: { "lg:accounts": ACCOUNTS } });
  const cache = await setSenderMark("work@co.com", { name: "Priya", email: "priya@co.com" }, "never", "1");
  assert.deepEqual(env.batched, [{ ids: ["1"], addLabelIds: ["L1"] }]);
  assert.deepEqual(cache.marked, { 1: { mark: "never", from: "priya@co.com" } });
  assert.deepEqual(env.session["lg:glance:work@co.com"].marked, cache.marked);
});

test("a sender choice saved while a check runs is not overwritten by the check", async () => {
  reset({
    mail: { primary: [], "work@co.com": [priya] },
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
  reset({ mail: { primary: [], "work@co.com": [] }, local: { "lg:accounts": ACCOUNTS } });
  await checkMail();
  env.mail = { primary: [ana], "work@co.com": [sam] };
  // Well past any chime an earlier test played.
  const realNow = Date.now;
  Date.now = () => realNow() + 60_000;
  await chimeFor([knownKey("primary", "10")], "oxygen").finally(() => { Date.now = realNow; });
  assert.equal(env.chimes, 1);
  await checkMail();
  assert.equal(env.chimes, 1, "Ana was chimed for by the popup; Sam shares the chime just played");
  assert.deepEqual(env.notifications.map((n) => [n.title, n.silent]), [["Ana", true], ["Sam", true]]);
});

// ---- Replies waiting out their Undo window ----------------------------------
const settle = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms));
const waiting = (draftId, dueIn, accountId = "work@co.com") =>
  ({ draftId, accountId, threadId: "t9", to: "Priya", dueAt: Date.now() + dueIn });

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
  await settle();
  assert.equal(env.notifications.length, 1, "shown even with notifications off: it is about the user's own reply");
  assert.equal(env.notifications[0].title, "Your reply to Priya wasn't sent");
  assert.match(env.notifications[0].id, /^msg\|work@co.com\|\|t9$/, "clicking it opens the thread");
  assert.deepEqual(env.told, [{ type: "reply-failed", draftId: "d4" }]);

  reset({ local: { "lg:accounts": ACCOUNTS } });
  env.draftStatus = 404;
  await addPending(waiting("d5", -1));
  await runOutbox();
  await settle();
  assert.deepEqual(env.notifications, []);
  assert.deepEqual(env.told, []);
});

test("same Gmail ID can be snoozed and woken independently in two accounts", async () => {
  const home = message("1", "Home", "home@example.invalid", "Home note");
  reset({ mail: { primary: [home], "work@co.com": [priya] }, local: { "lg:accounts": ACCOUNTS } });
  for (const account of ACCOUNTS) await addSnooze({ accountId: account.id, id: "1" }, Date.now() + 5000);
  await checkMail();
  assert.equal(env.badge, "");
  await wakeSnoozed(knownKey("primary", "1"));
  assert.equal(env.badge, "1");
  assert.equal(env.notifications.at(-1).title, "Home");
  await wakeSnoozed(knownKey("work@co.com", "1"));
  assert.equal(env.badge, "2");
  assert.equal(env.notifications.at(-1).title, "Priya");
});

test("legacy snooze alarms still wake only their original account", async () => {
  reset({ mail: { primary: [priya], "work@co.com": [priya] }, local: {
    "lg:accounts": ACCOUNTS, "lg:snooze:1": { accountId: "work@co.com", until: 10 },
  } });
  await checkMail();
  assert.equal(env.badge, "1");
  await wakeSnoozed("1");
  assert.equal(env.badge, "2");
  assert.equal(env.notifications.at(-1).contextMessage, "Snoozed message in Work");
});

test("seeing a message in one account keeps its same-ID counterpart in the badge", async () => {
  reset({ mail: { primary: [priya], "work@co.com": [priya] }, sent: ["priya@co.com"],
    local: { "lg:accounts": ACCOUNTS, "lg:settings": { badge: "needs" } } });
  await checkMail();
  assert.equal(env.badge, "2");
  env.session["lg:glanced"] = [knownKey("primary", "1")];
  await checkMail();
  assert.equal(env.badge, "1");
  env.mail.primary = [];
  await checkMail();
  assert.deepEqual(env.session["lg:glanced"], []);
});

test("background reads cannot restore an account removed during the check", async () => {
  reset({ mail: { primary: [jamie] }, local: { "lg:accounts": [ACCOUNTS[0]] } });
  env.onList = () => { env.local["lg:accounts"] = []; };
  await checkMail();
  assert.equal(env.session["lg:inbox:primary"], undefined);
  assert.equal(env.session["lg:known"]?.primary, undefined);
  assert.equal(env.session["lg:glance:primary"], undefined);
});
