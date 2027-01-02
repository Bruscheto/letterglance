import { checkMail, chimeFor, markReadFromNotification, openFromNotification, updateToolbarTitle, wakeSnoozed } from "./checker.ts";
import { dropStoredMailContent, moveChromeAccount, snoozedIdFromAlarm, touchesShared } from "../shared/store.ts";
import { nudgeToolbarIcon } from "./toolbarMotion.ts";
import type { Settings } from "../shared/types.ts";
import { CHECK_REQUEST, FORGET_JUDGED, JUDGE_PORT, MAIL_ARRIVED, QUICK_COMMAND, TEST_NOTIFICATION } from "./messages.ts";
import { sendTestNotification } from "./health.ts";
import { forgetJudged, serveJudging } from "./judging.ts";
import { OUTBOX_ALARM, runOutbox, tellUnsent } from "./outbox.ts";
import { toggleQuickWindow } from "./quickWindow.ts";
import { checkSpam } from "./spamCheck.ts";
import { OUTBOX_WAKE } from "../shared/outbox.ts";

const CHECK_ALARM = "check";
/** The shortest interval Chrome allows for an alarm. */
const CHECK_EVERY_MINUTES = 0.5;

const warn = (what: string) => (error: unknown) => console.warn(`Letterglance could not ${what}`, error);

/** The spam check uses what the mail check learned about senders, so it runs after it. */
const checkMailAndSpam = (): void => {
  checkMail().then((checked) => checkSpam(checked.map((c) => c.account.id)));
};

/**
 * Once per worker start: old data is cleaned up before any check, and the check alarm exists. Chrome can drop
 * alarms (re-enabling the extension fires neither onInstalled nor onStartup), so every start makes sure.
 * Resolves true when the alarm had to be created.
 */
const scheduled = (async () => {
  await dropStoredMailContent().catch(warn("clean old mail data"));
  await moveChromeAccount().catch(warn("move the Chrome account"));
  // An alarm from a version with another interval is replaced.
  if ((await chrome.alarms.get(CHECK_ALARM))?.periodInMinutes === CHECK_EVERY_MINUTES) return false;
  await chrome.alarms.create(CHECK_ALARM, { periodInMinutes: CHECK_EVERY_MINUTES });
  return true;
})();

// A start that had to schedule the check runs one now; install and browser start check at once, unless that already did.
scheduled.then((created) => {
  if (created) checkMailAndSpam();
}).catch(warn("schedule mail checks"));
const checkOnStart = (): void => {
  scheduled.then((created) => {
    if (!created) checkMailAndSpam();
  }).catch(warn("schedule mail checks"));
};
chrome.runtime.onInstalled.addListener(checkOnStart);
chrome.runtime.onStartup.addListener(checkOnStart);

// Replies whose Undo window ended while the worker was stopped go out as soon as it starts again.
const sendWaitingReplies = (): void => {
  runOutbox().catch(warn("send waiting replies"));
};
sendWaitingReplies();
tellUnsent().catch(warn("tell about unsent replies"));

const updateTitle = (): void => {
  updateToolbarTitle().catch(warn("set the toolbar title"));
};
updateTitle();

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === OUTBOX_ALARM) {
    sendWaitingReplies();
    return;
  }
  if (alarm.name === CHECK_ALARM) {
    checkMailAndSpam();
    return;
  }
  const snoozedId = snoozedIdFromAlarm(alarm.name);
  if (snoozedId) wakeSnoozed(snoozedId);
});

chrome.commands.onCommand.addListener((command) => {
  if (command === QUICK_COMMAND) toggleQuickWindow().catch(warn("open its window"));
});

chrome.notifications.onClicked.addListener(openFromNotification);
chrome.notifications.onButtonClicked.addListener((id) => markReadFromNotification(id));

// Account and settings changes come through storage, so the badge follows them without the popup open.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && touchesShared(changes, ["accounts", "settings", "snoozed"])) checkMailAndSpam();
  if (area === "local" && touchesShared(changes, ["settings"])) updateTitle();
});

// The popup asks for a check right after it changes mail in Gmail.
chrome.runtime.onMessage.addListener((message: unknown) => {
  const { type, ids, sound } = (message ?? {}) as { type?: string; ids?: unknown; sound?: Settings["mailSound"] };
  if (type === "nudge-toolbar") void nudgeToolbarIcon();
  if (type === OUTBOX_WAKE) sendWaitingReplies();
  if (type === CHECK_REQUEST.type) checkMail();
  if (type === FORGET_JUDGED) void forgetJudged();
  if (type === TEST_NOTIFICATION) sendTestNotification().catch(warn("send a test notification"));
  if (type === MAIL_ARRIVED && Array.isArray(ids) && sound) void chimeFor(ids.filter((id): id is string => typeof id === "string"), sound);
});

chrome.runtime.onConnect.addListener((port) => {
  if (port.name === JUDGE_PORT) serveJudging(port);
});
