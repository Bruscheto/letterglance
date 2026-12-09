import { useState } from "react";
import { Sparkle } from "@phosphor-icons/react";
import { Segmented } from "./ui.tsx";
import { MAX_ASKS, MODELS, PROVIDER_NAMES, defaultModel } from "../ai/prompts.ts";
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
    <select className="field select" aria-label={t("assist.model")} value={value} onChange={(e) => onChange(e.target.value)}>
      {!known && <option value={value}>{value}</option>}
      {MODELS[provider].map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
    </select>
  );
}

function SetupCard({ assist }: { assist: Assist }) {
  const { t } = useI18n();
  const [choice, setChoice] = useState<Choice>("off");
  const [model, setModel] = useState("");
  const [apiKey, setApiKey] = useState("");
  const provider = choice === "off" ? null : choice;

  function choose(next: Choice) {
    setChoice(next);
    setModel(next === "off" ? "" : defaultModel(next));
    setApiKey("");
  }

  return (
    <div className="card card-pad">
      <p className="field-label">{t("assist.provider")}</p>
      <Segmented label={t("assist.title")} value={choice} onChange={choose}
        options={[{ value: "off", label: t("settings.off") }, { value: "openai", label: "OpenAI" }, { value: "anthropic", label: "Claude" }]} />
      {provider ? (
        <>
          <p className="field-label">{t("assist.model")}</p>
          <ModelSelect provider={provider} value={model} onChange={setModel} />
          <p className="field-label">{t("assist.apiKey")}</p>
          <input className="field" type="password" autoComplete="off" spellCheck={false}
            aria-label={t("assist.providerKey", { provider: PROVIDER_NAMES[provider] })}
            placeholder={KEY_PLACEHOLDER[provider]} value={apiKey} onChange={(e) => setApiKey(e.target.value)} />
          <KeyAdvice provider={provider} />
          <p className="setting-detail">
            {t("assist.consent", { provider: PROVIDER_NAMES[provider] })} {t("assist.keyStored", { provider: PROVIDER_NAMES[provider] })}
          </p>
          <button type="button" className="primary-btn wide" disabled={!apiKey.trim() || assist.saving}
            onClick={() => void assist.setup({ provider, model, apiKey })}>
            {t(assist.saving ? "assist.checking" : "assist.agree")}
          </button>
          {assist.setupError && <p className="setting-detail assist-error" role="alert">{assist.setupError}</p>}
        </>
      ) : (
        <p className="setting-detail">{t("assist.intro")}</p>
      )}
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
  return (
    <div className="card card-pad">
      <div className="assist-head">
        <span className="setting-label">{provider}</span>
        <span className="setting-detail">{t("assist.keyEnding", { hint: view.keyHint })}</span>
      </div>
      {assist.keyRejected && <p className="setting-detail">{t("assist.keyRejectedDetail", { provider })}</p>}
      <p className="field-label">{t("assist.summaryLanguage")}</p>
      <select className="field select" aria-label={t("assist.summaryLanguage")} value={language}
        onChange={(e) => onLanguage(e.target.value as SummaryLanguage)}>
        {SUMMARY_LANGUAGES.map((id) => <option key={id} value={id}>{t(`summaryLanguage.${id}`)}</option>)}
      </select>
      <p className="setting-detail">{t("assist.summaryLanguageDetail")}</p>
      <p className="setting-detail">{t("assist.consent", { provider })}</p>
      {!assist.needsConsent && (
        <label className="setting assist-explain">
          <span>
            <span className="setting-label">{t("assist.explain")}</span>
            <span className="setting-detail">{t("assist.explainDetail", { count: MAX_ASKS, provider })} {t("assist.explainConsent")}</span>
          </span>
          <input type="checkbox" role="switch" className="switch" checked={assist.explainOn} onChange={(e) => assist.setExplain(e.target.checked)} />
        </label>
      )}
      {assist.needsConsent && (
        <button type="button" className="primary-btn wide" onClick={assist.agree}>{t("assist.agree")}</button>
      )}
      <button type="button" className="text-btn assist-remove" onClick={assist.remove}>{t("assist.remove")}</button>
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
