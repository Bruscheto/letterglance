import { cp } from "node:fs/promises";
import { basename } from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// VITE_TARGET=extension (npm run package:store) builds only what the extension needs. The default build also
// serves the web prototype and the privacy policy page for Sites; the demo build (GitHub Pages) carries both too.
const extensionOnly = process.env.VITE_TARGET === "extension";

// Keep local editor metadata out of the extension, Sites and Pages builds.
const publicAssets = {
  name: "letterglance-public-assets",
  async writeBundle({ dir }) {
    await cp("public", dir, { recursive: true, filter: (path) => !basename(path).startsWith(".") });
  },
};
/** The popup's inbox code is a dynamic import; these chunks are preloaded from index.html so it all loads at once. */
const POPUP_CHUNKS = /src\/(GmailInbox\.tsx|gmail\/startup\.ts)$/;
const POPUP_FONT = /atkinson-hyperlegible-next-latin-wght/;

function preloadPopup() {
  return {
    name: "letterglance-preload-popup",
    transformIndexHtml: {
      order: "post",
      handler(html, { bundle, filename }) {
        if (!bundle || !filename.endsWith("/index.html")) return [];
        const chunks = Object.values(bundle).filter((c) => c.type === "chunk");
        const byFile = new Map(chunks.map((c) => [c.fileName, c]));
        const scripts = new Set();
        const styles = new Set();
        const visit = (chunk) => {
          // Entry chunks and what the page already links load anyway.
          if (!chunk || chunk.isEntry || scripts.has(chunk.fileName)) return;
          if (html.includes(chunk.fileName)) return;
          scripts.add(chunk.fileName);
          chunk.viteMetadata?.importedCss.forEach((css) => styles.add(css));
          chunk.imports.forEach((file) => visit(byFile.get(file)));
        };
        chunks.filter((c) => c.isDynamicEntry && POPUP_CHUNKS.test(c.facadeModuleId ?? "")).forEach(visit);
        const font = Object.values(bundle).find((a) => a.type === "asset" && POPUP_FONT.test(a.fileName));
        return [
          ...[...scripts].map((file) => ({ tag: "link", attrs: { rel: "modulepreload", crossorigin: true, href: "/" + file }, injectTo: "head" })),
          ...[...styles].map((file) => ({ tag: "link", attrs: { rel: "stylesheet", crossorigin: true, href: "/" + file }, injectTo: "head" })),
          ...(font ? [{ tag: "link", attrs: { rel: "preload", as: "font", type: "font/woff2", crossorigin: true, href: "/" + font.fileName }, injectTo: "head" }] : []),
        ];
      },
    },
  };
}

const extensionPages = { main: "index.html", signin: "signin.html", addAccount: "add-account.html", background: "src/extension/background.ts" };

export default defineConfig(({ mode }) => ({
  ...(mode === "demo" && { base: "./" }),
  build: {
    copyPublicDir: false,
    outDir: mode === "demo" ? "dist/demo" : "dist/client",
    rollupOptions: {
      // The extension's background service worker is a second entry with a fixed name the manifest can point to.
      input: mode === "demo" ? { main: "index.html", privacy: "privacy.html" } : extensionOnly ? extensionPages : { ...extensionPages, privacy: "privacy.html" },
      output: {
        entryFileNames: (chunk) => (chunk.name === "background" ? "background.js" : "assets/[name]-[hash].js"),
      },
    },
  },
  optimizeDeps: {
    include: ["react", "react-dom/client"],
  },
  server: {
    host: "0.0.0.0",
    allowedHosts: ["terminal.local"],
    warmup: {
      clientFiles: ["./src/main.tsx"],
    },
  },
  // The demo is the web prototype at a relative base: it has no extension popup to preload.
  plugins: [react(), publicAssets, mode !== "demo" && preloadPopup()],
}));
