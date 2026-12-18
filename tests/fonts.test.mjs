import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { runInNewContext } from "node:vm";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

async function loadFonts() {
  const res = await build({
    entryPoints: ["shared/fonts.ts"],
    bundle: true,
    write: false,
    format: "cjs",
    platform: "node",
  });
  const module = { exports: {} };
  runInNewContext(res.outputFiles[0].text, { module, exports: module.exports, require });
  return module.exports;
}

test("font style candidates follow family conventions and weight buckets", async () => {
  const { fontStyleCandidates, preferredFontStyle } = await loadFonts();
  assert.equal(preferredFontStyle(400, false, "Inter"), "Regular");
  assert.equal(preferredFontStyle(600, false, "Inter"), "Semi Bold");
  assert.equal(preferredFontStyle(600, false, "'Source Sans 3'"), "SemiBold");
  assert.equal(preferredFontStyle(600, true, "Source Sans 3"), "SemiBold Italic");
  assert.equal(preferredFontStyle(400, true, "Inter"), "Italic");
  assert.equal(preferredFontStyle(700, false, "Source Sans 3"), "Bold");
  assert.equal(preferredFontStyle(800, false, "Nunito"), "ExtraBold");
  assert.equal(preferredFontStyle(900, false, "Inter"), "Black");
  assert.equal(preferredFontStyle(150, false, "Inter"), "Extra Light");
  assert.equal(preferredFontStyle(200, false, "Source Sans 3"), "ExtraLight");
  assert.equal(preferredFontStyle(300, false, "Inter"), "Light");
  assert.equal(preferredFontStyle(250, false, "Inter"), "Light", "250 rounds into the Light bucket");

  const sourceSemi = fontStyleCandidates(600, false, "Source Sans 3");
  assert.equal(sourceSemi[0], "SemiBold");
  assert.ok(sourceSemi.includes("Semi Bold"), "compact family still keeps spaced fallback");
  assert.ok(sourceSemi.includes("DemiBold"), "legacy DemiBold fallback is kept");
  const interSemi = fontStyleCandidates(600, true, "Inter");
  assert.equal(interSemi[0], "Semi Bold Italic");
  assert.equal(interSemi[1], "SemiBold Italic");
  assert.equal(new Set(sourceSemi).size, sourceSemi.length, "candidates are deduplicated");

  assert.equal(preferredFontStyle(Number.NaN, false, "Inter"), "Regular");
  assert.equal(preferredFontStyle(640, false, "Fira Sans"), "SemiBold");
});
