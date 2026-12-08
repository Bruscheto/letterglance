import { useRef } from "react";
import type { KeyboardEvent } from "react";
import { Archive, ArrowClockwise, Check, Checks, Clock, GearSix, MagnifyingGlass, X } from "@phosphor-icons/react";
import { IconButton, SnoozeMenu, Spinner } from "./ui.tsx";
import { LIST_MODES } from "./useInboxNavigation.ts";
import { fullCount } from "../shared/model.ts";
import type { Capabilities, ListMode } from "../shared/types.ts";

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
  const markLabel = allShown ? `Mark all ${shown} as read` : `Mark ${shown} shown as read`;
  return (
    <header className="head">
      <div className="modes" role="tablist" aria-label="Lists">
        {LIST_MODES.map(({ id, label }) => (
          <button key={id} type="button" role="tab" className="mode" aria-selected={mode === id} onClick={() => onMode(id)}
            onPointerEnter={() => onWarm(id)} onFocus={() => onWarm(id)}
            title={`${label} (V to switch)`}>
            {label}
            {mode === id && mode !== "starred" && !loading && count > 0 && <span className="head-count">{fullCount(count)}</span>}
          </button>
        ))}
      </div>
      <div className="head-actions">
        <IconButton label="Search mail" shortcut="/" onClick={onSearch}><MagnifyingGlass size={16} /></IconButton>
        <IconButton label={shown ? markLabel : "Nothing to mark as read"} disabled={!shown || loading} onClick={onMarkAll}>
          <Checks size={16} />
        </IconButton>
        <IconButton label="Check for new mail" className={refreshing ? "is-spinning" : ""} disabled={refreshing || loading} onClick={onRefresh}>
          <ArrowClockwise size={16} />
        </IconButton>
        <IconButton label="Settings" onClick={onSettings}><GearSix size={16} /></IconButton>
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
  const ref = useRef<HTMLInputElement>(null);
  const canAsk = Boolean(onAsk && query.trim() && !asking);

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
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
        <input ref={ref} type="search" autoFocus value={query} placeholder="Search mail" aria-label="Search mail" spellCheck={false}
          onChange={(e) => onChange(e.target.value)} onKeyDown={onKeyDown} />
        {(searching || asking) && <Spinner />}
        {onAsk && query.trim() && (
          <button type="button" className="text-btn search-ask" disabled={!canAsk} onClick={onAsk}
            title={`Turn this into a Gmail search with Assist (${ASK_KEYS})`}>
            {asking ? "Asking…" : "Ask"}
          </button>
        )}
      </label>
      <IconButton label="Close search" shortcut="Esc" onClick={onClose}><X size={15} /></IconButton>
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
  return (
    <header className="head head-select">
      <IconButton label="Clear selection" shortcut="Esc" onClick={onClear}><X size={15} /></IconButton>
      <span className="head-selected" aria-live="polite">{count} selected</span>
      <div className="head-actions">
        <IconButton label="Mark as read" shortcut="R" onClick={onRead}><Check size={16} /></IconButton>
        {capabilities.archive && <IconButton label="Archive" shortcut="E" onClick={onArchive}><Archive size={16} /></IconButton>}
        {capabilities.snooze && (
          <span className="menu-anchor">
            <IconButton label="Snooze" shortcut="S" aria-expanded={snoozeOpen} onClick={() => onSnoozeMenu(!snoozeOpen)}><Clock size={16} /></IconButton>
            {snoozeOpen && <SnoozeMenu onClose={() => onSnoozeMenu(false)} onPick={onSnooze} />}
          </span>
        )}
      </div>
    </header>
  );
}
