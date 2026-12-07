import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowUp } from "@phosphor-icons/react";
import "./popup.css";
import { AccountTabs, Banners, CaughtUp, Header, Skeleton, StatusBar, statusText } from "./InboxChrome.jsx";
import { MessageList } from "./MessageList.jsx";
import { Login } from "./Login.jsx";
import { Shortcuts } from "./Overlays.jsx";
import { Peek } from "./Peek.jsx";
import { Settings } from "./Settings.jsx";
import { gmailUrl, sizeStyle, stepSize } from "./model.js";
import { useNow } from "./time.js";
import { useShortcuts } from "./useShortcuts.js";

const INBOX = { name: "inbox" };
const UNDO_MS = 6000;
const NOTICE_MS = 2400;

function step(list, id, delta) {
  if (!list.length) return null;
  const index = list.findIndex((m) => m.id === id);
  if (index === -1) return list[0].id;
  return list[Math.min(list.length - 1, Math.max(0, index + delta))].id;
}

export function Popup({ mail }) {
  const { status, accounts, messages, settings, capabilities, actions } = mail;
  const [view, setView] = useState(INBOX);
  const [filter, setFilter] = useState("all");
  const [cursor, setCursor] = useState(null);
  const [snoozeFor, setSnoozeFor] = useState(null);
  const [keysOpen, setKeysOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const scrollRef = useRef(null);
  const now = useNow();

  const accountById = useMemo(() => Object.fromEntries(accounts.map((a) => [a.id, a])), [accounts]);
  const activeFilter = filter !== "all" && accountById[filter] ? filter : "all";
  const visible = useMemo(
    () => messages.filter((m) => activeFilter === "all" || m.accountId === activeFilter).sort((a, b) => b.receivedAt - a.receivedAt),
    [messages, activeFilter],
  );
  const cursorId = visible.some((m) => m.id === cursor) ? cursor : null;
  const filterAccount = accountById[activeFilter];
  const total = activeFilter === "all" ? mail.total : filterAccount?.unread ?? 0;
  const freshVisible = visible.filter((m) => mail.freshIds.includes(m.id));

  function scrollToTop() {
    scrollRef.current?.scrollTo({ top: 0, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }

  const applyAction = useCallback((kind, ids, option) => {
    if (kind === "read") actions.markRead(ids);
    if (kind === "archive") actions.archive(ids);
    if (kind === "snooze") actions.snooze(ids, option);
  }, [actions]);

  function actOnRow(kind, id, option) {
    setSnoozeFor(null);
    if (cursorId === id) {
      const index = visible.findIndex((m) => m.id === id);
      setCursor(visible[index + 1]?.id ?? visible[index - 1]?.id ?? null);
    }
    applyAction(kind, [id], option);
  }

  function openPeek(message) {
    setCursor(message.id);
    setSnoozeFor(null);
    setView({ name: "peek", id: message.id, snapshot: message, order: visible.map((m) => m.id) });
    actions.markSeen(message.id);
    if (settings.markOnOpen) actions.markRead([message.id]);
  }

  // Peek keeps the list order it was opened with, so neighbours stay stable while mail is cleared.
  const peekMessage = view.name === "peek" ? visible.find((m) => m.id === view.id) ?? view.snapshot : null;
  const peekOrder = view.name === "peek" ? view.order.filter((id) => id === view.id || visible.some((m) => m.id === id)) : [];
  const peekIndex = peekOrder.indexOf(view.id);
  const peekPosition = { index: peekIndex, count: peekOrder.length, hasPrev: peekIndex > 0, hasNext: peekIndex < peekOrder.length - 1 };

  function peekStep(delta) {
    const nextId = peekOrder[peekIndex + delta];
    const next = visible.find((m) => m.id === nextId);
    if (!next) return;
    setCursor(next.id);
    setView({ ...view, id: next.id, snapshot: next });
    if (settings.markOnOpen) actions.markRead([next.id]);
  }

  function peekAct(kind, option) {
    setSnoozeFor(null);
    const nextId = peekOrder[peekIndex + 1] ?? peekOrder[peekIndex - 1];
    if (visible.some((m) => m.id === view.id)) applyAction(kind, [view.id], option);
    const next = visible.find((m) => m.id === nextId);
    if (!next) {
      setView(INBOX);
      setCursor(null);
      return;
    }
    setCursor(next.id);
    setView({ ...view, id: next.id, snapshot: next, order: peekOrder.filter((id) => id !== view.id) });
    if (settings.markOnOpen) actions.markRead([next.id]);
  }

  function chooseFilter(id) {
    setFilter(id);
    setCursor(null);
    setSnoozeFor(null);
  }

  function back() {
    if (keysOpen) return setKeysOpen(false);
    if (snoozeFor) return setSnoozeFor(null);
    setView(INBOX);
  }

  const openGmail = () => window.open(gmailUrl(peekMessage ? accountById[peekMessage.accountId] : filterAccount, peekMessage), "_blank", "noreferrer");
  const numberKeys = Object.fromEntries(
    ["0", ...accounts.slice(0, 9).map((_, i) => String(i + 1))].map((key, i) => [key, () => view.name === "inbox" && chooseFilter(i === 0 ? "all" : accounts[i - 1].id)]),
  );
  const ready = status === "ready" || status === "loading";
  const targetId = view.name === "peek" ? view.id : cursorId;

  useShortcuts({
    ...numberKeys,
    j: () => (view.name === "peek" ? peekStep(1) : setCursor(step(visible, cursorId, 1))),
    arrowdown: () => view.name === "inbox" && setCursor(step(visible, cursorId, 1)),
    k: () => (view.name === "peek" ? peekStep(-1) : setCursor(step(visible, cursorId, -1))),
    arrowup: () => view.name === "inbox" && setCursor(step(visible, cursorId, -1)),
    enter: () => view.name === "inbox" && cursorId && openPeek(visible.find((m) => m.id === cursorId)),
    o: () => view.name === "inbox" && cursorId && openPeek(visible.find((m) => m.id === cursorId)),
    r: () => (view.name === "peek" ? peekAct("read") : cursorId && actOnRow("read", cursorId)),
    e: () => capabilities.archive && (view.name === "peek" ? peekAct("archive") : cursorId && actOnRow("archive", cursorId)),
    s: () => capabilities.snooze && targetId && setSnoozeFor(view.name === "peek" ? true : cursorId),
    u: () => mail.toast && !mail.toast.info && actions.undo(),
    "mod+z": () => mail.toast && !mail.toast.info && actions.undo(),
    g: openGmail,
    "?": () => setKeysOpen((open) => !open),
    escape: back,
  }, ready && view.name !== "settings");

  const resize = (delta) => actions.updateSettings({ size: stepSize(settings.size, delta) });
  useShortcuts({ "=": () => resize(1), "+": () => resize(1), "-": () => resize(-1) });
  useShortcuts({ escape: () => setView(INBOX) }, view.name === "settings");

  const { toast } = mail;
  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(actions.dismissToast, toast.info ? NOTICE_MS : UNDO_MS);
    return () => clearTimeout(timer);
  }, [toast, actions]);

  const theme = settings.theme;
  if (status === "onboarding" || status === "connecting" || status === "unconfigured") {
    return (
      <div className="lg" data-theme={theme} data-view="login" style={sizeStyle(settings.size, true)}>
        <Login auth={mail.auth} connecting={status === "connecting"} unconfigured={status === "unconfigured"}
          onConnect={actions.connect} onCancel={actions.cancelConnect} />
      </div>
    );
  }

  const reconnect = accounts.filter((a) => a.status === "reconnect" && (activeFilter === "all" || a.id === activeFilter));

  return (
    <div className="lg" data-theme={theme} data-view={view.name} style={sizeStyle(settings.size)}>
      {view.name === "inbox" && (
        <div className={"view view-inbox" + (scrolled ? " is-scrolled" : "")} key="inbox">
          <Header total={total} refreshing={mail.refreshing} loading={status === "loading"}
            onRefresh={actions.refresh} onSettings={() => setView({ name: "settings" })} />
          <AccountTabs accounts={accounts} filter={activeFilter} total={mail.total} loading={status === "loading"} onFilter={chooseFilter} onAdd={actions.addAccount} />
          <div className="scroll" ref={scrollRef} onScroll={(e) => setScrolled(e.currentTarget.scrollTop > 0)}>
            {scrolled && freshVisible.length > 0 && (
              <div className="new-pill-wrap">
                <button type="button" className="new-pill" onClick={scrollToTop}>
                  <ArrowUp size={12} weight="bold" /> {freshVisible.length === 1 ? "1 new message" : `${freshVisible.length} new messages`}
                </button>
              </div>
            )}
            <Banners offline={mail.offline} lastChecked={mail.lastChecked} error={mail.error} reconnect={reconnect}
              refreshing={mail.refreshing} onRetry={actions.retry ?? actions.refresh} onReconnect={actions.reconnect} />
            {status === "loading" ? (
              <Skeleton />
            ) : visible.length ? (
              <MessageList messages={visible} accountById={accountById} filter={activeFilter} cursorId={cursorId}
                snoozeFor={snoozeFor} freshIds={mail.freshIds} now={now} capabilities={capabilities}
                showHint={!settings.seenHint} singleAccount={accounts.length === 1} hasMore={mail.hasMore}
                onOpen={openPeek} onAct={actOnRow} onSnoozeMenu={setSnoozeFor} onCursor={setCursor} onSeen={actions.markSeen}
                onMarkAll={() => { setCursor(null); actions.markRead(visible.map((m) => m.id)); }}
                onDismissHint={() => actions.updateSettings({ seenHint: true })} onAddAccount={actions.addAccount} />
            ) : mail.error ? null : (
              <CaughtUp account={filterAccount} accounts={accounts} lastChecked={mail.lastChecked} onFilter={chooseFilter} />
            )}
          </div>
        </div>
      )}

      {view.name === "peek" && peekMessage && (
        <div className="view view-peek" key="peek">
          <Peek message={peekMessage} account={accountById[peekMessage.accountId]} position={peekPosition}
            isUnread={visible.some((m) => m.id === peekMessage.id)} capabilities={capabilities}
            snoozeOpen={snoozeFor === true} onSnoozeMenu={setSnoozeFor} onBack={() => setView(INBOX)} loadBody={actions.loadBody}
            onAct={peekAct} onStep={peekStep} />
        </div>
      )}

      {view.name === "settings" && (
        <div className="view view-settings" key="settings">
          <Settings accounts={accounts} settings={settings} capabilities={capabilities} onBack={() => setView(INBOX)}
            onAddAccount={actions.addAccount} onUpdateAccount={actions.updateAccount} onMoveAccount={actions.moveAccount} onRemoveAccount={actions.removeAccount}
            onReconnect={actions.reconnect} onChange={actions.updateSettings} />
        </div>
      )}

      <StatusBar toast={toast} onUndo={actions.undo} onShortcuts={() => setKeysOpen(true)}
        gmailHref={gmailUrl(peekMessage ? accountById[peekMessage.accountId] : filterAccount, peekMessage)}
        status={statusText({ loading: status === "loading", refreshing: mail.refreshing, offline: mail.offline, lastChecked: mail.lastChecked, now })} />
      {keysOpen && <Shortcuts capabilities={capabilities} onClose={() => setKeysOpen(false)} />}
    </div>
  );
}
