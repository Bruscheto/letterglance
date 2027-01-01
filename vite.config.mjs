import { cp, readFile } from "node:fs/promises";
import { basename } from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// VITE_TARGET=extension (npm run package:store) builds only what the extension needs. The default build also
// serves the web prototype and the privacy policy page for Sites; the demo build (GitHub Pages) carries both too.
const extensionOnly = process.env.VITE_TARGET === "extension";

// Keep local editor metadata out of the extension, Sites and Pages builds.
function publicAssets(demo) {
  return {
    name: "letterglance-public-assets",
    async writeBundle({ dir }) {
      const options = { recursive: true, filter: (path) => !basename(path).startsWith(".") };
      if (!demo) return cp("public", dir, options);
      await Promise.all(["icon.svg", "sounds"].map((name) => cp(`public/${name}`, `${dir}/${name}`, options)));
    },
  };
}
const DEMO_URL = "https://letterglance.diegozhou.com/";
const DEMO_TITLE = "Letterglance: does anything need you?";
const DEMO_DESCRIPTION = "A Chrome toolbar popup that puts unread mail from all your Gmail accounts in one quiet list, with the messages that need you first. Try it with sample mail.";

// index.html is also the extension popup, so only the public demo gets search and link-preview tags.
const demoMeta = {
  name: "letterglance-demo-meta",
  async buildStart() {
    this.emitFile({ type: "asset", fileName: "og.png", source: await readFile("store/screenshots/1-glance.png") });
  },
  transformIndexHtml(html, { filename }) {
    if (!filename.endsWith("/index.html")) return html;
    const og = { type: "website", url: DEMO_URL, title: DEMO_TITLE, description: DEMO_DESCRIPTION, image: DEMO_URL + "og.png", "image:width": "1280", "image:height": "800" };
    return {
      html: html.replace(/<script src="\.?\/boot\.js"><\/script>/, "")
        .replace(/<title>.*<\/title>/, `<title>${DEMO_TITLE}</title>`),
      tags: [
        { tag: "meta", attrs: { name: "description", content: DEMO_DESCRIPTION }, injectTo: "head" },
        { tag: "link", attrs: { rel: "canonical", href: DEMO_URL }, injectTo: "head" },
        ...Object.entries(og).map(([key, content]) => ({ tag: "meta", attrs: { property: "og:" + key, content }, injectTo: "head" })),
        { tag: "meta", attrs: { name: "twitter:card", content: "summary_large_image" }, injectTo: "head" },
        // Google's brand review looks for the app's description and privacy policy on the home page.
        { tag: "noscript", children: `<h1>Letterglance</h1><p>${DEMO_DESCRIPTION}</p><p><a href="privacy.html">Privacy policy</a></p>`, injectTo: "body" },
      ],
    };
  },
};
/** Preload the right lazy root for each build, so it loads alongside the entry script. */
const POPUP_CHUNKS = /src\/(GmailInbox\.tsx|gmail\/startup\.ts)$/;
const DEMO_CHUNKS = /src\/App\.tsx$/;
const POPUP_FONT = /atkinson-hyperlegible-next-latin-wght/;

function preloadPopup(demo) {
  const roots = demo ? DEMO_CHUNKS : POPUP_CHUNKS;
  const base = demo ? "./" : "/";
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
        chunks.filter((c) => c.isDynamicEntry && roots.test(c.facadeModuleId ?? "")).forEach(visit);
        const font = Object.values(bundle).find((a) => a.type === "asset" && POPUP_FONT.test(a.fileName));
        return [
          ...[...scripts].map((file) => ({ tag: "link", attrs: { rel: "modulepreload", crossorigin: true, href: base + file }, injectTo: "head" })),
          ...[...styles].map((file) => ({ tag: "link", attrs: { rel: "stylesheet", crossorigin: true, href: base + file }, injectTo: "head" })),
          ...(font ? [{ tag: "link", attrs: { rel: "preload", as: "font", type: "font/woff2", crossorigin: true, href: base + font.fileName }, injectTo: "head" }] : []),
        ];
      },
    },
  };
}

const extensionPages = { main: "index.html", addAccount: "add-account.html", background: "src/extension/background.ts" };

export default defineConfig(({ mode }) => ({
  ...(mode === "demo" && { base: "./" }),
  build: {
    copyPublicDir: false,
    license: extensionOnly && { fileName: "THIRD-PARTY.md" },
    outDir: mode === "demo" ? "dist/demo" : "dist/client",
    rolldownOptions: {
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
    allowedHosts: ["terminal.local"],
    warmup: {
      clientFiles: ["./src/main.tsx"],
    },
  },
  plugins: [react(), publicAssets(mode === "demo"), mode === "demo" && demoMeta, preloadPopup(mode === "demo")],
}));
