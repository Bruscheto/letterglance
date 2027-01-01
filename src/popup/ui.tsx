import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { ButtonHTMLAttributes, CSSProperties, FormEvent, KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent, ReactNode, SelectHTMLAttributes } from "react";
import { CalendarBlank, CaretDown } from "@phosphor-icons/react";
import { InfoTip } from "./InfoTip.tsx";
import { snoozeOptions } from "../shared/model.ts";
import { snoozeTime } from "../shared/time.ts";
import type { AccountColor } from "../shared/types.ts";
import { useI18n } from "../i18n/react.tsx";

const MENU_EDGE_PX = 4;
/** The most space the stylesheet leaves between an upward menu and its anchor. */
const MENU_GAP_PX = 8;

export function SelectField(props: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <div className="select-field">
      <select {...props} className="field" />
      <CaretDown aria-hidden="true" size="1em" />
    </div>
  );
}

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  shortcut?: string;
  children: ReactNode;
}

// An open trigger closes its menu on click. A closed trigger must still dismiss other menus on pointerdown.
export function onMenuTriggerPointerDown(event: ReactPointerEvent<HTMLButtonElement>) {
  if (event.currentTarget.ariaExpanded === "true") event.stopPropagation();
}

export function IconButton({ label, shortcut, className = "", children, ...props }: IconButtonProps) {
  const { t } = useI18n();
  return (
    <button type="button" className={"icon-btn " + className} aria-label={label} title={shortcut ? t("common.withShortcut", { label, shortcut }) : label}
      onPointerDown={props["aria-expanded"] === undefined ? undefined : onMenuTriggerPointerDown}
      {...props}>
      {children}
    </button>
  );
}

export function Swatch({ color }: { color: AccountColor | undefined }) {
  return <span className="swatch" data-color={color} aria-hidden="true" />;
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="kbd">{children}</kbd>;
}

interface MenuProps {
  label: string;
  onClose: () => void;
  /** Open above the anchor instead of checking for room below. */
  up?: boolean;
  children: ReactNode;
}

/** A small popover menu: focuses its first item, and closes on Escape or a click outside. */
export function Menu({ label, onClose, up = false, children }: MenuProps) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  const [flipped, setFlipped] = useState(up);
  const [maxHeight, setMaxHeight] = useState<number>();

  // A menu that would run past the bottom of the scrolling area opens on the side with more room. If it doesn't fit
  // there either (large popup sizes), it scrolls inside that room, so it never covers its own button.
  useLayoutEffect(() => {
    const menu = ref.current;
    const bounds = menu?.closest(".scroll, .peek, .settings-scroll")?.getBoundingClientRect();
    const anchor = menu?.offsetParent?.getBoundingClientRect();
    if (!menu || !bounds || !anchor) return;
    const { top, bottom, height } = menu.getBoundingClientRect();
    if (bottom <= bounds.bottom - MENU_EDGE_PX) return;
    const zoom = height / menu.offsetHeight;
    const below = bounds.bottom - MENU_EDGE_PX - top;
    const above = anchor.top - MENU_GAP_PX * zoom - bounds.top - MENU_EDGE_PX;
    const room = Math.max(above, below);
    setFlipped(above > below);
    if (room < height) setMaxHeight(room / zoom);
  }, []);

  // Focus once on open; read onClose through a ref so parent re-renders don't steal focus back.
  useEffect(() => {
    const menu = ref.current;
    const first = menu?.querySelector<HTMLButtonElement>('[role="menuitemradio"][aria-checked="true"]') ?? menu?.querySelector("button");
    // React runs this effect before a flip is on the page, and focusing then would scroll the list to the old place.
    queueMicrotask(() => first?.focus());
    function onPointer(event: PointerEvent) {
      if (!ref.current?.contains(event.target as Node)) close.current();
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.stopPropagation();
        event.preventDefault();
        const trigger = menu?.parentElement?.querySelector<HTMLButtonElement>('button[aria-expanded="true"]');
        close.current();
        trigger?.focus({ preventScroll: true });
        return;
      }
      if (!menu?.contains(event.target as Node) || event.target instanceof HTMLInputElement) return;
      const items = Array.from(menu.querySelectorAll<HTMLButtonElement>("button:enabled"));
      if (!items.length) return;
      const index = items.indexOf(document.activeElement as HTMLButtonElement);
      const next = event.key === "ArrowDown" ? (index + 1) % items.length
        : event.key === "ArrowUp" ? (index + items.length - 1) % items.length
        : event.key === "Home" ? 0 : event.key === "End" ? items.length - 1 : -1;
      if (next < 0) return;
      event.preventDefault();
      event.stopPropagation();
      items[next].focus();
    }
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey, true);
    };
  }, []);

  return (
    <div className={"menu" + (flipped ? " menu-up" : "")} role="menu" aria-label={label} style={{ maxHeight }} ref={ref}>
      {children}
    </div>
  );
}

interface SnoozeMenuProps {
  onPick: (until: number) => void;
  onClose: () => void;
}

const PICK_HOUR = 9;
const pad = (n: number): string => String(n).padStart(2, "0");

/** A time as a datetime-local value ("2026-12-09T09:00"), in local time. */
function localInput(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function tomorrowMorning(now = new Date()): number {
  const next = new Date(now);
  next.setDate(next.getDate() + 1);
  next.setHours(PICK_HOUR, 0, 0, 0);
  return next.getTime();
}

/** Preset times, and a date and time of the user's choosing. */
export function SnoozeMenu({ onPick, onClose }: SnoozeMenuProps) {
  const i18n = useI18n();
  const { t } = i18n;
  const [custom, setCustom] = useState<string | null>(null);
  const until = custom ? new Date(custom).getTime() : NaN;
  const valid = until > Date.now();

  function submit(event: FormEvent) {
    event.preventDefault();
    if (valid) onPick(until);
  }

  return (
    <Menu label={t("snooze.until")} onClose={onClose}>
      {custom === null ? (
        <>
          {snoozeOptions(i18n).map((option) => (
            <button key={option.id} type="button" role="menuitem" onClick={() => onPick(option.until)}>
              <span>{option.label}</span>
              <span className="menu-detail">{snoozeTime(i18n, option.until)}</span>
            </button>
          ))}
          <span className="menu-sep" role="separator" />
          <button type="button" role="menuitem" onClick={() => setCustom(localInput(tomorrowMorning()))}>
            <span>{t("snooze.pick")}</span>
            <CalendarBlank size={14} className="menu-detail" aria-hidden="true" />
          </button>
        </>
      ) : (
        <form className="menu-form" onSubmit={submit}>
          <input type="datetime-local" className="field" aria-label={t("snooze.until")} autoFocus required
            value={custom} min={localInput(Date.now())} onChange={(e) => setCustom(e.target.value)} />
          <p className="menu-detail">{valid ? t("snooze.back", { time: snoozeTime(i18n, until) }) : t("snooze.future")}</p>
          <div className="menu-form-actions">
            <button type="button" className="text-btn" onClick={() => setCustom(null)}>{t("common.back")}</button>
            <button type="submit" className="primary-btn compact" disabled={!valid}>{t("action.snooze")}</button>
          </div>
        </form>
      )}
    </Menu>
  );
}

/** A control's label, with its help behind an info icon at the right end of the row. */
export function FieldLabel({ label, info }: { label: string; info?: string }) {
  return (
    <div className="field-head">
      <p className="field-label">{label}</p>
      {info && <InfoTip label={label} text={info} />}
    </div>
  );
}

interface SwitchRowProps {
  label: string;
  info?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  className?: string;
}

/** A labelled switch; the whole row toggles it, except its info icon. */
export function SwitchRow({ label, info, checked, onChange, className = "" }: SwitchRowProps) {
  const id = useId();
  return (
    <label className={"setting " + className} htmlFor={id}>
      <span className="setting-name">
        <span className="setting-label">{label}</span>
        {info && <InfoTip label={label} text={info} />}
      </span>
      <input id={id} aria-label={label} type="checkbox" role="switch" className="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

export function Spinner() {
  return <span className="spinner" aria-hidden="true" />;
}

/** Give a radio group one Tab stop and keep arrow navigation inside it. */
export function navigateRadios(event: ReactKeyboardEvent<HTMLDivElement>) {
  const step = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1
    : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0;
  if (!step || event.altKey || event.ctrlKey || event.metaKey) return;
  const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]'));
  const index = buttons.findIndex((button) => button === event.target);
  if (index < 0) return;
  event.preventDefault();
  const next = buttons[(index + step + buttons.length) % buttons.length];
  next.focus();
  next.click();
}

interface SegmentedProps<T extends string> {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
}

export function Segmented<T extends string>({ label, value, options, onChange }: SegmentedProps<T>) {
  return (
    <div className="segmented" role="radiogroup" onKeyDown={navigateRadios} aria-label={label}
      style={{ "--count": options.length, "--index": Math.max(0, options.findIndex((o) => o.value === value)) } as CSSProperties}>
      <span className="segmented-thumb" aria-hidden="true" />
      {options.map((option) => (
        <button key={option.value} type="button" role="radio" tabIndex={value === option.value ? 0 : -1} aria-checked={value === option.value} title={option.label}
          onClick={() => onChange(option.value)}>
          {option.label}
        </button>
      ))}
    </div>
  );
}
