chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id || message?.type !== "play-mail-sound") return;
  if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
    chrome.runtime.sendMessage({ type: "nudge-toolbar" }).catch(() => {});
  }
  new Audio(/^sounds\/(yaru|ocean|oxygen)\.ogg$/.test(message.path) ? message.path : "sounds/oxygen.ogg").play().then(() => respond(true), () => respond(false));
  return true;
});
