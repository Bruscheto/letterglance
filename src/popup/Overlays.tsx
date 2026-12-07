import { X } from "@phosphor-icons/react";
import { IconButton, Kbd } from "./ui.tsx";
import type { Capabilities } from "../shared/types.ts";

const SHORTCUTS: readonly [label: string, keys: string[]][] = [
  ["Next or previous message", ["J", "K"]],
  ["Open message", ["Enter"]],
  ["Mark as read", ["R"]],
  ["Archive", ["E"]],
  ["Snooze", ["S"]],
  ["Undo", ["U"]],
  ["Open in Gmail", ["G"]],
  ["Show one account", ["1", "2", "3"]],
  ["Show all accounts", ["0"]],
  ["Make bigger or smaller", ["+", "−"]],
  ["Back", ["Esc"]],
];

export function Shortcuts({ capabilities, onClose }: { capabilities: Capabilities; onClose: () => void }) {
  const rows = SHORTCUTS.filter(([label]) => (label !== "Archive" || capabilities.archive) && (label !== "Snooze" || capabilities.snooze));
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
