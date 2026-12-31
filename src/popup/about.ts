/** What the About your data sheet says, for this user's setup. Kept apart from the component so tests can read it. */
import { MAX_JUDGED, PROVIDER_NAMES } from "../ai/prompts.ts";
import type { AssistProvider } from "../ai/types.ts";
import type { Translate } from "../i18n/index.ts";

export interface AboutSection {
  title: string;
  lines: string[];
}

export interface AboutState {
  /** The provider of the saved key; null when Assist is off. */
  provider: AssistProvider | null;
  judgeOn: boolean;
}

export function aboutSections(t: Translate, { provider, judgeOn }: AboutState): AboutSection[] {
  const name = provider && PROVIDER_NAMES[provider];
  return [
    { title: t("about.readsTitle"), lines: [t("about.reads")] },
    { title: t("about.whereTitle"), lines: [t("about.where")] },
    { title: t("about.keptTitle"), lines: [t("about.kept")] },
    {
      title: t("assist.title"),
      lines: name
        ? [
          t("assist.consent", { provider: name }),
          judgeOn ? t("about.judgeOn", { count: MAX_JUDGED, provider: name }) : t("about.judgeOff"),
          t("about.instructions"),
          t("assist.keyStored", { provider: name }),
        ]
        : [t("about.assistOff")],
    },
  ];
}
