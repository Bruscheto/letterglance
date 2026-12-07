import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// VITE_TARGET=extension (npm run package:store) builds only what the extension needs. The default build also
// serves the web prototype and the privacy policy page for Sites.
const extensionOnly = process.env.VITE_TARGET === "extension";
const extensionPages = { main: "index.html", signin: "signin.html", addAccount: "add-account.html", background: "src/extension/background.ts" };

export default defineConfig(({ mode }) => ({
  ...(mode === "demo" && {
    base: "./",
    define: { "import.meta.env.VITE_TARGET": JSON.stringify("demo") },
  }),
  build: {
    outDir: mode === "demo" ? "dist/demo" : "dist/client",
    rollupOptions: {
      // The extension's background service worker is a second entry with a fixed name the manifest can point to.
      input: mode === "demo" ? "index.html" : extensionOnly ? extensionPages : { ...extensionPages, privacy: "privacy.html" },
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
  plugins: [react()],
}));
