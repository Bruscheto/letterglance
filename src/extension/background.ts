import { checkMail, markReadFromNotification, openFromNotification, wakeSnoozed } from "./checker.ts";
import { dropStoredMailContent, snoozedIdFromAlarm, touchesShared } from "../shared/store.ts";
import { CHECK_REQUEST } from "./messages.ts";

const CHECK_ALARM = "check";
const CHECK_EVERY_MINUTES = 1;

async function start(): Promise<void> {
  chrome.alarms.create(CHECK_ALARM, { periodInMinutes: CHECK_EVERY_MINUTES });
  await dropStoredMailContent().catch((error: unknown) => console.warn("Letterglance could not clean old mail data", error));
  checkMail();
}

/** Chrome can drop alarms (re-enabling the extension fires neither onInstalled nor onStartup), so every worker start makes sure the check is scheduled. */
async function ensureCheckAlarm(): Promise<void> {
  if (await chrome.alarms.get(CHECK_ALARM)) return;
  await chrome.alarms.create(CHECK_ALARM, { periodInMinutes: CHECK_EVERY_MINUTES });
  checkMail();
}

ensureCheckAlarm().catch((error: unknown) => console.warn("Letterglance could not schedule mail checks", error));
chrome.runtime.onInstalled.addListener(start);
chrome.runtime.onStartup.addListener(start);

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === CHECK_ALARM) {
    checkMail();
    return;
  }
  const snoozedId = snoozedIdFromAlarm(alarm.name);
  if (snoozedId) wakeSnoozed(snoozedId);
});

chrome.notifications.onClicked.addListener(openFromNotification);
chrome.notifications.onButtonClicked.addListener((id) => markReadFromNotification(id));

// Account and settings changes come through storage, so the badge follows them without the popup open.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && touchesShared(changes, ["accounts", "settings", "snoozed"])) checkMail();
});

// The popup asks for a check right after it changes mail in Gmail.
chrome.runtime.onMessage.addListener((message: unknown) => {
  if ((message as { type?: string })?.type === CHECK_REQUEST.type) checkMail();
});
