import { Kbd } from "./ui.tsx";
import { Sheet } from "./Sheet.tsx";
import type { Capabilities } from "../shared/types.ts";
import { useI18n } from "../i18n/react.tsx";
import type { MessageKey } from "../i18n/index.ts";

/** Matches the manifest's _execute_action command (Alt+Shift+G, which is Option+Shift+G on a Mac). */
const OPEN_KEYS = { modifier: /Mac/i.test(navigator.platform) ? "Option" : "Alt" };

// Key names are the same in every language.
const SHORTCUTS: readonly [label: MessageKey, keys: string[]][] = [
  ["shortcuts.move", ["J", "K"]],
  ["shortcuts.open", ["Enter"]],
  ["shortcuts.read", ["R"]],
  ["shortcuts.archive", ["E"]],
  ["shortcuts.trash", ["#"]],
  ["shortcuts.snooze", ["S"]],
  ["shortcuts.select", ["X"]],
  ["shortcuts.star", ["*"]],
  ["shortcuts.reply", ["Shift", "R"]],
  ["shortcuts.replyAll", ["Shift", "A"]],
  ["shortcuts.summarize", ["Shift", "S"]],
  ["shortcuts.undo", ["U"]],
  ["shortcuts.search", ["/"]],
  ["shortcuts.lists", ["V"]],
  ["shortcuts.gmail", ["G"]],
  ["shortcuts.oneAccount", ["1", "2", "3"]],
  ["shortcuts.allAccounts", ["0"]],
  ["shortcuts.size", ["+", "−"]],
  ["shortcuts.back", ["Esc"]],
  ["shortcuts.openAnywhere", [OPEN_KEYS.modifier, "Shift", "G"]],
];

interface ShortcutsProps {
  capabilities: Capabilities;
  assist: boolean;
  onClose: () => void;
}

export function Shortcuts({ capabilities, assist, onClose }: ShortcutsProps) {
  const { t } = useI18n();
  const rows = SHORTCUTS.filter(([label]) => (label !== "shortcuts.archive" || capabilities.archive)
    && (label !== "shortcuts.snooze" || capabilities.snooze) && (label !== "shortcuts.summarize" || assist));
  const groups: [MessageKey,MessageKey[]][]=[
    ["sky.navigation",["shortcuts.move","shortcuts.open","shortcuts.search","shortcuts.lists","shortcuts.back"]],
    ["sky.mail",["shortcuts.read","shortcuts.archive","shortcuts.trash","shortcuts.snooze","shortcuts.select","shortcuts.star","shortcuts.reply","shortcuts.replyAll","shortcuts.summarize","shortcuts.undo"]],
    ["sky.more",["shortcuts.gmail","shortcuts.oneAccount","shortcuts.allAccounts","shortcuts.size","shortcuts.openAnywhere"]]
  ];
  return (
    <Sheet title={t("shortcuts.title")} onClose={onClose}>
      {groups.map(([name,labels])=>(
        <section className="key-group" key={name}>
          <h3>{t(name)}</h3>
          <dl className="shortcut-list">
            {rows.filter(([label])=>labels.includes(label)).map(([label,keys])=>(
              <div key={label}>
                <dt>{t(label)}</dt>
                <dd>{keys.map(key=><Kbd key={key}>{key}</Kbd>)}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </Sheet>
  );
}
