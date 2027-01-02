import { useI18n } from "../i18n/react.tsx";
import { shortTime } from "../shared/time.ts";
import { Swatch } from "./ui.tsx";
import { MagnifyingGlass } from "@phosphor-icons/react";
import { useEffect, useLayoutEffect, useRef, useEffectEvent, type RefObject, useState } from "react";
import { GlanceTitle } from "./GlanceTitle.tsx";
import { Banners, EmptyList, NoMatches, Skeleton } from "./InboxChrome.tsx";
import { ListHeader, SearchHeader, SelectionHeader } from "./InboxHeader.tsx";
import { MessageList } from "./MessageList.tsx";
import { SpamSection } from "./SpamSection.tsx";
import { LIST_SIZE, displayLabel, gmailUrl } from "../shared/model.ts";
import { AnyAppHint } from "./AnyAppShortcut.tsx";
import { hasAnyAppShortcut } from "../extension/anyAppShortcut.ts";
import { useQuickChange } from "./hooks.ts";
import { useCodes } from "./useCodes.ts";
import { SELECTION_MENU, isUnread } from "./useInboxNavigation.ts";
import type { InboxNavigation } from "./useInboxNavigation.ts";
import type { MailSource, Message } from "../shared/types.ts";
import type { Assist } from "../ai/useAssist.ts";

function recentSenders(listed: Message[]) {
  const senders = new Map<string,Message>();
  for (const message of listed) {
    if (!senders.has(message.from.email)) senders.set(message.from.email,message);
    if (senders.size === 3) break;
  }
  return [...senders.values()];
}

interface InboxViewProps {
  theme: string;
  onFold:(total:number, remaining:number)=>void;
  mail: MailSource;
  nav: InboxNavigation;
  now: number;
  assist: Assist;
  scrollRef: RefObject<HTMLDivElement | null>;
  scrolled: boolean;
  setScrolled: (value: boolean) => void;
}


export function InboxView({ theme, onFold, mail, nav, now, assist, scrollRef, scrolled, setScrolled }: InboxViewProps) {
  const { status, accounts, settings, capabilities, actions } = mail;
  const [asking, setAsking] = useState(false);
  const locale=useI18n();
  const { t }=locale;
  const { visible, listed, remote, activeFilter, filterAccount, mode, term, selected, glance } = nav;
  const savedTop = useRef(0);
  const searching = nav.query !== null;
  const active = nav.view.name === "inbox" && !searching;
  const previous = useRef({ activeFilter, mode, term, searching });
  useLayoutEffect(() => {
    const last = previous.current;
    previous.current = { activeFilter, mode, term, searching };
    const sameList = last.activeFilter === activeFilter && last.mode === mode;
    if (sameList && last.searching === searching && last.term === term) return;
    const restore = sameList && last.searching && !searching;
    scrollRef.current?.scrollTo({ top: restore ? savedTop.current : 0 });
  }, [activeFilter, mode, term, searching, scrollRef]);

  const pending = glance?.needs.length;
  const othersOpen = glance?.othersOpen;
  useLayoutEffect(() => {
    if (pending === 0 && !othersOpen) scrollRef.current?.scrollTo({ top: 0 });
  }, [pending, othersOpen, scrollRef]);
  const quick = useQuickChange([activeFilter, mode, othersOpen].join("\n"));
  const inboxUnread = activeFilter === "all" ? mail.total : filterAccount?.unread ?? 0;
  const loading = status === "loading" || (mode === "starred" && mail.starred === null);
  // The title unmounts during searches. Keep each scope's round with the inbox.
  const peaks = useRef(new Map<string, number>());
  const total = Math.max(pending ?? 0, peaks.current.get(activeFilter) ?? 0, 1);
  useLayoutEffect(() => {
    if (pending === undefined || !glance?.settled || loading) return;
    if (pending) peaks.current.set(activeFilter, total);
    else peaks.current.delete(activeFilter);
  }, [pending, activeFilter, total, glance?.settled, loading]);
  // With the glance, mail folded away still counts: Mark all means everything listed, not only what needs you.
  const unreadShown = (glance ? listed : visible).filter(isUnread);
  const unseenIds = active && glance?.settled ? glance.seenIds.filter((id) => !mail.glanced.includes(id)).join("\n") : "";
  const hasRows = !!glance || visible.length > 0;
  // Older unread loads into Inbox and People; Starred and search results come whole.
  const moreIn = mode === "starred" || term ? [] : mail.moreIn.filter((id) => activeFilter === "all" || id === activeFilter);
  const cutIn = mode === "starred" && !term ? mail.starredMore : term && mail.search?.query === term && !mail.search.loading ? mail.search.more : [];
  const cut = accounts.filter((a) => cutIn.includes(a.id) && (activeFilter === "all" || a.id === activeFilter));
  const rest = cut.length > 0 && (
    <p className="list-note list-rest">
      {t("list.cut", { count: LIST_SIZE })}{" "}
      {cut.map((account) => (
        <a className="text-btn" key={account.id} href={gmailUrl(account, null, term ? `search/${encodeURIComponent(term)}` : "starred")} target="_blank" rel="noreferrer">
          {cut.length === 1 ? t("list.seeAll") : t("list.seeAllIn", { account: displayLabel(locale, account.label) })}
        </a>
      ))}
    </p>
  );
  const signedOut = accounts.filter((a) => a.status === "reconnect" && (activeFilter === "all" || a.id === activeFilter));

  // With "Let Assist judge what needs me" on, opening the popup asks Assist about unread mail it hasn't judged yet.
  const judgeIds = active && glance?.settled && assist.judgeReady && !mail.refreshing
    ? listed.filter((m) => mail.glance[m.accountId]?.exclusionsReady).map((m) => m.id).join("\n") : "";
  const judgeListed = useEffectEvent(() => assist.judge(listed, mail.messages, mail.glance));
  useEffect(() => {
    if (judgeIds) judgeListed();
  }, [judgeIds]);
  const asks = Object.fromEntries((glance?.needs ?? []).flatMap((m) => {
    const line = assist.judgement(m.id)?.ask;
    return line ? [[m.id, line]] : [];
  }));

  // One tip at a time.
  const introduceShortcut = hasAnyAppShortcut && !settings.seenAnyApp;
  const codes = useCodes(glance?.needs ?? [], now, actions.loadBody);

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
  const leaveSearch = (open: boolean) => {
    if(!term && listed.length){
      if(open)nav.openPeek(listed[0]);
      else scrollRef.current?.querySelector<HTMLButtonElement>(".find-people button")?.focus();
      return;
    }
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
          onClear={nav.clearSelection} onRead={() => nav.bulk("read")} onArchive={() => nav.bulk("archive")} onTrash={() => nav.bulk("trash")}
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
      <ListHeader mode={mode} filter={activeFilter} accounts={accounts} onFilter={nav.chooseFilter} loading={loading}
        refreshing={mode === "starred" ? mail.starredLoading : mail.refreshing}
        shown={unreadShown.length} allShown={!moreIn.length} onMode={nav.chooseMode} onSearch={nav.openSearch}
        onWarm={(next) => next === "starred" && mode !== "starred" && actions.loadStarred()}
        onAdd={actions.addAccount} needs={glance?.needs.length ?? 0}
        onMarkNeeds={() => { if (glance) actions.markRead(glance.needs.map(m => m.id)); }}
        onMarkAll={markAll} onRefresh={mode === "starred" ? () => actions.loadStarred(true) : actions.refresh}
        onSettings={() => nav.setView({ name: "settings" })} />
    );
  }

  function empty() {
    if (mail.error) return null;
    if (term) return <NoMatches query={term} searching={nav.searching} />;
    if (mode !== "inbox") return <EmptyList mode={mode} account={filterAccount} inboxCount={inboxUnread} onMode={nav.chooseMode} />;
    return null;
  }

  return (
    <div className={"view view-inbox" + (scrolled ? " is-scrolled" : "") + (quick ? " is-quick" : "")} data-mode={mode}>
      {header()}
      <div className="scroll" ref={scrollRef} onScroll={e=>{setScrolled(e.currentTarget.scrollTop>0);if(!searching)savedTop.current=e.currentTarget.scrollTop;}}>
        <Banners offline={mail.offline} lastChecked={mail.lastChecked} error={mail.error} reconnect={signedOut}
          refreshing={mail.refreshing} onRetry={actions.retry} onReconnect={actions.reconnect} />
        {!loading && glance && introduceShortcut && <AnyAppHint onDismiss={() => actions.updateSettings({ seenAnyApp: true })} />}
        {loading ? (
          <Skeleton />
        ) : searching && !term && listed.length ? (
          <section className="find-start" onKeyDown={e=>{
            if(e.key!=="ArrowDown"&&e.key!=="ArrowUp")return;
            e.preventDefault();
            const results=Array.from(e.currentTarget.querySelectorAll("button"));
            const next=results.indexOf(e.target as HTMLButtonElement)+(e.key==="ArrowDown"?1:-1);
            if(next<0)e.currentTarget.closest(".view")?.querySelector<HTMLInputElement>(".search-field input")?.focus();
            else results[next]?.focus();
          }}>
            <h2>{t("sky.senders")}</h2>
            <div className="find-people">
              {recentSenders(listed).map(m=><button type="button" key={m.id} onClick={()=>{
                  nav.setQuery(m.from.email);
                  scrollRef.current?.closest(".view")?.querySelector<HTMLInputElement>(".search-field input")?.focus();
                }}><MagnifyingGlass size={14}/><span>{m.from.name}</span></button>)}
            </div>
            <h2>{t("sky.recent")}</h2>
            {listed.slice(0,5).map(m=><button type="button" className="found-message" key={m.id} onClick={()=>nav.openPeek(m)}>
              <Swatch color={nav.accountById[m.accountId]?.color}/><span>{m.subject}</span>
              <time>{shortTime(locale,m.receivedAt,now)}</time>
            </button>)}
          </section>
        ) : hasRows ? (
          <MessageList key={activeFilter} messages={glance ? glance.others : listed} spam={spam} remote={remote}
            title={glance && <GlanceTitle theme={theme} total={total} onFold={onFold} key={activeFilter} glance={glance} onFilter={nav.chooseFilter} mail={mail} filter={activeFilter} checking={!glance.settled || assist.judging} quick={quick}/>}
            glance={glance && { ...glance, asks, codes, onToggleOthers: nav.toggleOthers, onMark: (m, mark) => actions.markSender(m.accountId, m.from, mark, m.id) }} searching={nav.searching} rest={rest} selected={selected} inStarred={mode === "starred"}
            removes={nav.removes} onToggleSelect={nav.toggleSelect}
            accountById={nav.accountById} filter={activeFilter} cursorId={nav.cursorId}
            snoozeFor={nav.snoozeFor} freshIds={mail.freshIds} now={now} capabilities={capabilities}
            showHint={!settings.seenHint && !introduceShortcut} singleAccount={accounts.length === 1} canLoadMore={moreIn.length > 0}
            loadingMore={mail.loadingMore} onLoadMore={() => actions.loadMore(moreIn)}
            onOpen={nav.openPeek} onAct={nav.actOnRow} onSnoozeMenu={nav.setSnoozeFor} onCursor={nav.setCursor} onSeen={actions.markSeen}
            onDismissHint={() => actions.updateSettings({ seenHint: true })} onAddAccount={actions.addAccount} />
        ) : (
          <>
            {spam}
            {empty()}
            {rest}
          </>
        )}
      </div>
    </div>
  );
}
