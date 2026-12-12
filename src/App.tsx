import { useEffect, useRef, useState } from "react";
import { ArrowClockwise, ArrowLeft, ArrowRight, LockSimple, Star } from "@phosphor-icons/react";
import { useI18nFor } from "./i18n/react.tsx";
import { LogoMark } from "./popup/LogoMark.tsx";
import { Popup } from "./popup/Popup.tsx";
import { SCENARIOS } from "./mock/reducer.ts";
import type { ScenarioId } from "./mock/reducer.ts";
import { useMockMail } from "./mock/useMockMail.ts";
import { badgeCount, badgeText } from "./shared/badge.ts";
import { EMPTY_GLANCE, unseenNeeds } from "./shared/glance.ts";
import type { MailSource } from "./shared/types.ts";

function Toolbar({ badge, freshIds, open, onToggle }: { badge: string; freshIds: string[]; open: boolean; onToggle: () => void }) {
  const button = useRef<HTMLButtonElement>(null);
  const last = useRef(freshIds);
  useEffect(() => {
    const arrived = freshIds.some(id => !last.current.includes(id));
    last.current = freshIds;
    if (arrived && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      button.current?.querySelector("svg")?.animate(
        [0, -7, 5, -2, 0].map(angle => ({ transform: `rotate(${angle}deg)` })),
        { duration: 360, easing: "ease-in-out" },
      );
    }
  }, [freshIds]);
  return (
    <div className="browser-bar">
      <div className="lights" aria-hidden="true"><span /><span /><span /></div>
      <div className="nav" aria-hidden="true"><ArrowLeft size={14} /><ArrowRight size={14} /><ArrowClockwise size={14} /></div>
      <div className="omnibox" aria-hidden="true"><LockSimple size={11} /> example.com/quarterly-plan <Star size={12} className="star" /></div>
      <button ref={button} type="button" className={"ext-icon" + (open ? " is-open" : "")} aria-pressed={open} onClick={onToggle}
        aria-label={`Letterglance${badge ? `, ${badge} unread` : ""}`}>
        <LogoMark size={18} />
        {badge && <span className="badge" key={badge}>{badge}</span>}
      </button>
    </div>
  );
}

// The same badge rule the extension uses, applied to the sample mail.
function prototypeBadge(mail: MailSource): string {
  if (mail.status !== "ready") return "";
  const rows = mail.accounts.map((account) => ({
    account,
    unread: account.unread,
    people: mail.messages.filter((m) => m.accountId === account.id && !m.automated).length,
    needs: unseenNeeds(mail.messages.filter((m) => m.accountId === account.id), mail.glance[account.id] ?? EMPTY_GLANCE, mail.glanced).length,
  }));
  return badgeText(badgeCount(mail.settings, rows));
}

export function App() {
  const [scenario, setScenario] = useState<ScenarioId>("inbox");
  const [open, setOpen] = useState(true);
  const mail = useMockMail(scenario);
  const { t } = useI18nFor(mail.settings.interfaceLanguage);

  function choose(id: ScenarioId) {
    setScenario(id);
    setOpen(true);
  }

  return (
    <div className="stage">
      <header className="proto proto-intro">
        <h1 className="proto-title">Letterglance</h1>
        <p className="proto-copy">{t("demo.about")}</p>
        <a className="proto-install" href="https://chromewebstore.google.com/detail/letterglance/eoobaofkejchldbiglegniejoolabdjp">{t("demo.install")}</a>
        <p className="proto-links">
          <a href="https://github.com/Bruscheto/letterglance">{t("demo.source")}</a>
          <a href="privacy.html">{t("demo.privacy")}</a>
        </p>
        <p className="proto-sample">{t("demo.sample")}</p>
      </header>

      <div className="browser">
        <Toolbar freshIds={mail.freshIds} badge={prototypeBadge(mail)} open={open} onToggle={() => setOpen(!open)} />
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

      <aside className="proto proto-controls" aria-label="Demo controls">
        <h2 className="proto-label">Show a state</h2>
        <div className="proto-states" role="radiogroup" aria-label="Demo state">
          {SCENARIOS.map((s) => (
            <button key={s.id} type="button" role="radio" aria-checked={scenario === s.id} onClick={() => choose(s.id)}>
              <span>{s.label}</span>
              <small>{s.hint}</small>
            </button>
          ))}
        </div>
        <h2 className="proto-label">Simulate</h2>
        <button type="button" className="proto-action" disabled={!mail.canReceive} onClick={mail.actions.receive}>
          {mail.canReceive ? "Receive a new email" : "No more test emails"}
        </button>
        <h2 className="proto-label">Try this</h2>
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
