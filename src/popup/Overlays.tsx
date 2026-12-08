import { X } from "@phosphor-icons/react";
import { IconButton, Kbd } from "./ui.tsx";
import type { Capabilities } from "../shared/types.ts";

/** Matches the manifest's _execute_action command (Alt+Shift+G, which is Option+Shift+G on a Mac). */
const OPEN_KEYS = { modifier: /Mac/i.test(navigator.platform) ? "Option" : "Alt" };

const SHORTCUTS: readonly [label: string, keys: string[]][] = [
  ["Next or previous message", ["J", "K"]],
  ["Open message", ["Enter"]],
  ["Mark as read", ["R"]],
  ["Archive", ["E"]],
  ["Snooze", ["S"]],
  ["Select message", ["X"]],
  ["Star", ["*"]],
  ["Reply", ["Shift", "R"]],
  ["Summarize with Assist", ["Shift", "S"]],
  ["Undo", ["U"]],
  ["Search", ["/"]],
  ["Switch Inbox, People, Starred", ["V"]],
  ["Open in Gmail", ["G"]],
  ["Show one account", ["1", "2", "3"]],
  ["Show all accounts", ["0"]],
  ["Make bigger or smaller", ["+", "−"]],
  ["Back", ["Esc"]],
  ["Open Letterglance from any tab", [OPEN_KEYS.modifier, "Shift", "G"]],
];

interface ShortcutsProps {
  capabilities: Capabilities;
  assist: boolean;
  onClose: () => void;
}

export function Shortcuts({ capabilities, assist, onClose }: ShortcutsProps) {
  const rows = SHORTCUTS.filter(([label]) => (label !== "Archive" || capabilities.archive) && (label !== "Snooze" || capabilities.snooze)
    && (label !== "Summarize with Assist" || assist));
  return (
    <div className="sheet-scrim" onClick={onClose}>
      <div className="sheet" role="dialog" aria-label="Keyboard shortcuts" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <h2>Keyboard shortcuts</h2>
          <IconButton label="Close" shortcut="Esc" onClick={onClose}><X size={14} /></IconButton>
        </div>
        <dl className="shortcut-list">
          {rows.map(([label, keys]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{keys.map((key) => <Kbd key={key}>{key}</Kbd>)}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}
