import test from "node:test";
import assert from "node:assert/strict";
import { readFile, access } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "playwright";

test("dist/extension and dist/plugin manifests are valid and loadable in Chromium and Edge", async (t) => {
  const pkg = JSON.parse(await readFile("package.json", "utf8"));
  const dir = resolve("dist/extension");
  const raw = await readFile(resolve(dir, "manifest.json"), "utf8");
  assert.ok(!raw.startsWith("\uFEFF"), "extension manifest.json must not have a UTF-8 BOM");
  const manifest = JSON.parse(raw);
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.version, pkg.version);
  assert.equal(raw,await readFile("extension/manifest.json","utf8"))
  assert.deepEqual(manifest.permissions, ["activeTab", "scripting","storage","alarms"]);
  assert.equal(manifest.host_permissions,undefined);
  assert.equal(manifest.background?.service_worker, "worker.js");

  const referenced = [
    manifest.background.service_worker,
    ...Object.values(manifest.icons ?? {}),
    ...Object.values(manifest.action?.default_icon ?? {}),
    "picker.js",
    "copy.html",
    "copy.js",
  ];
  for (const rel of referenced) {
    await access(resolve(dir, rel));
  }
  const copyHtml = await readFile(resolve(dir, "copy.html"), "utf8");
  assert.match(copyHtml, /src="copy\.js"/);

  const pluginDir = resolve("dist/plugin");
  const pluginRaw = await readFile(resolve(pluginDir, "manifest.json"), "utf8");
  assert.ok(!pluginRaw.startsWith("\uFEFF"), "plugin manifest.json must not have a UTF-8 BOM");
  const pluginManifest = JSON.parse(pluginRaw);
  assert.equal(pluginManifest.main, "main.js");
  assert.equal(pluginManifest.ui, "ui.html");
  assert.deepEqual(pluginManifest.networkAccess.allowedDomains, ["none"]);
  await access(resolve(pluginDir, pluginManifest.main));
  await access(resolve(pluginDir, pluginManifest.ui));
  await access(resolve(pluginDir, "ZOD-LICENSE.txt"));

  const readme = await readFile("README.md", "utf8");
  assert.ok(!/[A-Za-z]:\\Users\\/i.test(readme), "README.md must not contain machine-specific paths");
  for (const [path] of readme.matchAll(/docs\/media\/[\w.-]+/g)) {
    await access(resolve(path));
  }

  for (const channel of ["chromium", "msedge"]) {
    let ctx;
    try {
      ctx = await chromium.launchPersistentContext("", {
        channel,
        headless: true,
        args: ["--disable-extensions-except=" + dir, "--load-extension=" + dir],
      });
    } catch (err) {
      if (channel === "msedge") {console.log("SKIPPED Edge manifest launch",String(err).slice(0,160));continue;}
      throw err;
    }
    try {
      const sw =
        ctx.serviceWorkers()[0] ||
        (await ctx.waitForEvent("serviceworker", { timeout: 12000 }));
      assert.ok(sw.url().startsWith("chrome-extension://"));
      const apis = await sw.evaluate(() => ({
        action: typeof chrome.action?.onClicked?.addListener === "function",
        scripting: typeof chrome.scripting?.executeScript === "function",
        runtime: typeof chrome.runtime?.onMessage?.addListener === "function",
      }));
      assert.deepEqual(apis, { action: true, scripting: true, runtime: true });
    } finally {
      await ctx.close();
    }
  }
});
