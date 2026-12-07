import React from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.jsx";
import { GmailInbox } from "./GmailInbox.jsx";
import "./styles.css";

const toolbar = location.protocol === "chrome-extension:";
document.body.classList.toggle("toolbar", toolbar);

createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    {toolbar ? <GmailInbox /> : <App />}
  </React.StrictMode>,
);
