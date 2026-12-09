import { useEffect, useRef, useState } from "react";
import { CaretDown, SlidersHorizontal } from "@phosphor-icons/react";
import { Segmented } from "./ui.tsx";
import { ModelSelect } from "./AssistSettings.tsx";
import type { Assist, AssistView } from "../ai/useAssist.ts";
import { MAX_INSTRUCTIONS_CHARS, SEND_DELAYS, cleanInstructions } from "../shared/model.ts";
import type { SendDelay, Settings, SummaryDetail } from "../shared/types.ts";

/** The character count appears only near the limit, so the box stays quiet while there is room. */
const COUNT_FROM = 400;
/** Typing is saved after this pause, so closing the popup mid-thought keeps what was written. */
const SAVE_AFTER_MS = 600;

const delayLabel = (seconds: SendDelay): string => (seconds ? `${seconds} seconds` : "Off");

interface InstructionsProps {
  value: string;
  onSave: (text: string) => void;
}

/**
 * Saved as typed after a short pause, and tidied (trimmed) when the box loses focus, so the text never changes under
 * the cursor. Stored text is cleaned again when read.
 */
function Instructions({ value, onSave }: InstructionsProps) {
  const [draft, setDraft] = useState(value);
  const saved = useRef(value);
  const save = (text: string) => {
    if (text === saved.current) return;
    saved.current = text;
    onSave(text);
  };
  useEffect(() => {
    const timer = setTimeout(() => save(draft), SAVE_AFTER_MS);
    return () => clearTimeout(timer);
  }, [draft]);
  const tidy = () => {
    const clean = cleanInstructions(draft);
    setDraft(clean);
    save(clean);
  };
  return (
    <>
      <p className="field-label">Additional instructions</p>
      <textarea className="field textarea" rows={4} maxLength={MAX_INSTRUCTIONS_CHARS} aria-label="Additional instructions"
        placeholder="For example: Mention amounts first. Keep replies friendly and short." value={draft}
        onChange={(e) => setDraft(e.target.value)} onBlur={tidy} />
      <p className="setting-detail">
        Added to summaries and suggested replies, and sent with them.
        {draft.length >= COUNT_FROM && ` ${draft.length} of ${MAX_INSTRUCTIONS_CHARS} characters.`}
      </p>
    </>
  );
}

interface AssistOptionsProps {
  assist: Assist;
  view: AssistView;
  settings: Settings;
  onChange: (patch: Partial<Settings>) => void;
}

function AssistOptions({ assist, view, settings, onChange }: AssistOptionsProps) {
  return (
    <div className="card card-pad">
      <p className="field-label">Assist model</p>
      <ModelSelect provider={view.provider} value={view.model} onChange={assist.setModel} />
      <p className="field-label">Summary detail</p>
      <Segmented<SummaryDetail> label="Summary detail" value={settings.summaryDetail} onChange={(summaryDetail) => onChange({ summaryDetail })}
        options={[{ value: "brief", label: "Brief" }, { value: "detailed", label: "Detailed" }]} />
      <p className="setting-detail">Detailed gives up to five points and keeps every date and amount.</p>
      <Instructions value={settings.assistInstructions} onSave={(assistInstructions) => onChange({ assistInstructions })} />
    </div>
  );
}

interface AdvancedSettingsProps {
  settings: Settings;
  assist: Assist;
  onChange: (patch: Partial<Settings>) => void;
}

/** Folded each time Settings opens: options most people never need to change. */
export function AdvancedSettings({ settings, assist, onChange }: AdvancedSettingsProps) {
  const [open, setOpen] = useState(false);
  return (
    <section className="settings-group">
      <h3 className="advanced-title">
        <button type="button" className={"advanced-toggle" + (open ? " is-open" : "")} aria-expanded={open} aria-controls="advanced-settings"
          onClick={() => setOpen(!open)}>
          <span><SlidersHorizontal aria-hidden="true" />Advanced</span>
          <CaretDown size={12} weight="bold" aria-hidden="true" className="advanced-caret" />
        </button>
      </h3>
      {open && (
        <div id="advanced-settings">
          <div className="card card-pad">
            <p className="field-label">Undo send</p>
            <select className="field select" aria-label="Undo send" value={settings.sendDelay}
              onChange={(e) => onChange({ sendDelay: Number(e.target.value) as SendDelay })}>
              {SEND_DELAYS.map((seconds) => <option key={seconds} value={seconds}>{delayLabel(seconds)}</option>)}
            </select>
            <p className="setting-detail">How long a reply waits before it is sent, so you can still undo it. It goes out even if you close Letterglance.</p>
          </div>
          {assist.view && <AssistOptions assist={assist} view={assist.view} settings={settings} onChange={onChange} />}
        </div>
      )}
    </section>
  );
}
