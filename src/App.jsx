import { useState } from "react";
import { ArrowClockwise, ArrowLeft, ArrowRight, LockSimple, Star } from "@phosphor-icons/react";
import { LogoMark } from "./popup/LogoMark.jsx";
import { Popup } from "./popup/Popup.jsx";
import { SCENARIOS, useMockMail } from "./mock/useMockMail.js";

function Toolbar({ badge, open, onToggle }) {
  return (
    <div className="browser-bar">
      <div className="lights" aria-hidden="true"><span /><span /><span /></div>
      <div className="nav" aria-hidden="true"><ArrowLeft size={14} /><ArrowRight size={14} /><ArrowClockwise size={14} /></div>
      <div className="omnibox" aria-hidden="true"><LockSimple size={11} /> example.com/quarterly-plan <Star size={12} className="star" /></div>
      <button type="button" className={"ext-icon" + (open ? " is-open" : "")} aria-pressed={open} onClick={onToggle}
        aria-label={`Letterglance${badge ? `, ${badge} unread` : ""}`}>
        <LogoMark size={18} />
        {badge > 0 && <span className="badge" key={badge}>{badge > 99 ? "99+" : badge}</span>}
      </button>
    </div>
  );
}

function badgeCount(mail) {
  const { badge } = mail.settings;
  if (badge === "off" || mail.status !== "ready") return 0;
  const counted = new Set(mail.accounts.filter((a) => a.badge !== false).map((a) => a.id));
  const messages = mail.messages.filter((m) => counted.has(m.accountId));
  return badge === "people" ? messages.filter((m) => !m.automated).length : messages.length;
}

export function App() {
  const [scenario, setScenario] = useState("inbox");
  const [open, setOpen] = useState(true);
  const mail = useMockMail(scenario);

  function choose(id) {
    setScenario(id);
    setOpen(true);
  }

  return (
    <div className="stage">
      <div className="browser">
        <Toolbar badge={badgeCount(mail)} open={open} onToggle={() => setOpen(!open)} />
        <div className="page" aria-hidden="true">
          <span className="line w60" /><span className="line w90" /><span className="line w80" />
          <span className="line w40" /><span className="block" /><span className="line w70" /><span className="line w85" />
        </div>
        {open && (
          <div className="popup-anchor">
            <Popup key={scenario} mail={mail} />
          </div>
        )}
      </div>

      <aside className="proto" aria-label="Prototype controls">
        <h2 className="proto-title">Letterglance prototype</h2>
        <p className="proto-copy">A toolbar popup for checking and clearing unread Gmail across accounts. The mail here is sample data and resets when you reload.</p>
        <h3 className="proto-label">Show a state</h3>
        <div className="proto-states" role="radiogroup" aria-label="Prototype state">
          {SCENARIOS.map((s) => (
            <button key={s.id} type="button" role="radio" aria-checked={scenario === s.id} onClick={() => choose(s.id)}>
              <span>{s.label}</span>
              <small>{s.hint}</small>
            </button>
          ))}
        </div>
        <h3 className="proto-label">Simulate</h3>
        <button type="button" className="proto-action" disabled={!mail.canReceive} onClick={mail.actions.receive}>
          {mail.canReceive ? "Receive a new email" : "No more test emails"}
        </button>
        <h3 className="proto-label">Try this</h3>
        <ul className="proto-tips">
          <li>Point at a message and mark it as read. Watch the bar under the tabs shrink.</li>
          <li>Press <kbd>J</kbd> and <kbd>K</kbd> to move, <kbd>Enter</kbd> to open, <kbd>R</kbd> to mark as read and go to the next message.</li>
          <li>Scroll down, then receive an email to see the jump-to-new button.</li>
          <li>Rename or recolor an account in Settings.</li>
        </ul>
      </aside>
    </div>
  );
}
