import { StrictMode, Suspense, lazy } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";

// The extension popup and the web prototype share the popup UI but load only their own data source. The store
// build sets VITE_TARGET=extension, which removes the prototype from the bundle entirely.
const isExtension = import.meta.env.VITE_TARGET === "extension" || location.protocol === "chrome-extension:";
const Root = isExtension
  ? lazy(() => import("./GmailInbox.tsx").then((m) => ({ default: m.GmailInbox })))
  : lazy(() => import("./App.tsx").then((m) => ({ default: m.App })));

document.body.classList.toggle("toolbar", isExtension);

const container = document.getElementById("root");
if (!container) throw new Error("Letterglance: #root is missing from index.html");

createRoot(container).render(
  <StrictMode>
    <Suspense fallback={null}>
      <Root />
    </Suspense>
  </StrictMode>,
);
