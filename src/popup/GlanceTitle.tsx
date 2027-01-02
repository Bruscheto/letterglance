import { useEffect, useState } from "react";
import { foldStep } from "./folds.ts";
import { compactCount } from "../shared/model.ts";
import { Swatch } from "./ui.tsx";
import { Paper } from "./Paper.tsx";
import { useQuickChange } from "./hooks.ts";
import { useI18n } from "../i18n/react.tsx";
import { verdictText } from "../shared/glance.ts";
import type { MailSource } from "../shared/types.ts";
import type { GlanceSplit } from "./useInboxNavigation.ts";

/** An answer counts as given once it has stood this long: as the popup opens, Assist starts a moment after the list shows. */
const ANSWER_MS = 1000;

interface Props {
  theme: string;
  onFold: (total: number, remaining: number) => void;
  total: number;
  glance: GlanceSplit;
  mail: MailSource;
  checking: boolean;
  /** Accounts or lists are being switched quickly, so the title appears without a fade. */
  quick: boolean;
  filter: string;
  onFilter: (id: string) => void;
}

export function GlanceTitle({ theme, onFold, total, glance, mail, checking: unsettled, quick: switching, filter, onFilter }: Props) {
  const i18n = useI18n();
  const { t } = i18n;
  const [replay, setReplay] = useState(0);
  const n = glance.needs.length;
  const step = foldStep(n, total);
  const accounts = mail.accounts.filter((a) => filter === "all" || a.id === filter);
  const elsewhere = filter === "all" || glance.othersCount || n ? [] : mail.accounts.filter((a) => a.id !== filter && a.unread > 0);
  const missing = accounts.some((a) => a.status === "reconnect");
  /** When the newest listed message arrived; both lists start with their newest. */
  const newest = Math.max(0, ...[glance.needs[0], glance.others[0]].map((m) => m?.receivedAt ?? 0));
  /** The newest mail an answer was given for. */
  const [answered, setAnswered] = useState(-Infinity);
  // Reading mail brings older unread into the list to be checked. The answer given stays meanwhile, or the plane and
  // title would come and go with every message read; only newer mail can put "nothing" in doubt.
  const checking = unsettled && !(answered >= newest || (n > 0 && answered > -Infinity));
  // The footer says that Gmail is being checked; a recent answer stays meanwhile.
  const waiting = checking || (mail.refreshing && mail.outdated);
  const reliable = !mail.offline && !missing && !checking && !mail.error && (n > 0 || !waiting);
  const answers = !unsettled && !waiting && newest > answered;
  useEffect(() => {
    if (!answers) return undefined;
    const timer = setTimeout(() => setAnswered(newest), ANSWER_MS);
    return () => clearTimeout(timer);
  }, [answers, newest]);
  const done = !n && reliable;
  const verdict =
    waiting && !n && !mail.offline && !mail.error && !missing
      ? t("glance.checking")
      : mail.offline
        ? t("study.cached", { count: n })
        : missing || mail.error
          ? t("study.partial", { count: n })
          : glance.othersCount === 0 && n === 0
            ? t("empty.caughtUp")
            : verdictText(i18n, n, glance.sure).replace(/[.。]$/, "");
  const quick = useQuickChange(verdict, switching) ? "is-quick" : undefined;
  const parts = accounts.map((account) => ({
    account,
    count: glance.needs.filter((m) => m.accountId === account.id).length,
  }));
  const description = parts
    .filter((p) => p.count)
    .map((p) => t("air.pending", { account: p.account.label, count: p.count }))
    .join(", ");
  return (
    <div data-dense={total >= 5} className={"summary" + (done ? " finished" : "") + (!reliable ? " uncertain" : "")}>
      {reliable && (
        <button
          className="fold-control"
          type="button"
          title={t(done ? "sky.replay" : "air.replay")}
          aria-label={t(done ? "sky.replay" : "air.replay")}
          onClick={done ? () => setReplay((id) => id + 1) : () => onFold(total, n)}
        >
          <Paper step={step} theme={theme} replay={replay} />
        </button>
      )}
      <h2 className="verdict" aria-live="polite">
        {reliable && n > 0 ? (
          <span key={verdict} className={quick} aria-label={verdict}>
            <strong>{n}</strong>
            {t(n === 1 ? "flight.single" : "flight.pending")}
          </span>
        ) : (
          <span key={verdict} className={quick}>{verdict}</span>
        )}
      </h2>
      {done && (
        <p>{accounts.length === 1 ? t("air.scopeOne", { account: accounts[0].label }) : t("air.scopeAll", { count: accounts.length })}</p>
      )}
      {done && elsewhere.length > 0 && (
        <div className="empty-links">
          {elsewhere.map((account) => (
            <button type="button" className="tab" key={account.id} onClick={() => onFilter(account.id)}>
              <Swatch color={account.color} />
              <span>{account.label}</span>
              <span className="tab-count">{compactCount(i18n, account.unread)}</span>
            </button>
          ))}
        </div>
      )}
      {reliable && !done && (
        <div className="remaining" role="img" title={description} aria-label={t("air.progress") + ", " + description}>
          {parts.map(({ account, count }) => (
            <span key={account.id} data-color={account.color} data-filled={count > 0 || undefined} style={{ width: (100 * count) / total + "%" }} />
          ))}
        </div>
      )}
    </div>
  );
}
