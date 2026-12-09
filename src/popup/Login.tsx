import { CaretRight, Check, Plus, UserCircle, WarningCircle } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { LogoMark } from "./LogoMark.tsx";
import { Spinner } from "./ui.tsx";
import type { AuthState, SigninChoice } from "../shared/types.ts";
import { tRich, useI18n } from "../i18n/react.tsx";
import type { MessageKey } from "../i18n/index.ts";

const CAN_DO: readonly MessageKey[] = ["login.canSee", "login.canMark"];

interface ChoiceProps {
  icon: ReactNode;
  title: string;
  detail?: string;
  disabled: boolean;
  onClick: () => void;
}

function Choice({ icon, title, detail, disabled, onClick }: ChoiceProps) {
  return (
    <li>
      <button type="button" className="choice" disabled={disabled} onClick={onClick}>
        <span className="choice-icon">{icon}</span>
        <span className="choice-text">
          <span className="choice-title">{title}</span>
          {detail && <span className="choice-detail">{detail}</span>}
        </span>
        <CaretRight size={13} className="choice-caret" />
      </button>
    </li>
  );
}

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
  onConnect: (choice: SigninChoice) => void;
  onCancel: () => void;
}

export function Login({ auth, connecting, unconfigured, onConnect, onCancel }: LoginProps) {
  const i18n = useI18n();
  const { t } = i18n;
  const { choice, error } = auth;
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
          <Waiting onReopen={() => onConnect(choice)} onCancel={onCancel} />
        ) : (
          <ul className="card choices">
            <Choice icon={<UserCircle size={20} />} title={t("login.profile")}
              detail={t("login.profileDetail")} disabled={unconfigured} onClick={() => onConnect("profile")} />
            <Choice icon={<Plus size={16} />} title={t("login.other")} detail={t("login.otherDetail")}
              disabled={unconfigured} onClick={() => onConnect("other")} />
          </ul>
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
