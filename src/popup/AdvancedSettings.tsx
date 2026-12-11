import { useEffect, useEffectEvent, useRef, useState } from "react";
import { CaretDown, SlidersHorizontal } from "@phosphor-icons/react";
import { SelectField, FieldLabel, Segmented } from "./ui.tsx";
import { ModelSelect } from "./AssistSettings.tsx";
import type { Assist, AssistView } from "../ai/useAssist.ts";
import { MAX_INSTRUCTIONS_CHARS, SEND_DELAYS, cleanInstructions } from "../shared/model.ts";
import type { SendDelay, Settings, SummaryDetail } from "../shared/types.ts";
import { useI18n } from "../i18n/react.tsx";

/** The character count appears only near the limit, so the box stays quiet while there is room. */
const COUNT_FROM = 400;
/** Typing is saved after this pause, so closing the popup mid-thought keeps what was written. */
const SAVE_AFTER_MS = 600;

interface InstructionsProps {
  value: string;
  onSave: (text: string) => void;
}

/**
 * Saved as typed after a short pause, and tidied (trimmed) when the box loses focus, so the text never changes under
 * the cursor. Stored text is cleaned again when read.
 */
function Instructions({ value, onSave }: InstructionsProps) {
  const { t } = useI18n();
  const [draft, setDraft] = useState(value);
  const saved = useRef(value);
  const save = (text: string) => {
    if (text === saved.current) return;
    saved.current = text;
    onSave(text);
  };
  const saveDraft = useEffectEvent(save);
  useEffect(() => {
    const timer = setTimeout(() => saveDraft(draft), SAVE_AFTER_MS);
    return () => clearTimeout(timer);
  }, [draft]);
  const tidy = () => {
    const clean = cleanInstructions(draft);
    setDraft(clean);
    save(clean);
  };
  return (
    <>
      <FieldLabel label={t("advanced.instructions")} info={t("advanced.instructionsDetail")} />
      <textarea className="field textarea" rows={4} maxLength={MAX_INSTRUCTIONS_CHARS} aria-label={t("advanced.instructions")}
        placeholder={t("advanced.instructionsPlaceholder")} value={draft}
        onChange={(e) => setDraft(e.target.value)} onBlur={tidy} />
      {draft.length >= COUNT_FROM && (
        <p className="setting-detail">{t("advanced.characters", { count: draft.length, max: MAX_INSTRUCTIONS_CHARS })}</p>
      )}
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
  const { t } = useI18n();
  return (
    <div className="card card-pad">
      <p className="field-label">{t("advanced.model")}</p>
      <ModelSelect provider={view.provider} value={view.model} onChange={assist.setModel} />
      <FieldLabel label={t("advanced.detail")} info={t("advanced.detailDetail")} />
      <Segmented<SummaryDetail> label={t("advanced.detail")} value={settings.summaryDetail} onChange={(summaryDetail) => onChange({ summaryDetail })}
        options={[{ value: "brief", label: t("advanced.brief") }, { value: "detailed", label: t("advanced.detailed") }]} />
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
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <section className="settings-group">
      <h3 className="advanced-title">
        <button type="button" className={"advanced-toggle" + (open ? " is-open" : "")} aria-expanded={open} aria-controls="advanced-settings"
          onClick={() => setOpen(!open)}>
          <span><SlidersHorizontal aria-hidden="true" />{t("advanced.title")}</span>
          <CaretDown size={12} weight="bold" aria-hidden="true" className="advanced-caret" />
        </button>
      </h3>
      {open && (
        <div id="advanced-settings">
          <div className="card card-pad">
            <FieldLabel label={t("advanced.undoSend")} info={t("advanced.undoSendDetail")} />
            <SelectField aria-label={t("advanced.undoSend")} value={settings.sendDelay}
              onChange={(e) => onChange({ sendDelay: Number(e.target.value) as SendDelay })}>
              {SEND_DELAYS.map((seconds) => (
                <option key={seconds} value={seconds}>{seconds ? t("advanced.seconds", { count: seconds }) : t("settings.off")}</option>
              ))}
            </SelectField>
          </div>
          {assist.view && <AssistOptions assist={assist} view={assist.view} settings={settings} onChange={onChange} />}
        </div>
      )}
    </section>
  );
}
