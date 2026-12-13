/** The spam check's lines in the interface language, the same in the popup and in notifications. */
import type { I18n } from "../i18n/index.ts";
import { firstName } from "./glance.ts";
import { domainOf } from "./spam.ts";
import type { SpamNote } from "./spam.ts";
import type { SpamMatch } from "./types.ts";

export function spamReasonText({ t }: I18n, { reason, from }: Pick<SpamMatch, "reason" | "from">): string {
  return reason === "contact" ? t("glance.reason.correspondent", { name: firstName(from) }) : t("spam.reason.interview");
}

export function spamNoteText({ t }: I18n, note: SpamNote, { from }: Pick<SpamMatch, "from">): string {
  return note === "failed" ? t("spam.note.failed", { domain: domainOf(from.email) }) : t(`spam.note.${note}`);
}
