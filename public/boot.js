// Runs before any app code, so the extension popup is never a blank white box while its code loads:
// 1. the frame: the size and color the popup last had (localStorage, applied synchronously);
// 2. the paint: the inbox as it last looked (session memory, like the rest of the cached mail).
// src/gmail/firstPaint.ts saves both and removes them once the real popup has rendered.
(function () {
  if (location.protocol !== "chrome-extension:") return;
  var root = document.documentElement;
  try {
    var frame = JSON.parse(localStorage.getItem("lg:frame") || "null");
    if (frame) {
      root.style.minWidth = frame.width + "px";
      root.style.minHeight = frame.height + "px";
      root.style.background = frame.background;
    }
  } catch (error) {
    localStorage.removeItem("lg:frame");
  }

  chrome.storage.session.get("lg:paint").then(function (stored) {
    var html = stored["lg:paint"];
    if (typeof html !== "string") return;
    var show = function () {
      var paint = document.getElementById("paint");
      var app = document.getElementById("root");
      // The real popup got there first.
      if (!paint || (app && app.childElementCount)) return;
      paint.innerHTML = html;
      document.body.classList.add("toolbar");
      root.classList.add("lg-painted");
    };
    if (document.getElementById("paint")) show();
    else document.addEventListener("DOMContentLoaded", show);
  });
})();
