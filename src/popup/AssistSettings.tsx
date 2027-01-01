import { useEffect, useState } from "react";
import { Sparkle } from "@phosphor-icons/react";
import { SelectField, FieldLabel, Segmented, SwitchRow } from "./ui.tsx";
import { AboutSheet, ConsentSheet } from "./DataSheets.tsx";
import { MAX_JUDGED, MODELS, PROVIDER_NAMES, defaultModel } from "../ai/prompts.ts";
import type { Assist, AssistView } from "../ai/useAssist.ts";
import type { AssistProvider } from "../ai/types.ts";
import { SUMMARY_LANGUAGES } from "../shared/model.ts";
import type { SummaryLanguage } from "../shared/types.ts";
import { useI18n } from "../i18n/react.tsx";
import type { MessageKey } from "../i18n/index.ts";

type Choice = "off" | AssistProvider;

const KEY_PLACEHOLDER: Record<AssistProvider, string> = { openai: "sk-…", anthropic: "sk-ant-…" };

/** Where to make a key just for Letterglance, with a spending cap, so a leaked key can only cost so much. */
const KEY_ADVICE: Record<AssistProvider, { text: MessageKey; href: string; link: MessageKey }> = {
  openai: { text: "assist.adviceOpenai", href: "https://platform.openai.com/api-keys", link: "assist.adviceOpenaiLink" },
  anthropic: { text: "assist.adviceClaude", href: "https://platform.claude.com/settings/workspaces", link: "assist.adviceClaudeLink" },
};

function KeyAdvice({ provider }: { provider: AssistProvider }) {
  const { t } = useI18n();
  const advice = KEY_ADVICE[provider];
  return (
    <p className="setting-detail">
      {t(advice.text)} <a href={advice.href} target="_blank" rel="noreferrer">{t(advice.link)}</a>
    </p>
  );
}

interface ModelSelectProps {
  provider: AssistProvider;
  value: string;
  onChange: (model: string) => void;
}

export function ModelSelect({ provider, value, onChange }: ModelSelectProps) {
  const { t } = useI18n();
  const known = MODELS[provider].some((m) => m.id === value);
  return (
    <SelectField aria-label={t("assist.model")} value={value} onChange={(e) => onChange(e.target.value)}>
      {!known && <option value={value}>{value}</option>}
      {MODELS[provider].map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
    </SelectField>
  );
}

function SetupCard({ assist }: { assist: Assist }) {
  const { t } = useI18n();
  const [choice, setChoice] = useState<Choice>("off");
  const [model, setModel] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [consenting, setConsenting] = useState(false);
  const [access, setAccess] = useState<"checking" | "needed" | "waiting" | "allowed">("checking");
  /** An error belongs to an attempt made in the open sheet, not to an earlier one. */
  const [tried, setTried] = useState(false);
  const provider = choice === "off" ? null : choice;

  const { accessGranted } = assist;
  useEffect(() => {
    if (!provider) return;
    let active = true;
    accessGranted(provider).catch(() => false).then((ok) => {
      if (active) setAccess(ok ? "allowed" : "needed");
    });
    return () => { active = false; };
  }, [provider, accessGranted]);

  async function allow(provider: AssistProvider) {
    setAccess("waiting");
    const ok = await assist.requestAccess(provider).catch(() => false);
    setAccess(ok ? "allowed" : "needed");
  }

  function agree(next: AssistProvider) {
    setTried(true);
    void assist.setup({ provider: next, model, apiKey }).then((on) => on && setConsenting(false));
  }

  function choose(next: Choice) {
    if (next === choice || access === "waiting") return;
    setAccess("checking");
    setChoice(next);
    setModel(next === "off" ? "" : defaultModel(next));
    setApiKey("");
  }

  return (
    <div className="card card-pad">
      <FieldLabel label={t("assist.provider")} info={t("assist.intro")} />
      <Segmented label={t("assist.title")} value={choice} onChange={choose}
        options={[{ value: "off", label: t("settings.off") }, { value: "openai", label: "OpenAI" }, { value: "anthropic", label: "Claude" }]} />
      {provider && (access === "needed" || access === "waiting") && (
        <>
          <p className="assist-access-help">{t("assist.accessHelp", { provider: PROVIDER_NAMES[provider] })}</p>
          <button type="button" className="primary-btn wide" disabled={access === "waiting"} onClick={() => void allow(provider)}>
            {t(access === "waiting" ? "assist.waitingAccess" : "assist.allowAccess")}
          </button>
        </>
      )}
      {provider && access === "allowed" ? (
        <>
          <p className="field-label">{t("assist.model")}</p>
          <ModelSelect provider={provider} value={model} onChange={setModel} />
          <p className="field-label">{t("assist.apiKey")}</p>
          <input className="field" type="password" autoComplete="off" spellCheck={false}
            aria-label={t("assist.providerKey", { provider: PROVIDER_NAMES[provider] })}
            placeholder={KEY_PLACEHOLDER[provider]} value={apiKey} onChange={(e) => setApiKey(e.target.value)} />
          <KeyAdvice provider={provider} />
          <button type="button" className="primary-btn wide" disabled={!apiKey.trim()} onClick={() => {
            setTried(false);
            setConsenting(true);
          }}>
            {t("assist.turnOn")}
          </button>
          {consenting && (
            <ConsentSheet title={t("assist.consentTitle", { provider: PROVIDER_NAMES[provider] })}
              text={[t("assist.consent", { provider: PROVIDER_NAMES[provider] }), t("assist.keyStored", { provider: PROVIDER_NAMES[provider] })]}
              busy={assist.saving} error={tried ? assist.setupError : null} onAgree={() => agree(provider)} onClose={() => setConsenting(false)} />
          )}
        </>
      ) : null}
    </div>
  );
}

interface SavedCardProps {
  assist: Assist;
  view: AssistView;
  language: SummaryLanguage;
  onLanguage: (language: SummaryLanguage) => void;
}

/** The model, summary detail and additional instructions sit in Advanced; language is the choice most people want. */
function SavedCard({ assist, view, language, onLanguage }: SavedCardProps) {
  const { t } = useI18n();
  const provider = PROVIDER_NAMES[view.provider];
  const [sheet, setSheet] = useState<"consent" | "judge" | "about" | null>(null);
  const close = () => setSheet(null);
  return (
    <div className="card card-pad">
      <div className="assist-head">
        <span className="setting-label">{provider}</span>
        <span className="setting-detail">{t("assist.keyEnding", { hint: view.keyHint })}</span>
      </div>
      {assist.keyRejected && <p className="setting-detail">{t("assist.keyRejectedDetail", { provider })}</p>}
      {!assist.needsConsent && (
        <SwitchRow className="assist-judge" label={t("assist.judge")} info={t("assist.judgeShort")} checked={assist.judgeOn}
          onChange={(on) => (on ? setSheet("judge") : assist.setJudge(false))} />
      )}
      <FieldLabel label={t("assist.summaryLanguage")} info={t("assist.summaryLanguageDetail")} />
      <SelectField aria-label={t("assist.summaryLanguage")} value={language}
        onChange={(e) => onLanguage(e.target.value as SummaryLanguage)}>
        {SUMMARY_LANGUAGES.map((id) => <option key={id} value={id}>{t(`summaryLanguage.${id}`)}</option>)}
      </SelectField>
      {assist.needsConsent && (
        <button type="button" className="primary-btn wide" onClick={() => setSheet("consent")}>{t("assist.agree")}</button>
      )}
      <div className="assist-foot">
        <button type="button" className="text-btn" onClick={() => setSheet("about")}>{t("assist.whatsSent")}</button>
        <button type="button" className="text-btn" onClick={assist.remove}>{t("assist.remove")}</button>
      </div>
      {sheet === "consent" && (
        <ConsentSheet title={t("assist.consentTitle", { provider })} text={[t("assist.consent", { provider }), t("assist.keyStored", { provider })]}
          onAgree={() => { assist.agree(); close(); }} onClose={close} />
      )}
      {sheet === "judge" && (
        <ConsentSheet title={t("assist.judge")} text={[t("assist.judgeSends", { count: MAX_JUDGED, provider }), t("assist.judgeScope"), t("assist.judgeCost", { provider })]}
          onAgree={() => { assist.setJudge(true); close(); }} onClose={close} />
      )}
      {sheet === "about" && <AboutSheet provider={view.provider} judgeOn={assist.judgeOn} onClose={close} />}
    </div>
  );
}

interface AssistSettingsProps {
  assist: Assist;
  language: SummaryLanguage;
  onLanguage: (language: SummaryLanguage) => void;
}

/** Off until the user chooses a provider, pastes their key and agrees to what is sent. */
export function AssistSettings({ assist, language, onLanguage }: AssistSettingsProps) {
  const { t } = useI18n();
  return (
    <section className="settings-group">
      <h3 className="settings-title"><Sparkle aria-hidden="true" />{t("assist.title")}</h3>
      {assist.view ? <SavedCard assist={assist} view={assist.view} language={language} onLanguage={onLanguage} /> : <SetupCard assist={assist} />}
    </section>
  );
}
