import { useRef, useState } from "react";
import { ArrowUp } from "@phosphor-icons/react";
import { AccountTabs, Banners, CaughtUp, EmptyList, NoMatches, Skeleton } from "./InboxChrome.tsx";
import { ListHeader, SearchHeader, SelectionHeader } from "./InboxHeader.tsx";
import { MessageList } from "./MessageList.tsx";
import { SELECTION_MENU, isUnread } from "./useInboxNavigation.ts";
import type { InboxNavigation } from "./useInboxNavigation.ts";
import type { MailSource } from "../shared/types.ts";

interface InboxViewProps {
  mail: MailSource;
  nav: InboxNavigation;
  now: number;
}

const reducedMotion = (): boolean => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function InboxView({ mail, nav, now }: InboxViewProps) {
  const { status, accounts, settings, capabilities, actions } = mail;
  const [scrolled, setScrolled] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const { visible, listed, remote, activeFilter, filterAccount, mode, term, selected } = nav;
  const inboxUnread = activeFilter === "all" ? mail.total : filterAccount?.unread ?? 0;
  const loading = status === "loading" || (mode === "starred" && mail.starred === null);
  const unreadShown = visible.filter(isUnread);
  const freshCount = visible.filter((m) => mail.freshIds.includes(m.id)).length;
  // Older unread loads into Inbox and People; Starred and search results come whole.
  const moreIn = mode === "starred" || term ? [] : mail.moreIn.filter((id) => activeFilter === "all" || id === activeFilter);
  const signedOut = accounts.filter((a) => a.status === "reconnect" && (activeFilter === "all" || a.id === activeFilter));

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

  function header() {
    if (selected.length) {
      return (
        <SelectionHeader count={selected.length} capabilities={capabilities} snoozeOpen={nav.snoozeFor === SELECTION_MENU}
          onClear={nav.clearSelection} onRead={() => nav.bulk("read")} onArchive={() => nav.bulk("archive")}
          onSnoozeMenu={(open) => nav.setSnoozeFor(open ? SELECTION_MENU : null)} onSnooze={(until) => nav.bulk("snooze", until)} />
      );
    }
    if (nav.query !== null) {
      return <SearchHeader query={nav.query} searching={nav.searching} onChange={nav.setQuery} onClose={nav.closeSearch} onFirst={leaveSearch} />;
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
              <ArrowUp size={12} weight="bold" /> {freshCount === 1 ? "1 new message" : `${freshCount} new messages`}
            </button>
          </div>
        )}
        <Banners offline={mail.offline} lastChecked={mail.lastChecked} error={mail.error} reconnect={signedOut}
          refreshing={mail.refreshing} onRetry={actions.retry} onReconnect={actions.reconnect} />
        {loading ? (
          <Skeleton />
        ) : visible.length ? (
          <MessageList messages={listed} remote={remote} searching={nav.searching} selected={selected} inStarred={mode === "starred"}
            removes={nav.removes} onToggleSelect={nav.toggleSelect}
            accountById={nav.accountById} filter={activeFilter} cursorId={nav.cursorId}
            snoozeFor={nav.snoozeFor} freshIds={mail.freshIds} now={now} capabilities={capabilities}
            showHint={!settings.seenHint} singleAccount={accounts.length === 1} canLoadMore={moreIn.length > 0}
            loadingMore={mail.loadingMore} onLoadMore={() => actions.loadMore(moreIn)}
            onOpen={nav.openPeek} onAct={nav.actOnRow} onSnoozeMenu={nav.setSnoozeFor} onCursor={nav.setCursor} onSeen={actions.markSeen}
            onDismissHint={() => actions.updateSettings({ seenHint: true })} onAddAccount={actions.addAccount} />
        ) : empty()}
      </div>
    </div>
  );
}
