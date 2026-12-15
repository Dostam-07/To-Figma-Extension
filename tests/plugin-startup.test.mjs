import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { assertPluginStartup } from "../scripts/plugin-bundle.mjs";

/**
 * Startup smoke test for the shipped plugin bundle: the same execution check the
 * production gate runs (scripts/verify-plugin-bundle.mjs step 2), asserted here
 * so a regression fails a test as well as the packaging step.
 *
 * It evaluates dist/plugin/main.js in a SES compartment with the plugin API
 * stubbed. That proves the file is not vetoed and that it initialises the UI; it
 * is not Figma Desktop and is never reported as such.
 */
test("the shipped plugin bundle starts under SES and calls showUI", async () => {
  const result = await assertPluginStartup(
    "dist/plugin/main.js",
    "dist/plugin/ui.html",
  );
  assert.equal(result.width, 416);
  assert.ok(result.bytes > 0);
});

test("the UI document is fully built, not a template", async () => {
  const ui = await readFile("dist/plugin/ui.html", "utf8");
  assert.ok(!ui.includes("__VERSION__"), "unsubstituted version placeholder");
  assert.ok(ui.includes("<script>"), "no inline script in the UI document");
  assert.ok(ui.includes("manifest.json") === false, "UI should not embed the manifest");
});
