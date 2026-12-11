import { Check, WarningCircle } from "@phosphor-icons/react";
import { LogoMark } from "./LogoMark.tsx";
import { Spinner } from "./ui.tsx";
import type { AuthState } from "../shared/types.ts";
import { tRich, useI18n } from "../i18n/react.tsx";
import type { MessageKey } from "../i18n/index.ts";

const CAN_DO: readonly MessageKey[] = ["login.canSee", "login.canMark"];

function Waiting({ onReopen, onCancel }: { onReopen: () => void; onCancel: () => void }) {
  const { t } = useI18n();
  return (
    <div className="card waiting" role="status">
      <p className="waiting-title"><Spinner /> {t("login.waiting")}</p>
      <p className="waiting-copy">{t("login.waitingCopy")}</p>
      <div className="waiting-actions">
        <button type="button" className="secondary-btn" onClick={onReopen}>{t("login.reopen")}</button>
        <button type="button" className="text-btn" onClick={onCancel}>{t("common.cancel")}</button>
      </div>
    </div>
  );
}

interface LoginProps {
  auth: AuthState;
  connecting: boolean;
  unconfigured: boolean;
  onConnect: () => void;
  onCancel: () => void;
}

export function Login({ auth, connecting, unconfigured, onConnect, onCancel }: LoginProps) {
  const i18n = useI18n();
  const { t } = i18n;
  const { error } = auth;
  const footer = t(unconfigured ? "login.status.setup" : connecting ? "login.status.waiting" : error ? "login.status.failed" : "login.status.idle");
  return (
    <div className="login">
      <header className="head">
        <h1 className="head-title login-brand"><LogoMark size={18} /> Letterglance</h1>
      </header>
      <div className="sorting-bar is-empty" aria-hidden="true"><span /></div>

      {error && !connecting && (
        <div className="banner banner-error" role="alert">
          <WarningCircle size={15} />
          <p>{error}</p>
        </div>
      )}
      {unconfigured && (
        <div className="banner banner-warn">
          <WarningCircle size={15} />
          <p>{tRich(i18n, "login.unconfigured", { file: <code>oauth.local.json</code> })}</p>
        </div>
      )}

      <div className="login-body">
        <h2 className="login-title">{t("login.title")}</h2>
        <p className="login-copy">{t("login.copy")}</p>

        {connecting ? (
          <Waiting onReopen={onConnect} onCancel={onCancel} />
        ) : (
          <button type="button" className="primary-btn wide login-connect" disabled={unconfigured} onClick={onConnect}>
            {t("login.chooseAccount")}
          </button>
        )}

        <p className="login-label">{t("login.canLabel")}</p>
        <ul className="can-do">
          {CAN_DO.map((line) => <li key={line}><Check size={13} /> {t(line)}</li>)}
        </ul>
        <p className="login-fine">{t("login.fine")}</p>
      </div>

      <footer className="status">
        <p className="status-text">{footer}</p>
      </footer>
    </div>
  );
}
