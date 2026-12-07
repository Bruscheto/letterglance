// Turns dist/ into an unpacked extension you can load from chrome://extensions.
import { cp, readdir, rm } from "node:fs/promises";
import { readOAuthConfig, writeExtensionConfig } from "./extension-config.mjs";

const dist = new URL("../dist/", import.meta.url);
const client = new URL("client/", dist);

// Mirror the web build at the extension root so Chrome can resolve /assets/. Clear the previous mirror first so
// files a build no longer produces don't linger in the unpacked extension.
for (const entry of await readdir(dist)) {
  if (entry !== "client") await rm(new URL(entry, dist), { recursive: true, force: true });
}
for (const entry of await readdir(client)) {
  await cp(new URL(entry, client), new URL(entry, dist), { recursive: true });
}

// With the store's public key the unpacked build gets the store's extension ID, so one set of OAuth clients
// (registered for that ID) works for both.
await writeExtensionConfig(dist, await readOAuthConfig(), { includeKey: true });
