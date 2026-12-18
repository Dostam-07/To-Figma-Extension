import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { inflateRawSync } from "node:zlib";

const { version } = JSON.parse(await readFile("package.json", "utf8"));

// Line endings are part of the contract: the checks below compare packaged bytes
// with built bytes, so a checkout must not silently differ from another platform.
// .gitattributes forces LF for text; a CRLF file here means it was bypassed.
{
  const { execFileSync } = await import("node:child_process");
  let tracked = [];
  try {
    tracked = execFileSync("git", ["ls-files"], { encoding: "utf8" })
      .split("\n")
      .filter(Boolean);
  } catch {
    tracked = [];
  }
  const textual = /\.(ts|tsx|js|mjs|cjs|json|html|css|md|yml|yaml|sh|txt)$|^LICENSE$/;
  const crlfAllowed = /\.(cmd|bat)$/;
  const offenders = [];
  for (const file of tracked) {
    if (!textual.test(file) || crlfAllowed.test(file)) continue;
    const bytes = await readFile(file);
    if (bytes.includes(0)) continue; // binary with a text extension
    if (bytes.includes("\r\n")) offenders.push(file);
  }
  assert.deepEqual(
    offenders,
    [],
    "tracked text files must use LF endings (.gitattributes eol=lf)",
  );
}
const info = JSON.parse(await readFile("dist/build-info.json", "utf8"));
assert.equal(info.version, version);
try {
  const { execFileSync } = await import("node:child_process");
  const head = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  if (info.revision && info.revision !== "unknown") {
    assert.equal(info.revision, head, "dist/build-info.json revision must match HEAD");
  }
} catch {
  /* source archive without .git */
}
const manifest = await readFile("dist/extension/manifest.json", "utf8");
assert.equal(manifest, await readFile("extension/manifest.json", "utf8"));
assert.equal(JSON.parse(manifest).version, version);
const pluginUi = await readFile("dist/plugin/ui.html", "utf8");
assert.ok(!pluginUi.includes("__VERSION__"), "dist/plugin/ui.html contains unsubstituted __VERSION__");
assert.ok(!pluginUi.includes("__REVISION__"), "dist/plugin/ui.html contains unsubstituted __REVISION__");
assert.ok(pluginUi.includes(`"version":"${version}"`), "dist/plugin/ui.html missing build metadata version");
const folders = new Map([
  ["To-Figma-Browser-Extension.zip", "extension/"],
  ["To-Figma-Figma-Plugin.zip", "plugin/"],
  ["To-Figma-Local-Bridge.zip", "bridge/"],
  ["To-Figma-Complete.zip", ""],
]);
const standalone = new Set();
const sums = (await readFile("dist/SHA256SUMS.txt", "utf8"))
  .trim()
  .split(/\r?\n/);
assert.equal(sums.length, folders.size);
for (const line of sums) {
  const [hash, name] = line.split(/\s+/);
  assert.ok(folders.has(name), "Unexpected archive name");
  const folder = folders.get(name);
  folders.delete(name);
  const archive = await readFile("dist/" + name);
  assert.equal(createHash("sha256").update(archive).digest("hex"), hash, name);
  let offset = 0;
  const entries = new Set();
  while (archive.readUInt32LE(offset) === 0x04034b50) {
    const size = archive.readUInt32LE(offset + 18);
    const nameSize = archive.readUInt16LE(offset + 26);
    const extra = archive.readUInt16LE(offset + 28);
    const member = archive.toString(
      "utf8",
      offset + 30,
      offset + 30 + nameSize,
    );
    assert.match(member, /^[\w./ -]+$/);
    assert.ok(
      !member.startsWith("/") &&
        !member.includes("..") &&
        !/(^|\/)(node_modules|\.git|\.claude|\.cache|\.browser|artifacts|fixtures|dist|coverage)\//.test(
          member,
        ) &&
        !/\.(local\.json|log|zip)$/.test(member) &&
        !/^\.env/.test(member),
      `${name} must not contain generated, private or fixture paths: ${member}`,
    );
    // Members carry their own folder ("extension/manifest.json"), so they map
    // to dist/ unchanged; INSTALL.md lives at the repository root.
    const file = member;
    assert.ok(!entries.has(file));
    entries.add(file);
    const start = offset + 30 + nameSize + extra;
    const actual = inflateRawSync(archive.subarray(start, start + size));
    assert.deepEqual(
      actual,
      await readFile(file === "INSTALL.md" ? file : "dist/" + file),
      file,
    );
    offset = start + size;
    if (folder) standalone.add(file);
  }
  if (!folder)
    assert.deepEqual(entries, new Set([...standalone, "INSTALL.md"]));
  else {
    assert.ok(
      entries.has(
        folder + (folder === "bridge/" ? "bridge.mjs" : "manifest.json"),
      ),
    );
  }
  console.log(name, entries.size, "verified entries");
}
