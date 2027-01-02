import { useEffect, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent } from "react";
import { Archive, ArrowClockwise, CaretDown, Check, Tray, Users, Star, DotsThree, Clock, GearSix, MagnifyingGlass, Trash, X } from "@phosphor-icons/react";
import { IconButton, Menu, SnoozeMenu, Spinner, Swatch, onMenuTriggerPointerDown } from "./ui.tsx";
import { fullCount } from "../shared/model.ts";
import { LIST_MODES } from "./useInboxNavigation.ts";
import type { AccountView, Capabilities, ListMode } from "../shared/types.ts";
import { isComposing } from "./hooks.ts";
import { useI18n } from "../i18n/react.tsx";

interface ListHeaderProps {
  mode: ListMode;
  accounts: AccountView[];
  filter: string;
  onFilter: (id: string) => void;
  refreshing: boolean;
  loading: boolean;
  /** Unread messages the list shows; older unread may still be in Gmail. */
  shown: number;
  allShown: boolean;
  onMode: (mode: ListMode) => void;
  /** Pointing at a list starts loading it, so it is usually in by the click. */
  onWarm: (mode: ListMode) => void;
  onSearch: () => void;
  needs: number;
  onAdd: () => void;
  onMarkNeeds: () => void;
  onMarkAll: () => void;
  onRefresh: () => void;
  onSettings: () => void;
}

export function ListHeader({ mode, accounts, filter, onFilter, refreshing, loading, shown, allShown, onMode, onWarm, onSearch, onMarkAll, onRefresh, onSettings, onAdd, onMarkNeeds, needs }: ListHeaderProps) {
  const i18n = useI18n();
  const { t } = i18n;
  const [open, setOpen] = useState<"account" | "actions" | "waiting" | "quick" | "leaving" | null>(null);
  const quick = open === "quick" || open === "leaving";
  const hovering = quick || open === "waiting";
  const [pointed, setPointed] = useState<string | null>(null);
  // A rapid click can arrive before React paints the new pointer position.
  const pointerTarget = useRef<string | null>(null);
  function pointAt(id: string | null) {
    if (pointerTarget.current === id) return;
    pointerTarget.current = id;
    setPointed(id);
  }
  // Only the stacked dots start a hover. The whole picker keeps it open once spread.
  useEffect(() => {
    if (open !== "waiting" && open !== "leaving") return;
    const next = open === "waiting" ? "quick" : null;
    const timer = window.setTimeout(() => setOpen(state => state === open ? next : state), next ? 150 : 100);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!hovering) return;
    const dismiss = (event: KeyboardEvent) => {
      if (quick && event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
      }
      setOpen(null);
    };
    const closeHover = () => setOpen(null);
    document.addEventListener("keydown", dismiss, true);
    window.addEventListener("blur", closeHover);
    return () => {
      document.removeEventListener("keydown", dismiss, true);
      window.removeEventListener("blur", closeHover);
    };
  }, [hovering, quick]);
  const current = accounts.find(a => a.id === filter);
  const dots = accounts.slice(0, 4);
  if (current && !dots.includes(current)) dots[dots.length - 1] = current;
  const label = current?.label ?? (accounts.length === 1 ? accounts[0].label : t("air.all"));
  const preview = quick && pointed ? (pointed === "all" ? t("air.all") : accounts.find(a => a.id === pointed)?.label) : null;
  const close = () => setOpen(null);
  const choose = (next: "account" | "actions") => setOpen(next === open ? null : next);
  const select = (id: string) => { close(); onFilter(id); };
  // If the dots unfolded under a stationary pointer, the click still belongs to the original trigger.
  const selectDot = (id: string) => {
    if (pointerTarget.current !== id) return choose("account");
    onFilter(id);
  };
  const views = { inbox:Tray, people:Users, starred:Star };
  const unread = accounts.reduce((n, a) => n + a.unread, 0);
  const hasSubset = needs !== 0 && needs < shown;
  const markLabel = t(allShown ? "header.markAll" : "header.markShown", { count: shown });
  return (
    <header className="head">
      <div className="view-pickers">
        {accounts.length>0 && <div className="menu-anchor account-picker" style={{ "--dots": dots.length } as CSSProperties}
          onPointerEnter={() => setOpen(state => state === "leaving" ? "quick" : state)}
          onPointerLeave={() => {
            setOpen(state => state === "waiting" ? null : state === "quick" ? "leaving" : state);
          }}>
          <div className={"account-stack" + (quick ? " account-quick" : "")} role="group" aria-label={t("air.scope")}
            inert={!quick} data-filtered={!!current}>
            {dots.map((a, i) => (
              <button type="button" key={a.id} tabIndex={-1} aria-label={a.label} aria-pressed={filter === a.id}
                style={{ "--index": i } as CSSProperties} data-pointed={quick && pointed === a.id} title={a.email}
                onPointerMove={() => pointAt(a.id)} onClick={() => selectDot(a.id)}>
                <Swatch color={a.color}/>
              </button>
            ))}
            <button type="button" tabIndex={-1} aria-label={t("air.all")} aria-pressed={!current} data-pointed={quick && pointed === "all"}
              onPointerMove={() => pointAt("all")} onClick={() => selectDot("all")}>
              <Tray size={15}/>
            </button>
          </div>
          <button type="button" className="pick" aria-label={label} aria-description={current?.email ?? t("air.scope")}
            aria-haspopup="menu" aria-expanded={open==="account"}
            onPointerMove={() => pointAt(null)}
            onPointerDown={onMenuTriggerPointerDown} onClick={()=>choose("account")}>
            {accounts.length > 1 && <span className="account-dot-target" aria-hidden="true"
              onPointerEnter={event => {
                if (open || event.pointerType !== "mouse" || event.buttons) return;
                pointAt(null);
                setOpen("waiting");
              }}
              onPointerLeave={() => setOpen(state => state === "waiting" ? null : state)}
            />}
            <span className="account-label">{preview ?? label}</span>
            <CaretDown size={11} weight="bold"/>
          </button>
          {open==="account" && <Menu label={t("tabs.accounts")} onClose={close}>
            <button type="button" role="menuitemradio" aria-checked={!current} onClick={() => select("all")}>
              <Tray size={16}/><span>{t("air.all")}</span>{!loading && <small>{t("tabs.unread",{count:unread,n:fullCount(i18n, unread)})}</small>}{!current && <Check size={14} weight="bold"/>}
            </button>
            {accounts.map(a=><button type="button" key={a.id} role="menuitemradio" aria-checked={filter===a.id}
              onClick={() => select(a.id)}>
              <Swatch color={a.color}/><span>{a.label}<small>{a.email}</small></span>
              {a.id===filter && <Check size={14} weight="bold"/>}
              <small>{a.status==="reconnect" ? t("tabs.needsSignin") : !loading && t("tabs.unread",{count:a.unread,n:fullCount(i18n,a.unread)})}</small>
            </button>)}
          </Menu>}
        </div>}
      </div>
      {mode!=="inbox" && <button className="return-list" type="button" onClick={()=>onMode("inbox")}>{t(`list.${mode}`)} <X size={12}/></button>}
      <div className="head-actions">
        {/* aria-disabled rather than disabled, so the button keeps keyboard focus while it checks. */}
        <IconButton label={t("header.refresh")} className={refreshing ? "is-spinning" : ""} aria-disabled={refreshing || loading}
          onClick={() => { if (!refreshing && !loading) onRefresh(); }}><ArrowClockwise size={18} /></IconButton>
        <IconButton label={t("header.search")} shortcut="/" onClick={onSearch}><MagnifyingGlass size={18} /></IconButton>
        <IconButton label={t("settings.title")} onClick={onSettings}><GearSix size={18} /></IconButton>
        <span className="menu-anchor">
          <IconButton label={t("air.menu")} aria-haspopup="menu" aria-expanded={open==="actions"} onClick={() => choose("actions")}><DotsThree size={21} weight="bold"/></IconButton>
          {open==="actions" && <Menu label={t("air.menu")} onClose={close}>
            {LIST_MODES.map(({id}) => {
              const Icon=views[id];
              return <button key={id} type="button" role="menuitemradio" aria-checked={mode===id}
                onPointerEnter={() => onWarm(id)} onFocus={() => onWarm(id)}
                onClick={() => {close();onMode(id);}}>
                <Icon size={16}/><span>{t(`list.${id}`)}</span>{mode===id && <Check size={14} weight="bold"/>}
              </button>;
            })}
            <hr/>
            {hasSubset && <button type="button" role="menuitem" onClick={() => {close(); onMarkNeeds();}}>{t("study.markNeeds",{count: needs})}</button>}
            <button type="button" role="menuitem" disabled={!shown || loading} onClick={() => {close(); onMarkAll();}}>{shown ? markLabel : t("header.nothingToMark")}</button>
            <button type="button" role="menuitem" onClick={() => {close(); onAdd();}}>{t("tabs.add")}</button>
          </Menu>}
        </span>
      </div>
    </header>
  );
}

interface SearchHeaderProps {
  query: string;
  searching: boolean;
  onChange: (query: string) => void;
  onClose: () => void;
  /** Leaves the field for the first result: ArrowDown moves the cursor there, Enter opens it. */
  onFirst: (open: boolean) => void;
  /** Turns the typed sentence into a Gmail query with Assist; absent while Assist is off. */
  onAsk?: () => void;
  asking?: boolean;
}

const ASK_KEYS = /Mac/i.test(navigator.platform) ? "⌘↵" : "Ctrl ↵";

export function SearchHeader({ query, searching, onChange, onClose, onFirst, onAsk, asking = false }: SearchHeaderProps) {
  const { t } = useI18n();
  const ref = useRef<HTMLInputElement>(null);
  const canAsk = Boolean(onAsk && query.trim() && !asking);

  function onKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (isComposing(event)) return;
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      if (canAsk) onAsk?.();
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      if (query) onChange("");
      else onClose();
    }
    if (event.key === "ArrowDown" || event.key === "Enter") {
      event.preventDefault();
      ref.current?.blur();
      onFirst(event.key === "Enter");
    }
  }

  return (
    <header className="head head-search">
      <label className="search-field">
        <MagnifyingGlass size={15} aria-hidden="true" />
        <input ref={ref} type="search" autoFocus value={query} placeholder={t("header.search")} aria-label={t("header.search")} spellCheck={false}
          onChange={(e) => onChange(e.target.value)} onKeyDown={onKeyDown} />
        {(searching || asking) && <Spinner />}
        {onAsk && query.trim() && (
          <button type="button" className="text-btn search-ask" disabled={!canAsk} onClick={onAsk}
            title={t("header.askHint", { keys: ASK_KEYS })}>
            {t(asking ? "header.asking" : "header.ask")}
          </button>
        )}
      </label>
      <IconButton label={t("header.closeSearch")} shortcut="Esc" onClick={onClose}><X size={15} /></IconButton>
    </header>
  );
}

interface SelectionHeaderProps {
  count: number;
  capabilities: Capabilities;
  snoozeOpen: boolean;
  onClear: () => void;
  onRead: () => void;
  onArchive: () => void;
  onTrash: () => void;
  onSnoozeMenu: (open: boolean) => void;
  onSnooze: (until: number) => void;
}

export function SelectionHeader({ count, capabilities, snoozeOpen, onClear, onRead, onArchive, onTrash, onSnoozeMenu, onSnooze }: SelectionHeaderProps) {
  const { t } = useI18n();
  return (
    <header className="head head-select">
      <IconButton label={t("header.clearSelection")} shortcut="Esc" onClick={onClear}><X size={15} /></IconButton>
      <span className="head-selected" aria-live="polite">{t("header.selected", { count })}</span>
      <div className="head-actions">
        <IconButton label={t("action.markRead")} shortcut="R" onClick={onRead}><Check size={16} /></IconButton>
        {capabilities.archive && <IconButton label={t("action.archive")} shortcut="E" onClick={onArchive}><Archive size={16} /></IconButton>}
        <IconButton label={t("action.trash")} shortcut="#" onClick={onTrash}><Trash size={16} /></IconButton>
        {capabilities.snooze && (
          <span className="menu-anchor">
            <IconButton label={t("action.snooze")} shortcut="S" aria-expanded={snoozeOpen} onClick={() => onSnoozeMenu(!snoozeOpen)}><Clock size={16} /></IconButton>
            {snoozeOpen && <SnoozeMenu onClose={() => onSnoozeMenu(false)} onPick={onSnooze} />}
          </span>
        )}
      </div>
    </header>
  );
}
