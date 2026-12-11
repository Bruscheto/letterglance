import { StrictMode, lazy } from "react";
import { createRoot } from "react-dom/client";
import { ErrorBoundary } from "./ErrorBoundary.tsx";
import "./styles.css";

// The extension popup and the web prototype share the popup UI but load only their own data source. The store
// build sets VITE_TARGET=extension, which removes the prototype from the bundle entirely.
const isExtension =
  import.meta.env.MODE !== "demo" &&
  (import.meta.env.VITE_TARGET === "extension" || location.protocol === "chrome-extension:");
// The popup's code and its saved state load in parallel, so the first frame already shows the inbox.
const Root = isExtension
  ? lazy(async () => {
    const [{ GmailInbox }, start] = await Promise.all([
      import("./GmailInbox.tsx"),
      import("./gmail/startup.ts").then((m) => m.readPopupStart()),
    ]);
    return { default: () => <GmailInbox start={start} /> };
  })
  : lazy(() => import("./App.tsx").then((m) => ({ default: m.App })));

document.body.classList.toggle("toolbar", isExtension);

async function resetCache(): Promise<void> {
  if (isExtension) await (await import("./shared/store.ts")).clearMailCache();
}

const container = document.getElementById("root");
if (!container) throw new Error("Letterglance: #root is missing from index.html");

// Keep the boot paint visible until the lazy root is ready. Committing an empty
// Suspense fallback here can delay the first interactive render by about 300ms.
createRoot(container).render(
  <StrictMode>
    <ErrorBoundary onReset={resetCache}>
      <Root />
    </ErrorBoundary>
  </StrictMode>,
);
