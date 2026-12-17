#!/usr/bin/env node
/**
 * Documentation gate: every relative link and image in the repository's
 * Markdown must resolve, and the public version references must agree with
 * package.json. Run with `npm run verify:docs`; it is part of `npm run check`.
 *
 * Historical audit records under docs/audits/ cite evidence files that were
 * never meant to ship (artifacts/ is generated and ignored). Those citations
 * resolve to a warning, not a failure, so the audit trail stays readable.
 */
import { access, readFile } from "node:fs/promises";
import { dirname, join, normalize, relative, resolve } from "node:path";
import { glob } from "node:fs/promises";

const ROOT = process.cwd();
const PUBLIC = [
  "README.md",
  "INSTALL.md",
  "CONTRIBUTING.md",
  "SECURITY.md",
  "CHANGELOG.md",
  "AGENTS.md",
  "ROADMAP.md",
  "KNOWN_LIMITATIONS.md",
];
const LINK = /\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
const LOCAL = /^[^#][^:]*$/;

const exists = async (p) => {
  try {
    await access(p);
    return true;
  } catch {
    return false;
  }
};

async function markdownFiles() {
  const files = new Set(PUBLIC.filter(Boolean));
  for (const dir of ["docs", ".github"]) {
    for await (const entry of glob(`${dir}/**/*.md`)) files.add(entry);
  }
  const present = [];
  for (const file of files) if (await exists(resolve(ROOT, file))) present.push(file);
  return present.sort();
}

const errors = [];
const warnings = [];
const files = await markdownFiles();
let checked = 0;

for (const file of files) {
  const text = await readFile(resolve(ROOT, file), "utf8");
  const dir = dirname(file);
  for (const match of text.matchAll(LINK)) {
    const target = match[1];
    if (!LOCAL.test(target)) continue;
    const [path] = target.split("#");
    if (!path) continue;
    checked++;
    const absolute = normalize(join(ROOT, dir, path));
    if (await exists(absolute)) continue;
    const shown = relative(ROOT, absolute).replace(/\\/g, "/");
    // artifacts/ is generated and ignored everywhere: audit records cite it as
    // local evidence, so a missing file there is a warning, never a failure.
    if (shown.startsWith("artifacts/")) {
      warnings.push(`${file}: local evidence ${shown}`);
      continue;
    }
    errors.push(`${file}: ${target} -> ${shown} does not exist`);
  }
}

// Version references must agree, so the README cannot advertise a build that
// was never packaged.
const pkg = JSON.parse(await readFile(resolve(ROOT, "package.json"), "utf8"));
const manifest = JSON.parse(await readFile(resolve(ROOT, "extension/manifest.json"), "utf8"));
if (pkg.version !== manifest.version)
  errors.push(
    `version mismatch: package.json ${pkg.version} vs extension/manifest.json ${manifest.version}`,
  );
// Every document that declares a current version must declare the packaged one.
// ROADMAP.md carried a stale 0.3.5 line through two releases because nothing
// checked it; historical files (CHANGELOG, docs/progress.md, docs/audits/) are
// allowed to cite old versions and are not scanned here.
for (const file of files) {
  const text = await readFile(resolve(ROOT, file), "utf8");
  for (const match of text.matchAll(
    /current version[^\n\d]{0,16}(\d+\.\d+\.\d+)/gi,
  ))
    if (match[1] !== pkg.version)
      errors.push(
        `${file}: declares current version ${match[1]}, package is ${pkg.version}`,
      );
}
// CHANGELOG, ROADMAP and the historical records legitimately cite past releases
// in prose, so only the two user-facing documents are held to the current
// version everywhere in the text. The "Current version" rule above still covers
// the rest of the docs.
// README.md may mention both the development version and the latest stable release.
// INSTALL.md must only reference the current version.
for (const file of ["README.md", "INSTALL.md"]) {
  const text = await readFile(resolve(ROOT, file), "utf8");
  // Lookarounds, not \b: "127.0.0.1" in prose must not read as a release.
  const mentioned = [
    ...text.matchAll(/(?<![\d.])0\.\d+\.\d+(?![\d.])/g),
  ].map((m) => m[0]);
  if (file === "README.md") {
    // README may mention both development version and latest release
    if (!mentioned.includes(pkg.version))
      errors.push(`README.md does not state the development version ${pkg.version}`);
    // Allow one older version to be mentioned as "latest release" (v0.3.14)
    const otherVersions = new Set(mentioned).difference(new Set([pkg.version]));
    if (otherVersions.size > 1) {
      errors.push(`README.md mentions multiple non-development versions: ${[...otherVersions].join(", ")}`);
    }
  } else {
    // INSTALL.md must only reference the current version
    for (const version of new Set(mentioned))
      if (version !== pkg.version)
        errors.push(`${file}: mentions version ${version}, package is ${pkg.version}`);
  }
}

for (const warning of warnings) console.warn("warn:", warning);
for (const error of errors) console.error("error:", error);
console.log(
  `${files.length} markdown files, ${checked} relative links, ${errors.length} errors, ${warnings.length} warnings`,
);
if (errors.length) process.exitCode = 1;
