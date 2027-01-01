/**
 * Assist state for the popup: setup and consent, the actions, an in-memory cache and footer notices.
 * Results and message text live only in this hook's memory and go when the popup closes, except what Assist judged
 * about new mail, which stays in session memory (never on disk) so reopening the popup sends nothing again.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { EMPTY_MEMORY, eligibleForJudging, inBatches, isPaused, newestForPopup, parseMemory, pickToJudge, withAnswer, withFailure } from "./judge.ts";
import type { Candidate, JudgeMemory } from "./judge.ts";
import { CONSENT_VERSION, PROVIDER_HOSTS, PROVIDER_NAMES, instructionsTag, judgeInput, makeAssistant, prepareMessage } from "./prompts.ts";
import { clearAssist, keyHint, readAssist, saveAssist } from "./store.ts";
import { AssistError } from "./types.ts";
import type { AssistConfig, AssistErrorKind, AssistPrefs, AssistProvider, AssistTask, Assistant, Complete } from "./types.ts";
import type { Judgement } from "../shared/glance.ts";
import type { GlanceContext, MailSource, Message, Paragraph } from "../shared/types.ts";
import type { I18n, MessageKey, Translate } from "../i18n/index.ts";

const NOTICE_MS = 4000;
const JUDGED_KEY = "lg:judged";
const KEY_CHECK_TEXT = "unread mail";

export interface AssistNotice {
  key: number;
  text: string;
  busy: boolean;
}

export interface AssistSetup {
  provider: AssistProvider;
  model: string;
  apiKey: string;
}

/** What Settings may show about the saved setup: never the key itself. */
export interface AssistView {
  provider: AssistProvider;
  model: string;
  keyHint: string;
}

export type SummaryEntry = { state: "loading" } | { state: "ready"; text: string };

export interface Assist {
  view: AssistView | null;
  /** Set up, consented to the current text, and allowed to reach the provider. */
  enabled: boolean;
  needsConsent: boolean;
  keyRejected: boolean;
  saving: boolean;
  /** Why the last setup failed, in full, for the Settings card. */
  setupError: string | null;
  notice: AssistNotice | null;
  accessGranted(provider: AssistProvider): Promise<boolean>;
  requestAccess(provider: AssistProvider): Promise<boolean>;
  setup(input: AssistSetup): Promise<boolean>;
  agree(): void;
  remove(): void;
  setModel(model: string): void;
  toQuery(text: string): Promise<string | null>;
  summary(messageId: string): SummaryEntry | undefined;
  summarize(message: Message, paragraphs: Paragraph[]): void;
  suggestReplies(message: Message, paragraphs: Paragraph[]): Promise<string[] | null>;
  /** "Let Assist judge what needs me" is on and allowed. */
  judgeOn: boolean;
  /** On, its session memory is read, and it is not paused after an error: it may send now. */
  judgeReady: boolean;
  /** Messages are on their way, so the verdict may still change. */
  judging: boolean;
  setJudge(on: boolean): void;
  /** Asks about eligible messages among the newest of all unread mail. Call only from the open popup. */
  judge(listed: Message[], unread: Message[], contexts: Record<string, GlanceContext>): void;
  /** What Assist said about a message; nothing while the switch is off. */
  judgement(messageId: string): Judgement | undefined;
}

const FAILED: Record<AssistTask, MessageKey> = {
  query: "assist.failed.query",
  summary: "assist.failed.summary",
  replies: "assist.failed.replies",
  judge: "assist.failed.judge",
};

const MAX_DETAIL_CHARS = 140;

/** The provider's own reason, trimmed for the one-line footer. */
const detail = (message: string): string => {
  const text = message.replace(/\s+/g, " ").trim();
  return text.length > MAX_DETAIL_CHARS ? text.slice(0, MAX_DETAIL_CHARS - 1) + "…" : text;
};

function errorText(t: Translate, error: unknown, task: AssistTask, provider: AssistProvider, model: string): string {
  const name = PROVIDER_NAMES[provider];
  const kind: AssistErrorKind = error instanceof AssistError ? error.kind : "failed";
  if (kind === "auth") return t("assist.keyRejected", { provider: name });
  if (kind === "busy") return t("assist.busy", { provider: name });
  if (kind === "offline") return t("assist.offline");
  if (kind === "model") return t("assist.modelUnavailable", { provider: name, model });
  if (kind === "request" && error instanceof Error) return t("assist.providerSaid", { provider: name, detail: detail(error.message) });
  return t(FAILED[task]);
}

async function loadCompletion(source: MailSource["source"], config: Pick<AssistConfig, "provider" | "model" | "apiKey">): Promise<Complete> {
  // The standalone demo never needs either provider SDK. The shared build supports both sources.
  if (import.meta.env.MODE === "demo" || (import.meta.env.VITE_TARGET !== "extension" && source === "mock")) {
    return (await import("./mock.ts")).mockCompletion;
  }
  if (config.provider === "anthropic") return (await import("./anthropic.ts")).anthropicCompletion(config.apiKey, config.model);
  return (await import("./openai.ts")).openaiCompletion(config.apiKey, config.model);
}

const hostName = (provider: AssistProvider): string => new URL(PROVIDER_HOSTS[provider].replace("/*", "/")).host;

const hostAllowed = (provider: AssistProvider): Promise<boolean> =>
  chrome.permissions.contains({ origins: [PROVIDER_HOSTS[provider]] });

const dropHost = (provider: AssistProvider): Promise<boolean> =>
  chrome.permissions.remove({ origins: [PROVIDER_HOSTS[provider]] });

const mockAccessGranted = async () => true;

export function useAssist(source: MailSource["source"], prefs: AssistPrefs, { t }: I18n): Assist {
  const live = source === "gmail";
  const [config, setConfig] = useState<AssistConfig | null>(null);
  const [allowed, setAllowed] = useState(!live);
  const [keyRejected, setKeyRejected] = useState(false);
  const [saving, setSaving] = useState(false);
  const [setupError, setSetupError] = useState<string | null>(null);
  const [notice, setNotice] = useState<AssistNotice | null>(null);
  const [summaries, setSummaries] = useState<Record<string, SummaryEntry>>({});
  const [memory, setMemory] = useState<JudgeMemory>(EMPTY_MEMORY);
  const [judging, setJudging] = useState(0);
  /** Judgements from earlier openings are read before anything is sent, so they are never sent again. */
  const [memoryLoaded, setMemoryLoaded] = useState(!live);
  /** Requests on their way, so a render while one runs can't send the same messages again. */
  const inFlight = useRef(new Set<string>());
  const newest = useRef<Candidate[]>([]);
  /** Counts how often judgements were cleared, so an answer still on its way then isn't remembered. */
  const cleared = useRef(0);
  const replies = useRef(new Map<string, string[]>());
  const assistant = useRef<{ key: string; value: Assistant } | null>(null);
  const noticeKey = useRef(0);

  useEffect(() => {
    if (!live) return;
    let active = true;
    readAssist()
      .then(async (stored) => {
        const permitted = stored ? await hostAllowed(stored.provider) : false;
        if (!active) return;
        setConfig(stored);
        setAllowed(permitted);
      })
      .catch((error: unknown) => console.warn("Letterglance could not read Assist settings", error));
    return () => {
      active = false;
    };
  }, [live]);

  useEffect(() => {
    if (!live) return;
    chrome.storage.session.get(JUDGED_KEY)
      .then((stored) => {
        const saved = parseMemory(stored[JUDGED_KEY]);
        setMemory((current) => ({
          judged: { ...saved.judged, ...current.judged },
          tried: [...new Set([...saved.tried, ...current.tried])],
          pause: current.pause ?? saved.pause,
        }));
      })
      .catch((error: unknown) => console.warn("Letterglance could not read Assist judgements", error))
      .finally(() => setMemoryLoaded(true));
  }, [live]);

  // Kept in session memory, so reopening the popup neither resends mail nor retries what failed.
  useEffect(() => {
    if (!live || !memoryLoaded) return;
    chrome.storage.session.set({ [JUDGED_KEY]: memory }).catch((error: unknown) => console.warn("Letterglance could not keep Assist judgements", error));
  }, [live, memoryLoaded, memory]);

  const forgetJudged = () => {
    cleared.current += 1;
    setMemory(EMPTY_MEMORY);
    inFlight.current = new Set();
  };

  // Error and info notices fade; progress stays until its request ends.
  useEffect(() => {
    if (!notice || notice.busy) return undefined;
    const timer = setTimeout(() => setNotice((current) => (current?.key === notice.key ? null : current)), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice]);

  const show = useCallback((text: string, busy = false): number => {
    noticeKey.current += 1;
    setNotice({ key: noticeKey.current, text, busy });
    return noticeKey.current;
  }, []);
  const clearBusy = (key: number) => setNotice((current) => (current?.key === key ? null : current));

  const enabled = Boolean(config && allowed && config.consentVersion === CONSENT_VERSION);
  // Results depend on the options they were made with, so a changed option asks again instead of reusing them.
  const setupKey = config ? `${config.provider}:${config.model}` : "";
  const tag = instructionsTag(prefs.instructions);
  const summaryKey = (id: string): string => `${setupKey}:${prefs.language}:${prefs.detail}:${tag}:${id}`;
  const repliesKey = (id: string): string => `${setupKey}:${tag}:${id}`;
  const judgeKey = (id: string): string => `${setupKey}:${prefs.language}:${id}`;

  async function current(): Promise<Assistant> {
    if (!config) throw new AssistError("failed");
    const id = `${config.provider}:${config.model}:${config.apiKey}`;
    if (assistant.current?.key === id) return assistant.current.value;
    const value = makeAssistant(await loadCompletion(source, config));
    assistant.current = { key: id, value };
    return value;
  }

  /**
   * Runs one request with a footer progress line; failures become one quiet footer message. With `quietInvalid`,
   * an unusable answer shows nothing: the list just keeps what it had.
   */
  async function run<T>(task: AssistTask, progress: string, work: (assist: Assistant) => Promise<T>, quietInvalid = false): Promise<T | null> {
    if (!config || !enabled) return null;
    const busyKey = show(progress, true);
    try {
      const result = await work(await current());
      clearBusy(busyKey);
      return result;
    } catch (error) {
      console.warn(`Letterglance Assist ${task} failed`, error);
      if (error instanceof AssistError && error.kind === "auth") setKeyRejected(true);
      const unusable = error instanceof AssistError && (error.kind === "invalid" || error.kind === "refused");
      if (quietInvalid && unusable) clearBusy(busyKey);
      else show(errorText(t, error, task, config.provider, config.model));
      return null;
    }
  }

  async function setup({ provider, model, apiKey }: AssistSetup): Promise<boolean> {
    const key = apiKey.trim();
    if (!key) return false;
    setSetupError(null);
    setSaving(true);
    try {
      if (live && !(await hostAllowed(provider))) {
        setSetupError(t("assist.needsAccessAllow", { host: hostName(provider) }));
        return false;
      }
      const next: AssistConfig = { provider, model, apiKey: key, consentVersion: CONSENT_VERSION, consentedAt: Date.now() };
      // A tiny request that checks the key before anything is saved.
      await makeAssistant(await loadCompletion(source, next)).toQuery(KEY_CHECK_TEXT, new Date());
      if (live) await saveAssist(next);
      setConfig(next);
      setAllowed(true);
      setKeyRejected(false);
      show(t("assist.on", { provider: PROVIDER_NAMES[provider] }));
      return true;
    } catch (error) {
      console.warn("Letterglance Assist setup failed", error);
      const generic = !(error instanceof AssistError) || ["refused", "invalid", "failed"].includes(error.kind);
      const reason = !generic ? errorText(t, error, "query", provider, model)
        : error instanceof Error && error.message
          ? t("assist.keyCheckFailedBecause", { provider: PROVIDER_NAMES[provider], detail: detail(error.message) })
          : t("assist.keyCheckFailed", { provider: PROVIDER_NAMES[provider] });
      setSetupError(reason);
      return false;
    } finally {
      setSaving(false);
    }
  }

  /** Confirms the current consent text again, and restores host access if it was removed in Chrome. */
  function agree() {
    if (!config) return;
    const granted = live ? chrome.permissions.request({ origins: [PROVIDER_HOSTS[config.provider]] }) : Promise.resolve(true);
    granted
      .then(async (ok) => {
        if (!ok) {
          show(t("assist.needsAccess", { host: hostName(config.provider) }));
          return;
        }
        const next = { ...config, consentVersion: CONSENT_VERSION, consentedAt: Date.now() };
        if (live) await saveAssist(next);
        setConfig(next);
        setAllowed(true);
      })
      .catch((error: unknown) => console.warn("Letterglance could not save Assist consent", error));
  }

  function remove() {
    const provider = config?.provider;
    setConfig(null);
    setKeyRejected(false);
    setSummaries({});
    replies.current.clear();
    forgetJudged();
    assistant.current = null;
    show(t("assist.removed"));
    if (!live) return;
    clearAssist().catch((error: unknown) => console.warn("Letterglance could not remove the Assist key", error));
    if (provider) dropHost(provider).catch(() => false);
  }

  function setModel(model: string) {
    if (!config || model === config.model) return;
    const next = { ...config, model };
    setConfig(next);
    if (live) saveAssist(next).catch((error: unknown) => console.warn("Letterglance could not save the Assist model", error));
  }

  const toQuery = (text: string) => run("query", t("assist.progress.query"), (assist) => assist.toQuery(text, new Date()));

  function summarize(message: Message, paragraphs: Paragraph[]) {
    const key = summaryKey(message.id);
    if (summaries[key] || !enabled) return;
    const { input, truncated } = prepareMessage(message, paragraphs);
    setSummaries((all) => ({ ...all, [key]: { state: "loading" } }));
    void run("summary", t("assist.progress.summary"), (assist) => assist.summarize(input, prefs)).then((text) => {
      setSummaries((all) => {
        const { [key]: _pending, ...rest } = all;
        return text ? { ...rest, [key]: { state: "ready", text } } : rest;
      });
      if (text && truncated) show(t("assist.summaryTruncated"));
    });
  }

  async function suggestReplies(message: Message, paragraphs: Paragraph[]): Promise<string[] | null> {
    const key = repliesKey(message.id);
    const cached = replies.current.get(key);
    if (cached) return cached;
    const result = await run("replies", t("assist.progress.replies"), (assist) => assist.suggestReplies(prepareMessage(message, paragraphs).input, prefs.instructions));
    if (result) replies.current.set(key, result);
    return result;
  }

  const judgeOn = enabled && Boolean(config?.judge);
  /** Which setup a "key not accepted" pause belongs to: a new key, model or consent lifts it. */
  const setupId = config ? `${config.provider}:${config.model}:${config.consentedAt}` : "";
  const judgeReady = judgeOn && memoryLoaded && !isPaused(memory, setupId, Date.now());

  function setJudge(on: boolean) {
    if (!config || on === Boolean(config.judge)) return;
    const next = { ...config, judge: on };
    setConfig(next);
    if (!on) forgetJudged();
    if (live) saveAssist(next).catch((error: unknown) => console.warn("Letterglance could not save the Assist setting", error));
  }

  function judge(listed: Message[], unread: Message[], contexts: Record<string, GlanceContext>) {
    if (!judgeReady) return;
    const now = Date.now();
    const sent = inFlight.current;
    // Exclusions in the newest 50 must never pull older messages into the request.
    newest.current = newestForPopup(newest.current, unread);
    const eligible = eligibleForJudging(listed, contexts);
    const wanted = pickToJudge(newest.current, eligible, judgeKey, memory, sent, setupId, now);
    if (!wanted.length) return;
    const { language } = prefs;
    const setup = setupId;
    const batches = inBatches(wanted).map((batch) => ({
      keys: batch.map((m) => judgeKey(m.id)),
      input: batch.map((m) => judgeInput(m, contexts[m.accountId], now)),
    }));
    const sending = batches.flatMap((batch) => batch.keys);
    sending.forEach((key) => sent.add(key));
    const asked = cleared.current;
    const remember = (update: (current: JudgeMemory) => JudgeMemory) => {
      if (cleared.current === asked) setMemory(update);
    };
    setJudging((count) => count + 1);
    /** Each batch is remembered as it answers, whatever happens to the others; then the first failure is reported. */
    const work = async (assist: Assistant) => {
      const results = await Promise.allSettled(batches.map(async ({ keys, input }) => {
        try {
          const judgements = await assist.judge(input, language);
          remember((current) => withAnswer(current, keys, judgements));
        } catch (error) {
          const kind = error instanceof AssistError ? error.kind : "failed";
          remember((current) => withFailure(current, keys, kind, setup, Date.now()));
          throw error;
        }
      }));
      const failure = results.find((result) => result.status === "rejected");
      if (failure) throw failure.reason;
    };
    void run("judge", t("assist.progress.judge"), work, true).then(() => {
      sending.forEach((key) => sent.delete(key));
      setJudging((count) => count - 1);
    });
  }

  return {
    view: config ? { provider: config.provider, model: config.model, keyHint: keyHint(config.apiKey) } : null,
    enabled,
    needsConsent: Boolean(config && !enabled),
    keyRejected,
    saving,
    setupError,
    notice,
    accessGranted: live ? hostAllowed : mockAccessGranted,
    requestAccess: (provider) => live ? chrome.permissions.request({ origins: [PROVIDER_HOSTS[provider]] }) : Promise.resolve(true),
    setup,
    agree,
    remove,
    setModel,
    toQuery,
    summary: (id) => summaries[summaryKey(id)],
    summarize,
    suggestReplies,
    judgeOn,
    judgeReady,
    judging: judging > 0,
    setJudge,
    judge,
    judgement: (id) => (judgeOn ? memory.judged[judgeKey(id)] : undefined),
  };
}
