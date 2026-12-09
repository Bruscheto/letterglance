import { useState } from "react";
import { Sparkle } from "@phosphor-icons/react";
import { Segmented } from "./ui.tsx";
import { MODELS, PROVIDER_NAMES, consentText, defaultModel, explainText } from "../ai/prompts.ts";
import type { Assist, AssistView } from "../ai/useAssist.ts";
import type { AssistProvider } from "../ai/types.ts";
import { SUMMARY_LANGUAGES } from "../shared/model.ts";
import type { SummaryLanguage } from "../shared/types.ts";

type Choice = "off" | AssistProvider;

const CHOICES: readonly { value: Choice; label: string }[] = [
  { value: "off", label: "Off" },
  { value: "openai", label: "OpenAI" },
  { value: "anthropic", label: "Claude" },
];

const KEY_PLACEHOLDER: Record<AssistProvider, string> = { openai: "sk-…", anthropic: "sk-ant-…" };

/** Where to make a key just for Letterglance, with a spending cap, so a leaked key can only cost so much. */
const KEY_ADVICE: Record<AssistProvider, { text: string; href: string; link: string }> = {
  openai: {
    text: "Use a key made just for Letterglance and give it a monthly spend limit with a hard limit.",
    href: "https://platform.openai.com/api-keys",
    link: "OpenAI API keys",
  },
  anthropic: {
    text: "Use a key made just for Letterglance, in a workspace with a monthly spend limit.",
    href: "https://platform.claude.com/settings/workspaces",
    link: "Claude Console workspaces",
  },
};

function KeyAdvice({ provider }: { provider: AssistProvider }) {
  const advice = KEY_ADVICE[provider];
  return (
    <p className="setting-detail">
      {advice.text} <a href={advice.href} target="_blank" rel="noreferrer">{advice.link}</a>
    </p>
  );
}

interface ModelSelectProps {
  provider: AssistProvider;
  value: string;
  onChange: (model: string) => void;
}

export function ModelSelect({ provider, value, onChange }: ModelSelectProps) {
  const known = MODELS[provider].some((m) => m.id === value);
  return (
    <select className="field select" aria-label="Model" value={value} onChange={(e) => onChange(e.target.value)}>
      {!known && <option value={value}>{value}</option>}
      {MODELS[provider].map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
    </select>
  );
}

function SetupCard({ assist }: { assist: Assist }) {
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
      <p className="field-label">AI provider</p>
      <Segmented label="Assist" value={choice} options={CHOICES} onChange={choose} />
      {provider ? (
        <>
          <p className="field-label">Model</p>
          <ModelSelect provider={provider} value={model} onChange={setModel} />
          <p className="field-label">API key</p>
          <input className="field" type="password" autoComplete="off" spellCheck={false} aria-label={`${PROVIDER_NAMES[provider]} API key`}
            placeholder={KEY_PLACEHOLDER[provider]} value={apiKey} onChange={(e) => setApiKey(e.target.value)} />
          <KeyAdvice provider={provider} />
          <p className="setting-detail">{consentText(provider)} Your key is stored encrypted in this browser, and you pay {PROVIDER_NAMES[provider]} for what you use.</p>
          <button type="button" className="primary-btn wide" disabled={!apiKey.trim() || assist.saving}
            onClick={() => void assist.setup({ provider, model, apiKey })}>
            {assist.saving ? "Checking the key…" : "Agree and turn on"}
          </button>
          {assist.setupError && <p className="setting-detail assist-error" role="alert">{assist.setupError}</p>}
        </>
      ) : (
        <p className="setting-detail">Summaries, reply suggestions and plain-language search, using your own OpenAI or Claude API key.</p>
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
  return (
    <div className="card card-pad">
      <div className="assist-head">
        <span className="setting-label">{PROVIDER_NAMES[view.provider]}</span>
        <span className="setting-detail">Key ending in {view.keyHint}</span>
      </div>
      {assist.keyRejected && <p className="setting-detail">{PROVIDER_NAMES[view.provider]} didn't accept this key. Remove it and add a new one.</p>}
      <p className="field-label">Summary language</p>
      <select className="field select" aria-label="Summary language" value={language} onChange={(e) => onLanguage(e.target.value as SummaryLanguage)}>
        {SUMMARY_LANGUAGES.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
      </select>
      <p className="setting-detail">For summaries and the line about what a message asks. Suggested replies stay in the email's language.</p>
      <p className="setting-detail">{consentText(view.provider)}</p>
      {!assist.needsConsent && (
        <label className="setting assist-explain">
          <span>
            <span className="setting-label">Explain what needs me</span>
            <span className="setting-detail">{explainText(view.provider)} Turning this on is your consent.</span>
          </span>
          <input type="checkbox" role="switch" className="switch" checked={assist.explainOn} onChange={(e) => assist.setExplain(e.target.checked)} />
        </label>
      )}
      {assist.needsConsent && (
        <button type="button" className="primary-btn wide" onClick={assist.agree}>Agree and turn on</button>
      )}
      <button type="button" className="text-btn assist-remove" onClick={assist.remove}>Remove key and turn off</button>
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
  return (
    <section className="settings-group">
      <h3 className="settings-title"><Sparkle aria-hidden="true" />Assist</h3>
      {assist.view ? <SavedCard assist={assist} view={assist.view} language={language} onLanguage={onLanguage} /> : <SetupCard assist={assist} />}
    </section>
  );
}
