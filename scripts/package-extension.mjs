import { cp, readFile, readdir, rm, writeFile } from "node:fs/promises";

const dist = new URL("../dist/", import.meta.url);
const client = new URL("client/", dist);

// Mirror the web build at the extension root so Chrome can resolve /assets/.
await rm(new URL("assets/", dist), { recursive: true, force: true });
for (const entry of await readdir(client)) {
  await cp(new URL(entry, client), new URL(entry, dist), { recursive: true });
}

// The client ID is registered for an individual unpacked extension ID.
const config = new URL("../oauth.local.json", import.meta.url);
let clientId = process.env.GOOGLE_OAUTH_CLIENT_ID;
if (!clientId) {
  try {
    clientId = JSON.parse(await readFile(config, "utf8")).clientId;
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}
if (clientId) {
  if (!/^[a-zA-Z0-9-]+\.apps\.googleusercontent\.com$/.test(clientId)) {
    throw new Error("Expected a public Chrome Extension OAuth client ID.");
  }
  const manifestPath = new URL("manifest.json", dist);
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  manifest.oauth2 = {
    client_id: clientId,
    scopes: ["https://www.googleapis.com/auth/gmail.modify"],
  };
  await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
}

const webConfig = await readFile(config, "utf8").catch(error => {
  if (error.code !== "ENOENT") throw error;
  return "{}";
});
const webClientId = process.env.GOOGLE_WEB_CLIENT_ID || JSON.parse(webConfig).webClientId;
await writeFile(new URL("account-picker.json", dist), JSON.stringify({clientId: webClientId || null}));
