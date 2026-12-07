import { useEffect, useMemo, useRef, useState } from "react";
import { changeArchived, changeRead, isAutomated, loadBody, loadInbox } from "../gmail.js";
import { ACCOUNT_COLORS, DEFAULT_SETTINGS, snoozeUntil } from "../popup/model.js";
import { snoozeTime } from "../popup/time.js";
import { BADGE_COLOR, badgeCount, badgeText } from "../extension/badge.js";
import { KEYS, addSnooze, readShared, removeSnooze, writeShared } from "../extension/storage.js";

const CACHE_MS = 86_400_000;
const SIGNIN_PENDING_MS = 15 * 60_000;

function readJson(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
}

function defaultLabel(email) {
  if (!email) return "Chrome account";
  const [local, domain = ""] = email.split("@");
  if (/^(gmail|googlemail)\.com$/i.test(domain)) return local;
  const name = domain.split(".").at(-2) ?? domain;
  return name.charAt(0).toUpperCase() + name.slice(1);
}

function storedAccounts() {
  const primaryEmail = localStorage.getItem("primaryEmail") || readJson("inbox:primary", {})?.email || "";
  const extra = Object.keys(localStorage)
    .filter((key) => key.startsWith("account:"))
    .map((key) => key.slice(8))
    .filter((email) => email.toLowerCase() !== primaryEmail.toLowerCase());
  const meta = readJson("accountMeta", {});
  return ["primary", ...extra]
    .map((id, i) => {
      const email = id === "primary" ? primaryEmail : id;
      const m = meta[id] ?? {};
      return {
        id, email, order: m.order ?? i,
        label: m.label || defaultLabel(email),
        color: ACCOUNT_COLORS.includes(m.color) ? m.color : ACCOUNT_COLORS[i % ACCOUNT_COLORS.length],
        badge: m.badge !== false,
        notify: m.notify !== false,
      };
    })
    .sort((a, b) => a.order - b.order);
}

function saveMeta(id, patch) {
  const meta = readJson("accountMeta", {});
  localStorage.setItem("accountMeta", JSON.stringify({ ...meta, [id]: { ...meta[id], ...patch } }));
}

function cachedInbox(id) {
  const data = readJson("inbox:" + id, null);
  if (data?.messages && Date.now() - data.updated < CACHE_MS && data.messages.every((m) => m.from)) return data;
  localStorage.removeItem("inbox:" + id);
  return null;
}

function openPage(page) {
  const url = chrome.runtime.getURL(page);
  if (chrome.tabs?.create) chrome.tabs.create({ url });
  else window.open(url, "_blank");
}

function errorMessage(error) {
  return error instanceof Error ? error.message : "Something went wrong. Please try again.";
}

let toastKey = 0;

// Lets the background worker refresh the badge right after the popup changes something.
function askForCheck() {
  chrome.runtime.sendMessage?.({ type: "check" })?.catch(() => {});
}

const SHARED_ACCOUNT_FIELDS = ["id", "email", "label", "color", "badge", "notify"];
const shareable = (account) => Object.fromEntries(SHARED_ACCOUNT_FIELDS.map((key) => [key, account[key]]));

export function useGmailMail() {
  const configured = Boolean(chrome.runtime.getManifest().oauth2?.client_id);
  const [accounts, setAccounts] = useState(storedAccounts);
  const [inboxes, setInboxes] = useState(() => Object.fromEntries(accounts.map((a) => [a.id, cachedInbox(a.id)])));
  const [reconnect, setReconnect] = useState([]);
  const [signedOut, setSignedOut] = useState(false);
  const [profile, setProfile] = useState(null);
  const [signin, setSignin] = useState(() => ({
    startedAt: Number(localStorage.getItem("signinStartedAt")) || 0,
    choice: localStorage.getItem("signinChoice") || "profile",
    error: localStorage.getItem("signinError"),
  }));
  const [offline, setOffline] = useState(!navigator.onLine);
  const [refreshing, setRefreshing] = useState(configured);
  const [error, setError] = useState(null);
  const [hidden, setHidden] = useState({});
  const [history, setHistory] = useState([]);
  const [toast, setToast] = useState(null);
  const [freshIds, setFreshIds] = useState([]);
  const [snoozed, setSnoozed] = useState({});
  const bodies = useRef(new Map());
  const [settings, setSettings] = useState(() => ({ ...DEFAULT_SETTINGS, ...readJson("settings", {}) }));
  const live = useRef({});
  live.current = { accounts, history, inboxes };

  async function loadAccount(id) {
    const previous = live.current.inboxes[id];
    const data = await loadInbox(id);
    const arrived = previous ? data.messages.filter((m) => !previous.messages.some((p) => p.id === m.id)) : [];
    const snapshot = { ...data, updated: Date.now() };
    localStorage.setItem("inbox:" + id, JSON.stringify(snapshot));
    if (id === "primary" && data.email) localStorage.setItem("primaryEmail", data.email);
    setInboxes((prev) => ({ ...prev, [id]: snapshot }));
    setHidden((prev) => Object.fromEntries(Object.entries(prev).filter(([mid]) => data.messages.some((m) => m.id === mid))));
    if (arrived.length) setFreshIds((prev) => [...prev, ...arrived.map((m) => m.id)]);
    return { snapshot, arrived };
  }

  async function loadAll(manual = false) {
    setRefreshing(true);
    setError(null);
    const list = live.current.accounts;
    const results = await Promise.allSettled(list.map((a) => loadAccount(a.id)));
    const failed = results.map((r, i) => [list[i], r]).filter(([, r]) => r.status === "rejected");
    setOffline(!navigator.onLine);
    setReconnect(failed.filter(([a, r]) => a.id !== "primary" && /reconnect/i.test(errorMessage(r.reason))).map(([a]) => a.id));
    const primaryFailure = failed.find(([a]) => a.id === "primary");
    setSignedOut(Boolean(primaryFailure && /sign-in/i.test(errorMessage(primaryFailure[1].reason)) && !live.current.inboxes.primary));
    const other = failed.find(([a, r]) => !(a.id !== "primary" && /reconnect/i.test(errorMessage(r.reason))));
    if (other && navigator.onLine) setError(errorMessage(other[1].reason));
    if (results.some((r) => r.status === "fulfilled")) {
      localStorage.removeItem("signinStartedAt");
      localStorage.removeItem("signinError");
      setSignin((prev) => ({ ...prev, startedAt: 0, error: null }));
    }
    const loaded = results.flatMap((r, i) => (r.status === "fulfilled" ? [[list[i].id, r.value.snapshot]] : []));
    if (loaded.length) {
      // Mail the user has already seen here should not trigger a background notification later.
      const { known } = await readShared();
      const seen = Object.fromEntries(loaded.map(([id, snapshot]) => [
        id, Object.fromEntries(snapshot.messages.map((m) => [m.id, { automated: isAutomated(m.from.email) }])),
      ]));
      await writeShared({ [KEYS.known]: { ...known, ...seen } });
    }
    const arrived = results.flatMap((r) => (r.status === "fulfilled" ? r.value.arrived : []));
    if (manual && !failed.length) {
      const label = !arrived.length ? "No new mail"
        : arrived.length === 1 ? `New message from ${arrived[0].from.name}` : `${arrived.length} new messages`;
      setToast({ key: ++toastKey, label, info: true });
    }
    const primary = results[0]?.status === "fulfilled" ? results[0].value.snapshot : null;
    if (primary?.email) setAccounts(storedAccounts());
    setRefreshing(false);
  }

  useEffect(() => {
    if (configured) loadAll();
    const sync = () => setOffline(!navigator.onLine);
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
    };
  }, [configured]);

  useEffect(() => {
    readShared().then((shared) => setSnoozed(shared.snoozed));
    const onChange = (changes, area) => area === "local" && changes[KEYS.snoozed] && setSnoozed(changes[KEYS.snoozed].newValue ?? {});
    chrome.storage.onChanged.addListener(onChange);
    return () => chrome.storage.onChanged.removeListener(onChange);
  }, []);

  useEffect(() => {
    writeShared({ [KEYS.accounts]: accounts.map(shareable) }).then(askForCheck);
  }, [accounts]);

  useEffect(() => {
    writeShared({ [KEYS.settings]: settings }).then(askForCheck);
  }, [settings]);

  const accountIds = new Set(accounts.map((a) => a.id));
  const messages = accounts
    .flatMap((a) => (inboxes[a.id]?.messages ?? []).map((m) => ({ ...m, accountId: a.id, automated: isAutomated(m.from.email) })))
    .filter((m) => !hidden[m.id] && !snoozed[m.id] && accountIds.has(m.accountId));
  // Cleared and snoozed mail leaves the count; the same id can be both, so count the union once.
  const unreadFor = (id) => {
    const removed = (inboxes[id]?.messages ?? []).filter((m) => hidden[m.id] === id || snoozed[m.id]?.accountId === id).length;
    return Math.max(0, (inboxes[id]?.total ?? 0) - removed);
  };
  const total = accounts.reduce((sum, a) => sum + unreadFor(a.id), 0);
  const hasMore = accounts.some((a) => (inboxes[a.id]?.total ?? 0) > (inboxes[a.id]?.messages.length ?? 0));
  const lastChecked = Math.min(...accounts.map((a) => inboxes[a.id]?.updated ?? Date.now()));

  // Needs the "identity.email" permission; if Chrome returns no email the popup falls back to a generic account picker.
  useEffect(() => {
    chrome.identity.getProfileUserInfo?.({ accountStatus: "ANY" })
      .then((info) => info?.email && setProfile({ name: "", email: info.email }))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!chrome.action?.setBadgeText) return;
    const rows = accounts.map((account) => ({
      account,
      unread: unreadFor(account.id),
      people: messages.filter((m) => m.accountId === account.id && !m.automated).length,
    }));
    chrome.action.setBadgeText({ text: badgeText(badgeCount(settings, rows)) });
    chrome.action.setBadgeBackgroundColor?.({ color: BADGE_COLOR });
  }, [total, settings.badge, messages.length, accounts]);

  const actions = useMemo(() => {
    function accountOf(id) {
      return Object.entries(live.current.inboxes).find(([, inbox]) => inbox?.messages.some((m) => m.id === id))?.[0];
    }
    function messageById(id) {
      const accountId = accountOf(id);
      const found = live.current.inboxes[accountId]?.messages.find((m) => m.id === id);
      return found && { ...found, accountId };
    }
    const revert = { read: changeRead, archived: changeArchived, snoozed: (id) => removeSnooze(id) };
    async function mutate(ids, kind, label, apply) {
      const targets = ids.map((id) => ({ id, accountId: accountOf(id) })).filter((t) => t.accountId);
      setHidden((prev) => ({ ...prev, ...Object.fromEntries(targets.map((t) => [t.id, t.accountId])) }));
      const entry = { key: ++toastKey, label, kind, targets };
      setHistory((prev) => [...prev, entry]);
      setToast(entry);
      try {
        await Promise.all(targets.map((t) => apply(t.id, true, t.accountId)));
        askForCheck();
      } catch (e) {
        setHidden((prev) => Object.fromEntries(Object.entries(prev).filter(([id]) => !ids.includes(id))));
        setHistory((prev) => prev.filter((h) => h !== entry));
        setToast(null);
        setError(errorMessage(e));
      }
    }
    const notice = (label) => setToast({ key: ++toastKey, label, info: true });
    return {
      connect(choice = "profile") {
        localStorage.setItem("signinStartedAt", String(Date.now()));
        localStorage.setItem("signinChoice", choice);
        localStorage.removeItem("signinError");
        setSignin({ startedAt: Date.now(), choice, error: null });
        openPage(choice === "other" ? "add-account.html" : "signin.html");
      },
      cancelConnect() {
        localStorage.removeItem("signinStartedAt");
        setSignin((prev) => ({ ...prev, startedAt: 0 }));
      },
      refresh: () => loadAll(true),
      retry: () => loadAll(),
      markRead: (ids) => mutate(ids, "read", ids.length > 1 ? `${ids.length} messages marked as read` : "Marked as read", changeRead),
      archive: (ids) => mutate(ids, "archived", ids.length > 1 ? `${ids.length} messages archived` : "Archived", changeArchived),
      snooze(ids, optionId) {
        const until = snoozeUntil(optionId);
        mutate(ids, "snoozed", `Snoozed until ${snoozeTime(until)}`, (id) => addSnooze(messageById(id), until));
      },
      async loadBody(message) {
        if (!bodies.current.has(message.id)) {
          bodies.current.set(message.id, loadBody(message.id, message.accountId).catch((e) => {
            bodies.current.delete(message.id);
            throw e;
          }));
        }
        return bodies.current.get(message.id);
      },
      async undo() {
        const last = live.current.history.at(-1);
        if (!last) return;
        setHistory((prev) => prev.slice(0, -1));
        setToast(null);
        try {
          await Promise.all(last.targets.map((t) => revert[last.kind](t.id, false, t.accountId)));
          askForCheck();
          setHidden((prev) => Object.fromEntries(Object.entries(prev).filter(([id]) => !last.targets.some((t) => t.id === id))));
        } catch (e) {
          setError(errorMessage(e));
        }
      },
      dismissToast: () => setToast(null),
      addAccount: () => openPage("add-account.html"),
      reconnect: (id) => openPage(id === "primary" ? "signin.html" : "add-account.html?email=" + encodeURIComponent(id)),
      updateAccount(id, patch) {
        saveMeta(id, patch);
        setAccounts(storedAccounts());
      },
      moveAccount(id, delta) {
        const list = live.current.accounts;
        const from = list.findIndex((a) => a.id === id);
        const to = from + delta;
        if (from < 0 || to < 0 || to >= list.length) return;
        const without = list.filter((a) => a.id !== id);
        [...without.slice(0, to), list[from], ...without.slice(to)].forEach((a, order) => saveMeta(a.id, { order }));
        setAccounts(storedAccounts());
      },
      markSeen: (id) => setFreshIds((prev) => prev.filter((m) => m !== id)),
      receive: () => {},
      removeAccount(id) {
        if (id === "primary") return;
        localStorage.removeItem("account:" + id);
        localStorage.removeItem("inbox:" + id);
        chrome.storage?.session?.remove("grant:" + id);
        setAccounts(storedAccounts());
        notice("Account removed");
      },
      updateSettings(patch) {
        setSettings((prev) => {
          const next = { ...prev, ...patch };
          localStorage.setItem("settings", JSON.stringify(next));
          return next;
        });
      },
    };
  }, []);

  const hasData = accounts.some((a) => inboxes[a.id]);
  const pending = Date.now() - signin.startedAt < SIGNIN_PENDING_MS;
  const status = !configured ? "unconfigured"
    : signedOut && !hasData ? (pending ? "connecting" : "onboarding")
    : hasData ? "ready" : refreshing ? "loading" : "ready";

  return {
    source: "gmail",
    status,
    auth: { profile, choice: signin.choice, error: signin.error },
    offline,
    refreshing: refreshing && hasData,
    error,
    accounts: accounts.map((a) => ({ ...a, status: reconnect.includes(a.id) ? "reconnect" : "ok", unread: unreadFor(a.id) })),
    messages,
    total,
    hasMore,
    lastChecked,
    freshIds,
    canReceive: false,
    toast,
    settings,
    capabilities: { archive: true, snooze: true, body: true, removePrimary: false },
    actions,
  };
}
