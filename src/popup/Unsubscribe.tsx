import { useState } from "react";
import { Sheet } from "./Sheet.tsx";
import type { AccountView, Message, OneClick } from "../shared/types.ts";
import { describeError } from "../shared/errors.ts";
import { useI18n } from "../i18n/react.tsx";

interface UnsubscribeProps {
  message: Message;
  account: AccountView | undefined;
  sent: boolean;
  onConfirm: () => Promise<void>;
}

/** Beside the sender of marketing mail: asks once, then unsubscribes. Opens the sender's page when that is all it offers. */
export function Unsubscribe({ message, account, sent, onConfirm }: UnsubscribeProps) {
  const i18n = useI18n();
  const { t } = i18n;
  const [asking, setAsking] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { oneClick, unsubscribe } = message;

  async function confirm() {
    setSending(true);
    setError(null);
    try {
      await onConfirm();
      setAsking(false);
    } catch (reason) {
      setError(describeError(reason, i18n));
    } finally {
      setSending(false);
    }
  }

  if (sent) return <span className="peek-unsub">{t("peek.unsubscribeSent")}</span>;
  if (!oneClick) {
    return (
      <a className="peek-unsub" href={unsubscribe} title={unsubscribe?.replace(/^mailto:/, "")} target="_blank" rel="noopener noreferrer">
        {t("peek.unsubscribe")}
      </a>
    );
  }
  return (
    <>
      <button type="button" className="peek-unsub" onClick={() => { setError(null); setAsking(true); }}>{t("peek.unsubscribe")}</button>
      {asking && (
        <Sheet title={t("peek.unsubscribeTitle", { name: message.from.name })} onClose={() => setAsking(false)} actions={(
          <>
            <button type="button" className="text-btn" onClick={() => setAsking(false)}>{t("common.cancel")}</button>
            <button type="button" className="primary-btn compact" disabled={sending} onClick={() => void confirm()}>
              {t(sending ? "peek.unsubscribing" : "peek.unsubscribe")}
            </button>
          </>
        )}>
          <Disclosure way={oneClick} account={account?.email ?? message.accountId} />
          <p className="sheet-text">{t("peek.unsubscribeFinal")}</p>
          {error && <p className="sheet-text assist-error" role="alert">{error}</p>}
        </Sheet>
      )}
    </>
  );
}

/** What goes out and to whom, in full: the sender wrote the email's words, so the user sees them first. */
function Disclosure({ way, account }: { way: OneClick; account: string }) {
  const { t } = useI18n();
  if (way.kind === "post") return <p className="sheet-text">{t("peek.unsubscribePost", { host: new URL(way.url).hostname })}</p>;
  return (
    <>
      <p className="sheet-text">{t("peek.unsubscribeMail", { account, address: way.to })}</p>
      <blockquote className="sheet-text unsub-mail">{[way.subject, way.body].filter(Boolean).join("\n\n")}</blockquote>
    </>
  );
}
