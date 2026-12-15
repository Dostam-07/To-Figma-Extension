#!/usr/bin/env node
/**
 * Figma plugin production gate. Two independent checks, both required:
 *
 *   1. syntax + module + SES censorship compatibility of the shipped bundle;
 *   2. startup execution of the same bundle in the real SES shim with a stubbed
 *      plugin API, which must reach figma.showUI with the UI document.
 *
 * Run after `npm run build`: `npm run verify:plugin`. It is part of
 * `npm run package`, so no archive can ship without passing both.
 *
 * Check 2 simulates the sandbox. It is not Figma Desktop and must not be
 * reported as one.
 */
import { access, readFile } from "node:fs/promises";
import {
  assertFigmaCompatibleBundle,
  assertPluginStartup,
} from "./plugin-bundle.mjs";

const required = async (path, label) => {
  try {
    await access(path);
  } catch {
    throw Error(`Missing ${label}: ${path}. Run npm run build first.`);
  }
  return path;
};

const manifest = JSON.parse(await readFile("dist/plugin/manifest.json", "utf8"));
const resolveEntry = (value, label) => {
  if (typeof value !== "string" || !value)
    throw Error(`plugin/manifest.json has no ${label} entry`);
  return `dist/plugin/${value.replace(/^\.\//, "")}`;
};

const main = resolveEntry(manifest.main, "main");
const ui = resolveEntry(manifest.ui, "ui");
await required(main, "plugin main bundle");
await required(ui, "plugin UI document");
await required("dist/plugin/ZOD-LICENSE.txt", "third-party licence");
await required("dist/plugin/HASHES-LICENSE.txt", "third-party licence");

const compatibility = await assertFigmaCompatibleBundle(main);
console.log(
  `1/2 syntax and SES censorship: ${main} (${compatibility.bytes} bytes) accepted`,
);

const startup = await assertPluginStartup(main, ui);
console.log(
  `2/2 startup under SES: figma.showUI(${startup.width}) reached, UI message handler wired`,
);

const uiHtml = await readFile(ui, "utf8");
if (!uiHtml.includes("<script>"))
  throw Error(`${ui} has no inline script; the plugin UI would not run.`);
if (uiHtml.includes("__VERSION__"))
  throw Error(`${ui} still contains the __VERSION__ placeholder.`);

console.log("plugin gate passed: manifest entries, licences, syntax, SES and startup");
