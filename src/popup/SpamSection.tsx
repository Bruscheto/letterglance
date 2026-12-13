import { useState } from "react";
import { CaretDown } from "@phosphor-icons/react";
import { Swatch } from "./ui.tsx";
import { useI18n } from "../i18n/react.tsx";
import { gmailUrl } from "../shared/model.ts";
import { spamNotes } from "../shared/spam.ts";
import { spamNoteText, spamReasonText } from "../shared/spamText.ts";
import type { AccountView, SpamMatch } from "../shared/types.ts";

interface SpamSectionProps {
  matches: SpamMatch[];
  accountById: Record<string, AccountView | undefined>;
  showAccount: boolean;
  onNotSpam: (match: SpamMatch) => void;
}

/**
 * Mail in spam that may be for the user, folded into one row. It shows who wrote and why it matched, never the
 * message's text or links: those are read in Gmail, next to Google's own warning.
 */
export function SpamSection({ matches, accountById, showAccount, onNotSpam }: SpamSectionProps) {
  const i18n = useI18n();
  const { t } = i18n;
  const [open, setOpen] = useState(false);
  if (!matches.length) return null;
  return (
    <section className="spam" aria-label={t("spam.label")}>
      <button type="button" className={"others-row" + (open ? " is-open" : "")} aria-expanded={open} onClick={() => setOpen(!open)}>
        <span>{t("spam.mayBeForYou", { count: matches.length })}</span>
        <CaretDown size={12} weight="bold" aria-hidden="true" />
      </button>
      {open && (
        <ul className="rows">
          {matches.map((match) => {
            const account = accountById[match.accountId];
            return (
              <li key={match.accountId + match.id} className="spam-match">
                <p className="row-top">
                  {showAccount && account && <Swatch color={account.color} />}
                  <span className="sender">{match.from.name}</span>
                </p>
                {match.from.name !== match.from.email && <p className="spam-address">{match.from.email}</p>}
                <p className="subject">{match.subject}</p>
                <p className="row-reason">{spamReasonText(i18n, match)}</p>
                {spamNotes(match).map((note) => <p key={note} className="row-reason spam-note">{spamNoteText(i18n, note, match)}</p>)}
                <p className="spam-actions">
                  <a className="secondary-btn" href={gmailUrl(account, match, "spam")} target="_blank" rel="noreferrer">{t("spam.openInGmail")}</a>
                  <button type="button" className="text-btn" onClick={() => onNotSpam(match)}>{t("spam.notSpam")}</button>
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
