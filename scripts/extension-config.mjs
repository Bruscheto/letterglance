// Writes Google OAuth settings into a built extension folder. Shared by the unpacked build and the store package.
import { readFile, writeFile } from "node:fs/promises";

const CONFIG_FILE = new URL("../oauth.local.json", import.meta.url);
const CLIENT_ID = /^[a-zA-Z0-9-]+\.apps\.googleusercontent\.com$/;
// The public key from the Chrome Web Store dashboard (Package > View public key), without PEM headers.
const PUBLIC_KEY = /^[A-Za-z0-9+/=]{200,}$/;

/**
 * Reads OAuth settings from the environment or oauth.local.json:
 * - webClientId: "Web application" OAuth client every account signs in with (launchWebAuthFlow)
 * - key: optional extension public key, so the unpacked build keeps the store's extension ID
 */
export async function readOAuthConfig() {
  let file = {};
  try {
    file = JSON.parse(await readFile(CONFIG_FILE, "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") throw new Error(`oauth.local.json is not valid JSON: ${error.message}`);
  }
  const config = {
    webClientId: process.env.GOOGLE_WEB_CLIENT_ID || file.webClientId || null,
    key: (process.env.EXTENSION_KEY || file.key || "").replace(/-----[^-]+-----|\s/g, "") || null,
  };
  if (config.webClientId && !CLIENT_ID.test(config.webClientId)) {
    throw new Error("webClientId should look like 1234-abc.apps.googleusercontent.com");
  }
  if (config.key && !PUBLIC_KEY.test(config.key)) throw new Error("key should be the base64 public key from the Chrome Web Store dashboard");
  return config;
}

/** Optionally adds the key to manifest.json, and writes account-picker.json with the OAuth client for sign-in. */
export async function writeExtensionConfig(folder, config, { includeKey }) {
  const manifestPath = new URL("manifest.json", folder);
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  if (includeKey && config.key) manifest.key = config.key;
  else delete manifest.key;
  await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
  await writeFile(new URL("account-picker.json", folder), JSON.stringify({ clientId: config.webClientId }));
  return manifest;
}
