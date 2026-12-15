#!/usr/bin/env node
/**
 * Standalone Figma compatibility check for the built plugin bundle.
 * Run after `npm run build`: `npm run verify:plugin`.
 */
import { readFile } from "node:fs/promises";
import { assertFigmaCompatibleBundle } from "./plugin-bundle.mjs";

const manifest = JSON.parse(await readFile("dist/plugin/manifest.json", "utf8"));
const main = `dist/plugin/${manifest.main.replace(/^\.\//, "")}`;
const ui = `dist/plugin/${manifest.ui.replace(/^\.\//, "")}`;

const result = await assertFigmaCompatibleBundle(main);
const uiHtml = await readFile(ui, "utf8");
if (!uiHtml.includes("<script>"))
  throw Error(`${ui} has no inline script; the plugin UI would not run.`);

console.log(
  `plugin bundle compatible: ${main} (${result.bytes} bytes, SES accepted), ${ui} present`,
);
