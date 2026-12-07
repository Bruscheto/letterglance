import { checkMail, markReadFromNotification, openFromNotification, wakeSnoozed } from "./extension/checker.js";

const CHECK_ALARM = "check";
const CHECK_EVERY_MINUTES = 1;

function start() {
  chrome.alarms.create(CHECK_ALARM, { periodInMinutes: CHECK_EVERY_MINUTES });
  checkMail();
}

chrome.runtime.onInstalled.addListener(start);
chrome.runtime.onStartup.addListener(start);

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === CHECK_ALARM) checkMail();
  else if (alarm.name.startsWith("snooze:")) wakeSnoozed(alarm.name.slice("snooze:".length));
});

chrome.notifications.onClicked.addListener(openFromNotification);
chrome.notifications.onButtonClicked.addListener((id) => markReadFromNotification(id));

// The popup asks for a check after it changes mail, settings or accounts, so the badge follows right away.
chrome.runtime.onMessage.addListener((message) => {
  if (message?.type === "check") checkMail();
});
