import { useRef, useState, useSyncExternalStore } from "react";
import "./popup.css";
import "./flight.css";
import { FoldPlayer } from "./FoldPlayer.tsx";
import { FailureNote, UnsentNote, StatusBar, statusText } from "./InboxChrome.tsx";
import { InboxView } from "./InboxView.tsx";
import { Login } from "./Login.tsx";
import { Shortcuts } from "./Overlays.tsx";
import { Peek } from "./Peek.tsx";
import { Settings } from "./Settings.tsx";
import { useNow, useToastTimeout } from "./hooks.ts";
import { PEEK_MENU, useInboxNavigation } from "./useInboxNavigation.ts";
import { useInboxShortcuts } from "./useInboxShortcuts.ts";
import { closeQuickWindow, useQuickWindow } from "./useQuickWindow.ts";
import { useArrivalChime } from "./useArrivalChime.ts";
import { gmailUrl, sizeStyle } from "../shared/model.ts";
import { useAssist } from "../ai/useAssist.ts";
import type { AssistStart } from "../ai/session.ts";
import type { MailSource, Theme } from "../shared/types.ts";
import { I18nProvider, useI18nFor } from "../i18n/react.tsx";

const darkScheme = matchMedia("(prefers-color-scheme: dark)");
function subscribeScheme(notify: () => void) {
  darkScheme.addEventListener("change", notify);
  return () => darkScheme.removeEventListener("change", notify);
}

export function useResolvedTheme(theme: Theme) {
  const systemDark = useSyncExternalStore(subscribeScheme, () => darkScheme.matches);
  return theme === "system" ? (systemDark ? "dark" : "light") : theme;
}

const UNDO_MS = 6000;
const NOTICE_MS = 2400;
const SIGNED_OUT = new Set(["onboarding", "connecting", "unconfigured"]);

interface PopupProps {
  mail: MailSource;
  /** What Assist had saved when the popup opened; the prototype starts without. */
  assistStart?: AssistStart;
  onFold?: (total: number, remaining: number) => void;
  onExternal?: () => void;
}

export function Popup({ mail, assistStart, onFold, onExternal }: PopupProps) {
  const [preview, setPreview] = useState<{total: number; remaining: number} | null>(null);
  const { status, accounts, settings, capabilities, actions, toast } = mail;
  const theme = useResolvedTheme(settings.theme);
  const i18n = useI18nFor(settings.interfaceLanguage);
  useArrivalChime(mail);
  const now = useNow();
  const assist = useAssist(mail.source,
    { language: settings.summaryLanguage, detail: settings.summaryDetail, instructions: settings.assistInstructions }, i18n, assistStart);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [scrolled, setScrolled] = useState(false);
  const nav = useInboxNavigation(mail, { now, judgement: assist.judgement });
  const writing = Object.values(nav.drafts).some((text) => Boolean(text.trim()));
  useInboxShortcuts(mail, nav, onExternal, writing ? undefined : closeQuickWindow);
  useQuickWindow({ writing, inSettings: nav.view.name === "settings" });
  useToastTimeout(toast, actions.dismissToast, UNDO_MS, NOTICE_MS);

  if (SIGNED_OUT.has(status)) {
    return (
      <I18nProvider value={i18n}>
        <div className="lg" data-theme={theme} data-view="login" style={sizeStyle(settings.size, true)}>
          <Login theme={theme} auth={mail.auth} connecting={status === "connecting"} unconfigured={status === "unconfigured"}
            onConnect={actions.connect} onCancel={actions.cancelConnect} />
        </div>
      </I18nProvider>
    );
  }

  const { peek } = nav;
  const newCount = scrolled && nav.view.name === "inbox" ? nav.visible.filter(m => mail.freshIds.includes(m.id)).length : 0;
  const showLatest = () => scrollRef.current?.scrollTo({ top: 0,
    behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  return (
    <I18nProvider value={i18n}>
      <div className="lg" data-theme={theme} data-view={nav.view.name} style={sizeStyle(settings.size)}>
        <div className="inbox-keep" hidden={nav.view.name !== "inbox"}>
          <InboxView theme={theme} onFold={onFold ?? ((total, remaining) => setPreview({ total, remaining }))} mail={mail} nav={nav} now={now} assist={assist} scrollRef={scrollRef} scrolled={scrolled} setScrolled={setScrolled} />
        </div>

        {peek && (
          <div className="view view-peek" key="peek">
            <Peek message={peek.message} neighbors={peek.neighbors} account={nav.accountById[peek.message.accountId]} position={peek.position}
              isUnread={peek.isUnread} capabilities={capabilities} loadBody={actions.loadBody} loadPicture={actions.loadPicture} alwaysPictures={settings.showPictures} assist={assist}
              snoozeOpen={nav.snoozeFor === PEEK_MENU} onSnoozeMenu={(open) => nav.setSnoozeFor(open ? PEEK_MENU : null)}
              onBack={nav.showInbox} onAct={peek.act} onStep={peek.step} onToggleStar={peek.toggleStar}
              unsubscribed={peek.unsubscribed} onUnsubscribe={peek.unsubscribe}
              replyOpen={nav.replyOpen} onReplyOpen={nav.setReplyOpen} draft={nav.drafts[peek.message.id] ?? ""}
              onDraft={(text) => nav.setDraft(peek.message.id, text)} onSend={(text, target) => nav.sendReply(peek.message, text, target)}
              own={mail.glance[peek.message.accountId]?.self ?? []}
              replyAll={nav.replyAll[peek.message.id] ?? false} onReplyAll={(all) => nav.setReplyAll(peek.message.id, all)} />
          </div>
        )}

        {nav.view.name === "settings" && (
          <div className="view view-settings" key="settings">
            <Settings accounts={accounts} settings={settings} backgroundCheck={mail.backgroundCheck} now={now} onTestNotification={actions.testNotification} glance={mail.glance} assist={assist} onBack={nav.showInbox}
              onForgetSender={(accountId, sender) => actions.markSender(accountId, sender, null)}
              onAddAccount={actions.addAccount} onUpdateAccount={actions.updateAccount} onMoveAccount={actions.moveAccount}
              onRemoveAccount={actions.removeAccount} onReconnect={actions.reconnect} onChange={actions.updateSettings} />
          </div>
        )}

        {mail.unsent?.map((notice) => {
          const account = nav.accountById[notice.accountId];
          return account && <UnsentNote key={notice.accountId} notice={notice} account={account} />;
        })}
        {mail.failure && <FailureNote failure={mail.failure} />}
        <StatusBar newCount={newCount} onLatest={showLatest} feedbackOnly={nav.view.name === "settings"} toast={toast} notice={assist.notice} onUndo={actions.undo} onShortcuts={() => nav.setKeysOpen(true)}
          gmailHref={gmailUrl(peek ? nav.accountById[peek.message.accountId] : nav.filterAccount, peek?.message)}
          status={statusText(i18n, { loading: status === "loading", refreshing: mail.refreshing, offline: mail.offline, lastChecked: mail.lastChecked, now })} />
        {preview && <FoldPlayer {...preview} theme={theme} close={()=>setPreview(null)} />}
        {nav.keysOpen && <Shortcuts capabilities={capabilities} assist={assist.enabled} onClose={() => nav.setKeysOpen(false)} />}
      </div>
    </I18nProvider>
  );
}
