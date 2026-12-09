import { useRef } from "react";
import type { KeyboardEvent } from "react";
import { Archive, ArrowClockwise, Check, Checks, Clock, GearSix, MagnifyingGlass, X } from "@phosphor-icons/react";
import { IconButton, SnoozeMenu, Spinner } from "./ui.tsx";
import { LIST_MODES } from "./useInboxNavigation.ts";
import { fullCount } from "../shared/model.ts";
import type { Capabilities, ListMode } from "../shared/types.ts";
import { isComposing } from "./hooks.ts";
import { useI18n } from "../i18n/react.tsx";

interface ListHeaderProps {
  mode: ListMode;
  /** Unread in the current list; shown beside its name. */
  count: number;
  refreshing: boolean;
  loading: boolean;
  /** Unread messages the list shows; older unread may still be in Gmail. */
  shown: number;
  allShown: boolean;
  onMode: (mode: ListMode) => void;
  /** Pointing at a list starts loading it, so it is usually in by the click. */
  onWarm: (mode: ListMode) => void;
  onSearch: () => void;
  onMarkAll: () => void;
  onRefresh: () => void;
  onSettings: () => void;
}

export function ListHeader({ mode, count, refreshing, loading, shown, allShown, onMode, onWarm, onSearch, onMarkAll, onRefresh, onSettings }: ListHeaderProps) {
  const i18n = useI18n();
  const { t } = i18n;
  const markLabel = t(allShown ? "header.markAll" : "header.markShown", { count: shown });
  return (
    <header className="head">
      <div className="modes" role="tablist" aria-label={t("header.lists")}>
        {LIST_MODES.map(({ id }) => (
          <button key={id} type="button" role="tab" className="mode" aria-selected={mode === id} onClick={() => onMode(id)}
            onPointerEnter={() => onWarm(id)} onFocus={() => onWarm(id)}
            title={t("header.listHint", { list: t(`list.${id}`) })}>
            {t(`list.${id}`)}
            {mode === id && mode !== "starred" && !loading && count > 0 && <span className="head-count">{fullCount(i18n, count)}</span>}
          </button>
        ))}
      </div>
      <div className="head-actions">
        <IconButton label={t("header.search")} shortcut="/" onClick={onSearch}><MagnifyingGlass size={16} /></IconButton>
        <IconButton label={shown ? markLabel : t("header.nothingToMark")} disabled={!shown || loading} onClick={onMarkAll}>
          <Checks size={16} />
        </IconButton>
        <IconButton label={t("header.refresh")} className={refreshing ? "is-spinning" : ""} disabled={refreshing || loading} onClick={onRefresh}>
          <ArrowClockwise size={16} />
        </IconButton>
        <IconButton label={t("settings.title")} onClick={onSettings}><GearSix size={16} /></IconButton>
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

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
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
  onSnoozeMenu: (open: boolean) => void;
  onSnooze: (until: number) => void;
}

export function SelectionHeader({ count, capabilities, snoozeOpen, onClear, onRead, onArchive, onSnoozeMenu, onSnooze }: SelectionHeaderProps) {
  const { t } = useI18n();
  return (
    <header className="head head-select">
      <IconButton label={t("header.clearSelection")} shortcut="Esc" onClick={onClear}><X size={15} /></IconButton>
      <span className="head-selected" aria-live="polite">{t("header.selected", { count })}</span>
      <div className="head-actions">
        <IconButton label={t("action.markRead")} shortcut="R" onClick={onRead}><Check size={16} /></IconButton>
        {capabilities.archive && <IconButton label={t("action.archive")} shortcut="E" onClick={onArchive}><Archive size={16} /></IconButton>}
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
