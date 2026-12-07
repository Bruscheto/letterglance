import { CaretRight, Check, Plus, UserCircle, WarningCircle } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { LogoMark } from "./LogoMark.tsx";
import { Spinner } from "./ui.tsx";
import type { AuthState, SigninChoice } from "../shared/types.ts";

const CAN_DO = ["See the sender, subject and preview of unread mail", "Mark messages as read and archive them"];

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
  return (
    <div className="card waiting" role="status">
      <p className="waiting-title"><Spinner /> Waiting for Google sign-in</p>
      <p className="waiting-copy">
        Finish signing in in the Google window. This popup shows your inbox when you're done.
      </p>
      <div className="waiting-actions">
        <button type="button" className="secondary-btn" onClick={onReopen}>Reopen sign-in window</button>
        <button type="button" className="text-btn" onClick={onCancel}>Cancel</button>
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
  const { choice, error } = auth;
  const footer = unconfigured ? "Setup needed" : connecting ? "Waiting for Google…" : error ? "Sign-in didn't finish" : "Not connected";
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
          <p>Add an OAuth client ID to <code>oauth.local.json</code> and rebuild to enable sign-in.</p>
        </div>
      )}

      <div className="login-body">
        <h2 className="login-title">Connect Gmail</h2>
        <p className="login-copy">See unread mail from your Google accounts here, and clear it without switching tabs.</p>

        {connecting ? (
          <Waiting onReopen={() => onConnect(choice)} onCancel={onCancel} />
        ) : (
          <ul className="card choices">
            <Choice icon={<UserCircle size={20} />} title="Use the account signed in to Chrome"
              detail="The Google account this browser profile uses" disabled={unconfigured} onClick={() => onConnect("profile")} />
            <Choice icon={<Plus size={16} />} title="Use another Google account" detail="Choose any account, like work or school"
              disabled={unconfigured} onClick={() => onConnect("other")} />
          </ul>
        )}

        <p className="login-label">Letterglance will be able to</p>
        <ul className="can-do">
          {CAN_DO.map((line) => <li key={line}><Check size={13} /> {line}</li>)}
        </ul>
        <p className="login-fine">It doesn't send or delete mail. Mail goes straight from Google to this browser, never through a Letterglance server.</p>
      </div>

      <footer className="status">
        <p className="status-text">{footer}</p>
      </footer>
    </div>
  );
}
