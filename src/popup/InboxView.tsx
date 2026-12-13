import { useEffect, useEffectEvent, useRef, useState } from "react";
import { ArrowUp } from "@phosphor-icons/react";
import { AccountTabs, Banners, CaughtUp, EmptyList, NoMatches, Skeleton } from "./InboxChrome.tsx";
import { ListHeader, SearchHeader, SelectionHeader } from "./InboxHeader.tsx";
import { MessageList } from "./MessageList.tsx";
import { SpamSection } from "./SpamSection.tsx";
import { SELECTION_MENU, isUnread } from "./useInboxNavigation.ts";
import type { InboxNavigation } from "./useInboxNavigation.ts";
import type { MailSource } from "../shared/types.ts";
import type { Assist } from "../ai/useAssist.ts";
import { useI18n } from "../i18n/react.tsx";

interface InboxViewProps {
  mail: MailSource;
  nav: InboxNavigation;
  now: number;
  assist: Assist;
}

const reducedMotion = (): boolean => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function InboxView({ mail, nav, now, assist }: InboxViewProps) {
  const { status, accounts, settings, capabilities, actions } = mail;
  const { t } = useI18n();
  const [scrolled, setScrolled] = useState(false);
  const [asking, setAsking] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const { visible, listed, remote, activeFilter, filterAccount, mode, term, selected } = nav;
  const inboxUnread = activeFilter === "all" ? mail.total : filterAccount?.unread ?? 0;
  const loading = status === "loading" || (mode === "starred" && mail.starred === null);
  const { glance } = nav;
  // With the glance, mail folded away still counts: Mark all means everything listed, not only what needs you.
  const unreadShown = (glance ? listed : visible).filter(isUnread);
  const unseenIds = glance?.settled ? glance.needs.filter((m) => !mail.glanced.includes(m.id)).map((m) => m.id).join("\n") : "";
  const hasRows = glance ? listed.length > 0 : visible.length > 0;
  const freshCount = visible.filter((m) => mail.freshIds.includes(m.id)).length;
  // Older unread loads into Inbox and People; Starred and search results come whole.
  const moreIn = mode === "starred" || term ? [] : mail.moreIn.filter((id) => activeFilter === "all" || id === activeFilter);
  const signedOut = accounts.filter((a) => a.status === "reconnect" && (activeFilter === "all" || a.id === activeFilter));

  // With "Explain what needs me" on, opening the popup asks Assist about needs-you mail it hasn't explained yet.
  const explainIds = glance?.settled && assist.explainReady ? glance.needs.map((m) => m.id).join("\n") : "";
  const explainNeeds = useEffectEvent(() => {
    if (glance) assist.explainAsks(glance.needs);
  });
  useEffect(() => {
    if (explainIds) explainNeeds();
  }, [explainIds]);
  const asks = Object.fromEntries((glance?.needs ?? []).flatMap((m) => {
    const line = assist.explainOn ? assist.ask(m.id) : undefined;
    return line ? [[m.id, line]] : [];
  }));

  // Needs-you mail on screen counts as seen, so the badge stops counting it.
  useEffect(() => {
    if (unseenIds) actions.markGlanced(unseenIds.split("\n"));
  }, [unseenIds, actions.markGlanced]);

  // In the inbox itself, not in People, Starred or a search.
  const spam = mode === "inbox" && !term && (
    <SpamSection matches={mail.spam.filter((m) => activeFilter === "all" || m.accountId === activeFilter)} accountById={nav.accountById}
      showAccount={activeFilter === "all" && accounts.length > 1} onNotSpam={actions.notSpam} />
  );

  const markAll = () => {
    nav.setCursor(null);
    actions.markRead(unreadShown.map((m) => m.id));
  };
  const scrollToTop = () => scrollRef.current?.scrollTo({ top: 0, behavior: reducedMotion() ? "auto" : "smooth" });
  const leaveSearch = (open: boolean) => {
    const first = visible[0];
    if (!first) return;
    nav.setCursor(first.id);
    if (open) nav.openPeek(first);
  };

  async function ask() {
    const text = nav.query?.trim();
    if (!text || asking) return;
    setAsking(true);
    const query = await assist.toQuery(text);
    setAsking(false);
    if (query) nav.setQuery(query);
  }

  function header() {
    if (selected.length) {
      return (
        <SelectionHeader count={selected.length} capabilities={capabilities} snoozeOpen={nav.snoozeFor === SELECTION_MENU}
          onClear={nav.clearSelection} onRead={() => nav.bulk("read")} onArchive={() => nav.bulk("archive")}
          onSnoozeMenu={(open) => nav.setSnoozeFor(open ? SELECTION_MENU : null)} onSnooze={(until) => nav.bulk("snooze", until)} />
      );
    }
    if (nav.query !== null) {
      return (
        <SearchHeader query={nav.query} searching={nav.searching} onChange={nav.setQuery} onClose={nav.closeSearch} onFirst={leaveSearch}
          onAsk={assist.enabled ? () => void ask() : undefined} asking={asking} />
      );
    }
    return (
      <ListHeader mode={mode} count={mode === "inbox" ? inboxUnread : listed.length} loading={loading}
        refreshing={mode === "starred" ? mail.starredLoading : mail.refreshing}
        shown={unreadShown.length} allShown={!moreIn.length} onMode={nav.chooseMode} onSearch={nav.openSearch}
        onWarm={(next) => next === "starred" && mode !== "starred" && actions.loadStarred()}
        onMarkAll={markAll} onRefresh={mode === "starred" ? () => actions.loadStarred(true) : actions.refresh}
        onSettings={() => nav.setView({ name: "settings" })} />
    );
  }

  function empty() {
    if (mail.error) return null;
    if (term) return <NoMatches query={term} searching={nav.searching} />;
    if (mode !== "inbox") return <EmptyList mode={mode} account={filterAccount} inboxCount={inboxUnread} onMode={nav.chooseMode} />;
    return <CaughtUp account={filterAccount} accounts={accounts} lastChecked={mail.lastChecked} onFilter={nav.chooseFilter} />;
  }

  return (
    <div className={"view view-inbox" + (scrolled ? " is-scrolled" : "")} data-mode={mode}>
      {header()}
      <AccountTabs accounts={accounts} filter={activeFilter} total={mail.total} loading={status === "loading"}
        onFilter={nav.chooseFilter} onAdd={actions.addAccount} />
      <div className="scroll" ref={scrollRef} onScroll={(e) => setScrolled(e.currentTarget.scrollTop > 0)}>
        {scrolled && freshCount > 0 && (
          <div className="new-pill-wrap">
            <button type="button" className="new-pill" onClick={scrollToTop}>
              <ArrowUp size={12} weight="bold" /> {t("status.newMessages", { count: freshCount })}
            </button>
          </div>
        )}
        <Banners offline={mail.offline} lastChecked={mail.lastChecked} error={mail.error} reconnect={signedOut}
          refreshing={mail.refreshing} onRetry={actions.retry} onReconnect={actions.reconnect} />
        {loading ? (
          <Skeleton />
        ) : hasRows ? (
          <MessageList messages={glance ? glance.others : listed} spam={spam} remote={remote}
            glance={glance && { ...glance, asks, onToggleOthers: nav.toggleOthers, onMark: (m, mark) => actions.markSender(m.accountId, m.from, mark, m.id) }} searching={nav.searching} selected={selected} inStarred={mode === "starred"}
            removes={nav.removes} onToggleSelect={nav.toggleSelect}
            accountById={nav.accountById} filter={activeFilter} cursorId={nav.cursorId}
            snoozeFor={nav.snoozeFor} freshIds={mail.freshIds} now={now} capabilities={capabilities}
            showHint={!settings.seenHint} singleAccount={accounts.length === 1} canLoadMore={moreIn.length > 0}
            loadingMore={mail.loadingMore} onLoadMore={() => actions.loadMore(moreIn)}
            onOpen={nav.openPeek} onAct={nav.actOnRow} onSnoozeMenu={nav.setSnoozeFor} onCursor={nav.setCursor} onSeen={actions.markSeen}
            onDismissHint={() => actions.updateSettings({ seenHint: true })} onAddAccount={actions.addAccount} />
        ) : (
          <>
            {spam}
            {empty()}
          </>
        )}
      </div>
    </div>
  );
}
