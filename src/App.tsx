import { useEffect, useState, useRef } from "react";
import { ArrowCounterClockwise, EnvelopeSimple, Moon, Play, SlidersHorizontal, Sun, X, Check, PaperPlaneTilt } from "@phosphor-icons/react";
import { FoldPlayer } from "./popup/FoldPlayer.tsx";
import { Popup, useResolvedTheme } from "./popup/Popup.tsx";
import { useMockMail } from "./mock/useMockMail.ts";
import { SCENARIOS, type ScenarioId } from "./mock/reducer.ts";
import { I18nProvider, useI18nFor } from "./i18n/react.tsx";
import { SIZES } from "./shared/model.ts";

import { badgeCount, badgeText } from "./shared/badge.ts";
import { EMPTY_GLANCE, unseenNeeds } from "./shared/glance.ts";
import type { MailSource, Settings } from "./shared/types.ts";
import "./study.css";

const counts = [0, 1, 3, 5, 15, 50];
const requestedCount = new URLSearchParams(location.search).get("count");
const initialCount = counts.find((n) => String(n) === requestedCount) ?? 3;

// The same badge rule the extension uses, applied to the sample mail.
function prototypeBadge(mail: MailSource): string {
  if (mail.status !== "ready") return "";
  const rows = mail.accounts.map((account) => ({
    account,
    unread: account.unread,
    people: mail.messages.filter((m) => m.accountId === account.id && !m.automated).length,
    needs: unseenNeeds(
      mail.messages.filter((m) => m.accountId === account.id),
      mail.glance[account.id] ?? EMPTY_GLANCE,
      mail.glanced,
    ).length,
  }));
  return badgeText(badgeCount(mail.settings, rows));
}

interface Round {
  count: number;
  scenario: ScenarioId;
  settings: Partial<Settings>;
  id: number;
}

export function App() {
  const [round, setRound] = useState<Round>({
    count: initialCount,
    scenario: "inbox",
    settings: { interfaceLanguage: "zh-Hans", theme: "light" },
    id: 0,
  });
  return <Session key={round.id} round={round} start={setRound} />;
}

function Session({ round, start }: { round: Round; start: (round: Round) => void }) {
  const { count, scenario } = round;
  const mail = useMockMail(scenario, count, round.settings);
  const { actions, settings } = mail;
  const i18n = useI18nFor(settings.interfaceLanguage);
  const { t, lang } = i18n;
  const [open, setOpen] = useState(true);
  const badge = !open && prototypeBadge(mail);
  const options = useRef<HTMLDialogElement>(null);
  const [previewRound, setPreviewRound] = useState<{ total: number; remaining: number } | null>(null);
  const playFold = (total = count, remaining = total) => {
    setPreviewRound({ total, remaining });
  };
  const [preview, setPreview] = useState(false);
  useEffect(() => {
    if (!preview) return;
    const timeout = setTimeout(() => setPreview(false), 3200);
    return () => clearTimeout(timeout);
  }, [preview]);
  const reset = (n = count, state = scenario) => start({ count: n, scenario: state, settings, id: round.id + 1 });
  const dark = useResolvedTheme(settings.theme) === "dark";
  return (
    <main className="study" data-dark={dark}>
      <header className="mast">
        <button
          type="button"
          className="wordmark"
          title={t(open ? "demo.hide" : "demo.show")}
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          <PaperPlaneTilt size={27} weight="fill" />
          Letterglance
          {badge && <span className="badge">{badge}</span>}
        </button>
        <div className="tools">
          <button type="button" onClick={() => actions.updateSettings({ interfaceLanguage: lang === "zh-Hans" ? "en" : "zh-Hans" })}>
            {t("demo.switchLanguage")}
          </button>
          <button
            type="button"
            aria-label={t(dark ? "settings.themeLight" : "settings.themeDark")}
            onClick={() => actions.updateSettings({ theme: dark ? "light" : "dark" })}
          >
            {dark ? <Sun size={18} /> : <Moon size={18} />}
          </button>
          <button type="button" onClick={() => options.current?.showModal()} aria-label={t("air.more")}>
            <SlidersHorizontal size={18} />
            <span>{t("air.more")}</span>
          </button>
        </div>
      </header>
      <div className="studio">
        {open ? (
          <div
            className="stage-popup"
            data-size={settings.size}
            onClickCapture={(e) => {
              if (e.target instanceof Element && e.target.closest("a")) {
                e.preventDefault();
                setPreview(true);
              }
            }}
          >
            <Popup key={mail.accounts.length ? "connected" : "onboarding"} onFold={playFold} mail={mail} onExternal={() => setPreview(true)} />
            {preview && (
              <div className="sample-notice" role="status">
                {t("study.local")}
                <button type="button" onClick={() => setPreview(false)}>
                  {t("study.dismiss")}
                </button>
              </div>
            )}
          </div>
        ) : (
          <button type="button" className="reopen" onClick={() => setOpen(true)}>
            <PaperPlaneTilt size={25} weight="fill" />
            {t("demo.show")}
          </button>
        )}
        <div className="dock">
          <div className="count-select" role="group" aria-label={t("air.count")} title={t("air.count")}>
            {counts.map((n) => (
              <button type="button" key={n} aria-pressed={n === count && scenario === "inbox"} onClick={() => reset(n, "inbox")}>
                {n}
              </button>
            ))}
          </div>
          <button type="button" className="again" onClick={() => reset()} aria-label={t("study.reset")} title={t("study.reset")}>
            <ArrowCounterClockwise size={17} />
          </button>
          <button
            type="button"
            disabled={!mail.canReceive}
            onClick={actions.receive}
            aria-label={t("air.arrival")}
            title={t("air.arrival")}
          >
            <EnvelopeSimple size={18} />
            <span>{t("air.arrival")}</span>
          </button>
          <button type="button" onClick={() => playFold()} aria-label={t("air.replay")} title={t("air.replay")}>
            <Play size={15} weight="fill" />
            <span>{t("air.replay")}</span>
          </button>
        </div>
      </div>
      <footer className="site-foot">
        <small>{t("study.sample")}</small>
      </footer>
      <dialog
        ref={options}
        className="preferences"
        aria-label={t("air.more")}
        onClick={(e) => {
          if (e.target === options.current) options.current.close();
        }}
      >
        <div className="dialog-body">
          <div className="dialog-heading">
            <h2>{t("air.more")}</h2>
            <button type="button" aria-label={t("demo.close")} onClick={() => options.current?.close()}>
              <X size={18} />
            </button>
          </div>
          <h3>{t("settings.size")}</h3>
          <div className="segments" role="group" aria-label={t("settings.size")}>
            {SIZES.map((s) => (
              <button type="button" key={s.id} onClick={() => actions.updateSettings({ size: s.id })} aria-pressed={s.id === settings.size}>
                {t(`size.${s.id}`)}
              </button>
            ))}
          </div>
          <h3>{t("study.scene")}</h3>
          <div className="scenes">
            {SCENARIOS.map((id) => (
              <button
                key={id}
                type="button"
                aria-pressed={scenario === id}
                onClick={() => {
                  options.current?.close();
                  reset(count, id);
                }}
              >
                {t(`study.${id}`)}
                {scenario === id && <Check weight="bold" size={14} />}
              </button>
            ))}
          </div>
          <div className="demo-links">
            <a
              href="https://chromewebstore.google.com/detail/letterglance/eoobaofkejchldbiglegniejoolabdjp"
              target="_blank"
              rel="noreferrer"
            >
              {t("demo.install")}
            </a>
            <a href="https://github.com/Bruscheto/letterglance" target="_blank" rel="noreferrer">
              {t("demo.source")}
            </a>
            <a href="privacy.html" target="_blank" rel="noreferrer">
              {t("demo.privacy")}
            </a>
          </div>
        </div>
      </dialog>
      {previewRound && (
        <I18nProvider value={i18n}>
          <FoldPlayer {...previewRound} theme={dark ? "dark" : "light"} close={() => setPreviewRound(null)} />
        </I18nProvider>
      )}
    </main>
  );
}
