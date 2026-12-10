import { Sheet } from "./Sheet.tsx";
import { aboutSections } from "./about.ts";
import type { AboutState } from "./about.ts";
import { useI18n } from "../i18n/react.tsx";

/** privacy.html, published with the demo on GitHub Pages. */
const PRIVACY_POLICY_URL: string | null = "https://bruscheto.github.io/letterglance/privacy.html";

interface ConsentSheetProps {
  title: string;
  /** The full disclosure, one paragraph per entry. */
  text: string[];
  /** The key is being checked: the agree button waits. */
  busy?: boolean;
  error?: string | null;
  onAgree: () => void;
  onClose: () => void;
}

/** Consent at the moment it is given: the full text, then the only button that turns the feature on. */
export function ConsentSheet({ title, text, busy = false, error, onAgree, onClose }: ConsentSheetProps) {
  const { t } = useI18n();
  return (
    <Sheet title={title} onClose={onClose} actions={(
      <>
        <button type="button" className="text-btn" onClick={onClose}>{t("common.cancel")}</button>
        <button type="button" className="primary-btn compact" disabled={busy} onClick={onAgree}>
          {t(busy ? "assist.checking" : "assist.agree")}
        </button>
      </>
    )}>
      {text.map((paragraph) => <p key={paragraph} className="sheet-text">{paragraph}</p>)}
      {error && <p className="sheet-text assist-error" role="alert">{error}</p>}
    </Sheet>
  );
}

/** What Letterglance reads, keeps and sends, for this user's setup. */
export function AboutSheet({ onClose, ...state }: AboutState & { onClose: () => void }) {
  const { t } = useI18n();
  return (
    <Sheet title={t("about.title")} onClose={onClose}>
      {aboutSections(t, state).map((section) => (
        <section key={section.title} className="sheet-section">
          <h3>{section.title}</h3>
          {section.lines.map((line) => <p key={line}>{line}</p>)}
        </section>
      ))}
      {PRIVACY_POLICY_URL && (
        <p className="sheet-section"><a href={PRIVACY_POLICY_URL} target="_blank" rel="noreferrer">{t("about.policy")}</a></p>
      )}
    </Sheet>
  );
}
