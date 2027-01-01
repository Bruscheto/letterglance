// Builds the Chrome Web Store upload: only the extension's own files, zipped as dist/letterglance-<version>.zip.
import { execFile } from "node:child_process";
import { appendFile, copyFile, readFile, readdir, rm, stat } from "node:fs/promises";
import { promisify } from "node:util";
import { readOAuthConfig, writeExtensionConfig } from "./extension-config.mjs";

const run = promisify(execFile);
const root = new URL("../", import.meta.url);
const out = new URL("dist/store/", root);

const config = await readOAuthConfig();
if (!config.webClientId) {
  throw new Error(
    "The store package needs the Web application OAuth client with the store extension's redirect URI.\n" +
    "Set webClientId in oauth.local.json (or GOOGLE_WEB_CLIENT_ID). See store/listing.md.",
  );
}

// VITE_TARGET=extension drops the web prototype (sample mail) and the privacy page from the bundle.
await rm(out, { recursive: true, force: true });
await run("npx", ["vite", "build", "--outDir", "dist/store", "--emptyOutDir", "--logLevel", "warn"], {
  cwd: root, env: { ...process.env, VITE_TARGET: "extension" },
});
const manifest = await writeExtensionConfig(out, config, { includeKey: false });
await copyFile(new URL("LICENSE", root), new URL("LICENSE", out));
// Vite collects the main licenses of JS modules. The bundled font and the SDK's earlier contributions have their own.
const notices = new URL("THIRD-PARTY.md", out);
for (const [name, path] of [
  ["Atkinson Hyperlegible Next", "@fontsource-variable/atkinson-hyperlegible-next/LICENSE"],
  ["@anthropic-ai/sdk contributions under MIT", "@anthropic-ai/sdk/LICENSE-MIT"],
]) {
  const license = await readFile(new URL("node_modules/" + path, root), "utf8");
  await appendFile(notices, `\n\n## ${name}\n\n${license}\n`);
}

// Nothing but extension files may ship: no dotfolders, no Sites worker, no source maps.
async function listFiles(folder, prefix = "") {
  const entries = await readdir(new URL(folder, root), { withFileTypes: true });
  const nested = await Promise.all(entries.map(async (entry) => {
    const path = prefix + entry.name;
    if (entry.name.startsWith(".")) {
      await rm(new URL(folder + entry.name, root), { recursive: true, force: true });
      return [];
    }
    return entry.isDirectory() ? listFiles(`${folder}${entry.name}/`, `${path}/`) : [path];
  }));
  return nested.flat();
}
const files = await listFiles("dist/store/");
const ALLOWED = /^(LICENSE|THIRD-PARTY\.md|index\.html|add-account\.html|background\.js|mail-audio\.(html|js)|sounds\/(?:(?:yaru|ocean|oxygen)\.ogg|(?:CREDITS|LGPL|GPL)\.txt)|boot\.js|manifest\.json|_locales\/(?:en|zh_CN)\/messages\.json|account-picker\.json|icon\.svg|icons\/icon-\d+\.png|assets\/sky-[\w-]+\.webp|assets\/[\w.-]+\.(js|css|woff2))$/;
const unexpected = files.filter((f) => !ALLOWED.test(f));
if (unexpected.length) throw new Error(`Unexpected files in the store package: ${unexpected.join(", ")}`);
if (files.some((f) => /^assets\/(App|mock)-/.test(f))) throw new Error("The web prototype leaked into the store package.");
if ("key" in manifest) throw new Error("The store package must not contain a manifest key.");

const zip = new URL(`dist/letterglance-${manifest.version}.zip`, root);
await rm(zip, { force: true });
await run("zip", ["-q", "-r", "-X", zip.pathname, "."], { cwd: out });
const { size } = await stat(zip);
const checked = JSON.parse(await readFile(new URL("manifest.json", out), "utf8"));
console.log(`Store package: ${zip.pathname.replace(root.pathname, "")} (${Math.round(size / 1024)} KB, ${files.length} files, version ${checked.version})`);
