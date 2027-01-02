import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";

/**
 * Loads an isolated copy of the production extension in Chromium. No host resolves except those in `hosts`
 * ("example.com 127.0.0.1:443"), so a test can't reach live services; a proxy would skip that rule, so none is used. `hostPermissions`
 * are granted from the start: Chrome's own prompt can't be answered here.
 */
export async function launchExtension(t, { hosts = [], args = [], hostPermissions = [], ...options } = {}) {
  const folder = await mkdtemp(join(tmpdir(), "letterglance-"));
  t.after(() => rm(folder, { recursive: true, force: true }));
  await cp(new URL("../dist/client/", import.meta.url), folder, { recursive: true });
  await writeFile(join(folder, "account-picker.json"), JSON.stringify({ clientId: "1234-test.apps.googleusercontent.com" }));
  if (hostPermissions.length) {
    const path = join(folder, "manifest.json");
    const manifest = JSON.parse(await readFile(path, "utf8"));
    await writeFile(path, JSON.stringify({ ...manifest, host_permissions: [...manifest.host_permissions, ...hostPermissions] }));
  }
  const rules = [...hosts.map((host) => "MAP " + host), "MAP * ~NOTFOUND"].join(", ");
  const context = await chromium.launchPersistentContext("", {
    channel: "chromium", headless: true, ...options,
    args: ["--disable-extensions-except=" + folder, "--load-extension=" + folder, "--host-resolver-rules=" + rules, "--no-proxy-server", ...args],
  });
  t.after(() => context.close());
  context.setDefaultTimeout(8000);
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
  return { context, worker };
}
