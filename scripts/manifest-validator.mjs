#!/usr/bin/env node
/**
 * Manifest validators for Chrome Extension Manifest V3 and Figma Plugin Manifest.
 * Used by build pipeline and release verification to reject unsupported properties.
 *
 * Specs:
 * - Chrome: https://developer.chrome.com/docs/extensions/mv3/manifest/
 * - Figma: https://developers.figma.com/docs/plugins/manifest/
 */

import { readFile, access } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const ROOT = process.cwd();

async function readJson(path) {
  return JSON.parse(await readFile(resolve(ROOT, path), "utf8"));
}

async function exists(path) {
  try {
    await access(resolve(ROOT, path));
    return true;
  } catch {
    return false;
  }
}

/**
 * Validate Chrome Extension Manifest V3
 * Required: manifest_version: 3, name, version, permissions (array)
 * Forbidden: host_permissions, optional_host_permissions, optional_permissions (for shipping build)
 */
function validateChromeManifest(manifest, context) {
  const errors = [];
  const warnings = [];

  // Required properties
  if (manifest.manifest_version !== 3) {
    errors.push(`${context}: manifest_version must be 3, got ${JSON.stringify(manifest.manifest_version)}`);
  }
  if (!manifest.name || typeof manifest.name !== "string") {
    errors.push(`${context}: missing or invalid name`);
  }
  if (!manifest.version || typeof manifest.version !== "string") {
    errors.push(`${context}: missing or invalid version`);
  }
  if (!Array.isArray(manifest.permissions)) {
    errors.push(`${context}: permissions must be an array`);
  } else if (manifest.permissions.length === 0) {
    warnings.push(`${context}: permissions array is empty`);
  }

  // Forbidden properties for shipping build
  if (manifest.host_permissions) {
    errors.push(`${context}: must not declare host_permissions`);
  }
  if (manifest.optional_host_permissions) {
    errors.push(`${context}: must not declare optional_host_permissions`);
  }
  if (manifest.optional_permissions) {
    errors.push(`${context}: must not declare optional_permissions`);
  }

  // Validate background service worker
  if (!manifest.background?.service_worker) {
    errors.push(`${context}: missing background.service_worker`);
  }

  // Validate action
  if (!manifest.action) {
    errors.push(`${context}: missing action`);
  } else if (!manifest.action.default_title) {
    warnings.push(`${context}: action.default_title not set`);
  }

  // Validate icons
  if (!manifest.icons || typeof manifest.icons !== "object") {
    errors.push(`${context}: missing icons object`);
  } else {
    for (const [size, path] of Object.entries(manifest.icons)) {
      if (!path || typeof path !== "string") {
        errors.push(`${context}: icons.${size} must be a string path`);
      }
    }
  }

  return { errors, warnings };
}

/**
 * Validate Figma Plugin Manifest
 * Required: name, id, api: "1.0.0", main, ui, documentAccess: "dynamic-page"
 * Forbidden: version (not in Figma spec), editorType must include "figma"
 * See: https://developers.figma.com/docs/plugins/manifest/
 */
function validateFigmaManifest(manifest, context) {
  const errors = [];
  const warnings = [];

  // Required properties per Figma spec
  if (!manifest.name || typeof manifest.name !== "string") {
    errors.push(`${context}: missing or invalid name`);
  }
  if (!manifest.id || typeof manifest.id !== "string") {
    errors.push(`${context}: missing or invalid id`);
  }
  if (manifest.api !== "1.0.0") {
    errors.push(`${context}: api must be "1.0.0", got ${JSON.stringify(manifest.api)}`);
  }
  if (!manifest.main || typeof manifest.main !== "string") {
    errors.push(`${context}: missing or invalid main entry point`);
  }
  if (!manifest.ui || typeof manifest.ui !== "string") {
    errors.push(`${context}: missing or invalid ui entry point`);
  }
  if (manifest.documentAccess !== "dynamic-page") {
    errors.push(`${context}: documentAccess must be "dynamic-page", got ${JSON.stringify(manifest.documentAccess)}`);
  }
  if (!Array.isArray(manifest.editorType) || !manifest.editorType.includes("figma")) {
    errors.push(`${context}: editorType must include "figma"`);
  }

  // FORBIDDEN: version property is not in Figma manifest spec
  if ("version" in manifest) {
    errors.push(`${context}: must not contain 'version' property (not in Figma manifest spec)`);
  }

  // networkAccess validation
  if (!manifest.networkAccess || typeof manifest.networkAccess !== "object") {
    errors.push(`${context}: missing networkAccess object`);
  } else {
    if (!Array.isArray(manifest.networkAccess.allowedDomains)) {
      errors.push(`${context}: networkAccess.allowedDomains must be an array`);
    }
    if (manifest.networkAccess.devAllowedDomains) {
      if (!Array.isArray(manifest.networkAccess.devAllowedDomains)) {
        errors.push(`${context}: networkAccess.devAllowedDomains must be an array`);
      } else {
        for (const domain of manifest.networkAccess.devAllowedDomains) {
          const url = new URL(domain);
          if (url.hostname !== "localhost" || url.protocol !== "http:" || !["4179", "4180"].includes(url.port)) {
            warnings.push(`${context}: unexpected devAllowedDomain ${domain} (expected localhost:4179 or localhost:4180)`);
          }
        }
      }
    }
  }

  return { errors, warnings };
}

/**
 * Validate that all referenced files in a manifest exist
 */
async function validateManifestFiles(manifest, baseDir, context, isChrome = false) {
  const errors = [];
  const refs = [];

  if (isChrome) {
    if (manifest.background?.service_worker) refs.push([manifest.background.service_worker, "background.service_worker"]);
    for (const [size, path] of Object.entries(manifest.icons ?? {})) refs.push([path, `icons.${size}`]);
    for (const [size, path] of Object.entries(manifest.action?.default_icon ?? {})) refs.push([path, `action.default_icon.${size}`]);
    refs.push(["picker.js", "action execution target"]);
    refs.push(["copy.html", "HTTP clipboard fallback"]);
    refs.push(["copy.js", "copy.html script"]);
  } else {
    if (manifest.main) refs.push([manifest.main, "plugin manifest main"]);
    if (manifest.ui) refs.push([manifest.ui, "plugin manifest ui"]);
    refs.push(["ZOD-LICENSE.txt", "third-party license"]);
  }

  for (const [rel, ctx] of refs) {
    if (typeof rel !== "string" || !rel) {
      errors.push(`${context}: invalid path for ${ctx}`);
      continue;
    }
    const full = resolve(ROOT, baseDir, rel);
    if (!(await exists(full))) {
      errors.push(`${context}: missing referenced file ${rel} (required by ${ctx})`);
    }
  }

  return errors;
}

export async function validateAllManifests() {
  const allErrors = [];
  const allWarnings = [];

  // Validate source extension manifest (schema only - files don't exist yet)
  const extManifest = await readJson("extension/manifest.json");
  const { errors: extErrors, warnings: extWarnings } = validateChromeManifest(extManifest, "extension/manifest.json (source)");
  allErrors.push(...extErrors);
  allWarnings.push(...extWarnings);

  // Validate built extension manifest (schema + files)
  if (await exists("dist/extension/manifest.json")) {
    const builtExtManifest = await readJson("dist/extension/manifest.json");
    const { errors: builtExtErrors, warnings: builtExtWarnings } = validateChromeManifest(builtExtManifest, "dist/extension/manifest.json (built)");
    allErrors.push(...builtExtErrors);
    allWarnings.push(...builtExtWarnings);
    allErrors.push(...(await validateManifestFiles(builtExtManifest, "dist/extension", "dist/extension/manifest.json (built)", true)));
  }

  // Validate source plugin manifest (schema only - files don't exist yet)
  const pluginManifest = await readJson("plugin/manifest.json");
  const { errors: pluginErrors, warnings: pluginWarnings } = validateFigmaManifest(pluginManifest, "plugin/manifest.json (source)");
  allErrors.push(...pluginErrors);
  allWarnings.push(...pluginWarnings);

  // Validate built plugin manifest (schema + files)
  if (await exists("dist/plugin/manifest.json")) {
    const builtPluginManifest = await readJson("dist/plugin/manifest.json");
    const { errors: builtPluginErrors, warnings: builtPluginWarnings } = validateFigmaManifest(builtPluginManifest, "dist/plugin/manifest.json (built)");
    allErrors.push(...builtPluginErrors);
    allWarnings.push(...builtPluginWarnings);
    allErrors.push(...(await validateManifestFiles(builtPluginManifest, "dist/plugin", "dist/plugin/manifest.json (built)", false)));
  }

  // Validate manifests inside release ZIP archives
  if (await exists("dist/SHA256SUMS.txt")) {
    const { readFile } = await import("node:fs/promises");
    const { inflateRawSync } = await import("node:zlib");
    const sums = (await readFile("dist/SHA256SUMS.txt", "utf8")).trim().split(/\r?\n/);
    for (const line of sums) {
      const [, name] = line.split(/\s+/);
      const archive = await readFile("dist/" + name);
      let offset = 0;
      while (archive.readUInt32LE(offset) === 0x04034b50) {
        const size = archive.readUInt32LE(offset + 18);
        const nameSize = archive.readUInt16LE(offset + 26);
        const extra = archive.readUInt16LE(offset + 28);
        const member = archive.toString("utf8", offset + 30, offset + 30 + nameSize);
        const start = offset + 30 + nameSize + extra;
        if (member.endsWith("manifest.json")) {
          const actual = inflateRawSync(archive.subarray(start, start + size));
          try {
            const parsed = JSON.parse(actual.toString("utf8"));
            if (member.startsWith("extension/")) {
              const { errors, warnings } = validateChromeManifest(parsed, `${name} -> ${member}`);
              allErrors.push(...errors);
              allWarnings.push(...warnings);
            } else if (member.startsWith("plugin/")) {
              const { errors, warnings } = validateFigmaManifest(parsed, `${name} -> ${member}`);
              allErrors.push(...errors);
              allWarnings.push(...warnings);
            }
          } catch (e) {
            allErrors.push(`${name} -> ${member}: invalid JSON: ${e.message}`);
          }
        }
        offset = start + size;
      }
    }
  }

  for (const w of allWarnings) console.warn("warn:", w);
  for (const e of allErrors) console.error("error:", e);

  if (allErrors.length) {
    console.error(`\nManifest validation FAILED: ${allErrors.length} error(s), ${allWarnings.length} warning(s)`);
    process.exitCode = 1;
  } else {
    console.log(`\nManifest validation PASSED: ${allWarnings.length} warning(s)`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  validateAllManifests().catch((err) => {
    console.error("Manifest validation script error:", err);
    process.exitCode = 1;
  });
}