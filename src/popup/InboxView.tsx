import { useRef, useState } from "react";
import { ArrowUp } from "@phosphor-icons/react";
import { AccountTabs, Banners, CaughtUp, Header, Skeleton } from "./InboxChrome.tsx";
import { MessageList } from "./MessageList.tsx";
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
  const { visible, activeFilter, filterAccount } = nav;
  const loading = status === "loading";
  const total = activeFilter === "all" ? mail.total : filterAccount?.unread ?? 0;
  const freshCount = visible.filter((m) => mail.freshIds.includes(m.id)).length;
  const signedOut = accounts.filter((a) => a.status === "reconnect" && (activeFilter === "all" || a.id === activeFilter));

  const scrollToTop = () => scrollRef.current?.scrollTo({ top: 0, behavior: reducedMotion() ? "auto" : "smooth" });

  return (
    <div className={"view view-inbox" + (scrolled ? " is-scrolled" : "")}>
      <Header total={total} refreshing={mail.refreshing} loading={loading}
        onRefresh={actions.refresh} onSettings={() => nav.setView({ name: "settings" })} />
      <AccountTabs accounts={accounts} filter={activeFilter} total={mail.total} loading={loading}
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
          <MessageList messages={visible} accountById={nav.accountById} filter={activeFilter} cursorId={nav.cursorId}
            snoozeFor={nav.snoozeFor} freshIds={mail.freshIds} now={now} capabilities={capabilities}
            showHint={!settings.seenHint} singleAccount={accounts.length === 1} hasMore={mail.hasMore}
            onOpen={nav.openPeek} onAct={nav.actOnRow} onSnoozeMenu={nav.setSnoozeFor} onCursor={nav.setCursor} onSeen={actions.markSeen}
            onMarkAll={() => {
              nav.setCursor(null);
              actions.markRead(visible.map((m) => m.id));
            }}
            onDismissHint={() => actions.updateSettings({ seenHint: true })} onAddAccount={actions.addAccount} />
        ) : mail.error ? null : (
          <CaughtUp account={filterAccount} accounts={accounts} lastChecked={mail.lastChecked} onFilter={nav.chooseFilter} />
        )}
      </div>
    </div>
  );
}
