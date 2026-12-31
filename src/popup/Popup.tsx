import "./popup.css";
import { StatusBar, statusText } from "./InboxChrome.tsx";
import { InboxView } from "./InboxView.tsx";
import { Login } from "./Login.tsx";
import { Shortcuts } from "./Overlays.tsx";
import { Peek } from "./Peek.tsx";
import { Settings } from "./Settings.tsx";
import { useNow, useToastTimeout } from "./hooks.ts";
import { PEEK_MENU, useInboxNavigation } from "./useInboxNavigation.ts";
import { useInboxShortcuts } from "./useInboxShortcuts.ts";
import { useArrivalChime } from "./useArrivalChime.ts";
import { gmailUrl, sizeStyle } from "../shared/model.ts";
import { useAssist } from "../ai/useAssist.ts";
import type { MailSource } from "../shared/types.ts";
import { I18nProvider, useI18nFor } from "../i18n/react.tsx";

const UNDO_MS = 6000;
const NOTICE_MS = 2400;
const SIGNED_OUT = new Set(["onboarding", "connecting", "unconfigured"]);

export function Popup({ mail }: { mail: MailSource }) {
  const { status, accounts, settings, capabilities, actions, toast } = mail;
  const i18n = useI18nFor(settings.interfaceLanguage);
  useArrivalChime(mail);
  const now = useNow();
  const assist = useAssist(mail.source,
    { language: settings.summaryLanguage, detail: settings.summaryDetail, instructions: settings.assistInstructions }, i18n);
  const nav = useInboxNavigation(mail, { now, judgement: assist.judgement });
  useInboxShortcuts(mail, nav);
  useToastTimeout(toast, actions.dismissToast, UNDO_MS, NOTICE_MS);

  if (SIGNED_OUT.has(status)) {
    return (
      <I18nProvider value={i18n}>
        <div className="lg" data-theme={settings.theme} data-view="login" style={sizeStyle(settings.size, true)}>
          <Login auth={mail.auth} connecting={status === "connecting"} unconfigured={status === "unconfigured"}
            onConnect={actions.connect} onCancel={actions.cancelConnect} />
        </div>
      </I18nProvider>
    );
  }

  const { peek } = nav;
  return (
    <I18nProvider value={i18n}>
      <div className="lg" data-theme={settings.theme} data-view={nav.view.name} style={sizeStyle(settings.size)}>
        {nav.view.name === "inbox" && <InboxView key="inbox" mail={mail} nav={nav} now={now} assist={assist} />}

        {peek && (
          <div className="view view-peek" key="peek">
            <Peek message={peek.message} neighbors={peek.neighbors} account={nav.accountById[peek.message.accountId]} position={peek.position}
              isUnread={peek.isUnread} capabilities={capabilities} loadBody={actions.loadBody} assist={assist}
              snoozeOpen={nav.snoozeFor === PEEK_MENU} onSnoozeMenu={(open) => nav.setSnoozeFor(open ? PEEK_MENU : null)}
              onBack={nav.showInbox} onAct={peek.act} onStep={peek.step} onToggleStar={peek.toggleStar}
              replyOpen={nav.replyOpen} onReplyOpen={nav.setReplyOpen} draft={nav.drafts[peek.message.id] ?? ""}
              onDraft={(text) => nav.setDraft(peek.message.id, text)} onSend={(text) => nav.sendReply(peek.message, text)} />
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

        <StatusBar feedbackOnly={nav.view.name === "settings"} toast={toast} notice={assist.notice} onUndo={actions.undo} onShortcuts={() => nav.setKeysOpen(true)}
          gmailHref={gmailUrl(peek ? nav.accountById[peek.message.accountId] : nav.filterAccount, peek?.message)}
          status={statusText(i18n, { loading: status === "loading", refreshing: mail.refreshing, offline: mail.offline, lastChecked: mail.lastChecked, now })} />
        {nav.keysOpen && <Shortcuts capabilities={capabilities} assist={assist.enabled} onClose={() => nav.setKeysOpen(false)} />}
      </div>
    </I18nProvider>
  );
}
