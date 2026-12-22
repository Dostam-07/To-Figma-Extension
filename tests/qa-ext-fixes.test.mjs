import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { build } from "esbuild";
import { runInNewContext } from "node:vm";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

async function loadTsModule(entryPoint, globals = {}) {
  const res = await build({
    entryPoints: [entryPoint],
    bundle: true,
    write: false,
    format: "cjs",
    platform: "node",
  });
  const module = { exports: {} };
  runInNewContext(res.outputFiles[0].text, {
    module,
    exports: module.exports,
    require,
    ...globals,
  });
  return module.exports;
}

function parseHex(hex) {
  return hex.slice(1).match(/../g).map((x) => parseInt(x, 16));
}

function blend(fg, bg, alpha) {
  const f = parseHex(fg);
  const b = parseHex(bg);
  return (
    "#" +
    f
      .map((v, i) =>
        Math.round(v * alpha + b[i] * (1 - alpha))
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")
  );
}

function luminance(hex) {
  const [r, g, b] = parseHex(hex)
    .map((v) => v / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(a, b) {
  const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
}

test("copy.html and copy.ts preserve the Curious Eyes SVG inside h1", async () => {
  const html = readFileSync("extension/copy.html", "utf8");
  assert.match(
    html,
    /<h1><svg[\s\S]*?<\/svg><span id="copy-heading-text">Copy to Figma<\/span><\/h1>/,
  );

  const headingSpan = { textContent: "Copy to Figma" };
  const h1 = { textContent: "should not be overwritten" };
  const btn = { textContent: "", disabled: true, onclick: null };
  const info = { textContent: "" };
  const doc = {
    title: "",
    querySelector(sel) {
      if (sel === "#copy-heading-text") return headingSpan;
      if (sel === "h1") return h1;
      if (sel === "button") return btn;
      if (sel === "p") return info;
      return null;
    },
  };
  await loadTsModule("extension/copy.ts", {
    document: doc,
    location: { hash: "#1/nonce/" + encodeURIComponent(JSON.stringify({ title: "Hero Card", route: "quick" })) },
    chrome: {
      tabs: {
        connect: () => ({
          onMessage: { addListener() {} },
          onDisconnect: { addListener() {} },
          postMessage() {},
          disconnect() {},
        }),
      },
      runtime: { lastError: undefined },
    },
    window: { addEventListener() {}, close() {} },
    navigator: { clipboard: { writeText: async () => {} } },
    setTimeout,
  });

  assert.equal(headingSpan.textContent, "Hero Card");
  assert.equal(h1.textContent, "should not be overwritten");
});

test("theme.ts dark mode --ui-accent-text meets WCAG AA and defines --ui-mono", async () => {
  const { DOCK_STYLES, UI_MONO } = await loadTsModule("extension/ui/theme.ts");
  const hostMatch = DOCK_STYLES.match(/:host\{([\s\S]*?)\}/);
  assert.ok(hostMatch, ":host rule missing");
  const hostBlock = hostMatch[1];

  const darkAccentMatch = hostBlock.match(/--ui-accent-text:(#[0-9a-fA-F]{6})/);
  assert.ok(darkAccentMatch, "dark --ui-accent-text missing");
  const darkAccent = darkAccentMatch[1];

  for (const bg of ["#1C1C1C", "#252525", "#333333"]) {
    assert.ok(
      contrastRatio(darkAccent, bg) >= 4.5,
      `${darkAccent} on ${bg} ratio ${contrastRatio(darkAccent, bg).toFixed(2)} < 4.5`,
    );
  }
  for (const bg of ["#1C1C1C", "#252525"]) {
    const soft = blend("#ED795F", bg, 0.16);
    assert.ok(
      contrastRatio(darkAccent, soft) >= 4.5,
      `${darkAccent} on accent-soft/${bg} (${soft}) ratio ${contrastRatio(darkAccent, soft).toFixed(2)} < 4.5`,
    );
  }

  assert.match(DOCK_STYLES, /:host\(\[data-theme="light"\]\)\{[\s\S]*?--ui-accent-text:#B8442A;/);
  assert.ok(hostBlock.includes(`--ui-mono:${UI_MONO};`), "--ui-mono must be defined in :host");
});

test("copy-cta.ts distinguishes cancelled from failed", async () => {
  const { formatCopyCta } = await loadTsModule("shared/copy-cta.ts");
  const base = {
    route: "plugin",
    scope: "full",
    viewportCount: 2,
    hasSelection: true,
    capturedCount: 0,
    activeIndex: 1,
    hasBundle: false,
  };
  const cancelledWithLabels = formatCopyCta({
    ...base,
    state: "cancelled",
    failedLabels: ["Desktop", "Mobile"],
  });
  assert.equal(cancelledWithLabels.panelStatus, "Capture cancelled (Desktop, Mobile).");

  const cancelledNoLabels = formatCopyCta({
    ...base,
    state: "cancelled",
    failedLabels: [],
  });
  assert.equal(cancelledNoLabels.panelStatus, "Capture cancelled.");

  const failedWithLabels = formatCopyCta({
    ...base,
    state: "failed",
    failedLabels: ["Desktop"],
  });
  assert.equal(failedWithLabels.panelStatus, "Capture failed (Desktop). Retry or Save as file.");
});

test("renderCopySizeChips includes selected secondary presets and toggles them", async () => {
  const created = [];
  const host = {
    replaceChildren(...nodes) {
      created.length = 0;
      created.push(...nodes);
    },
  };
  const shadow = {
    querySelector(sel) {
      return sel === "#copy-adv-chips" ? host : null;
    },
  };
  const doc = {
    createElement(tag) {
      return {
        tagName: tag.toUpperCase(),
        type: "",
        className: "",
        dataset: {},
        attrs: {},
        textContent: "",
        onclick: null,
        setAttribute(k, v) {
          this.attrs[k] = v;
        },
      };
    },
  };
  const { renderCopySizeChips } = await loadTsModule("extension/ui/panels.ts", {
    window: { innerWidth: 1280, innerHeight: 720 },
    document: doc,
  });

  const toggled = [];
  renderCopySizeChips(
    shadow,
    ["desktop", "laptop", "tablet-landscape", "large-desktop", "small-mobile"],
    { desktop: [1920, 1080], laptop: [1366, 768] },
    { on: false, width: 1024, height: 1366 },
    (id) => toggled.push(id),
  );

  const ids = created.map((b) => b.dataset.copyVp);
  assert.ok(ids.includes("current"));
  assert.ok(ids.includes("desktop"));
  assert.ok(ids.includes("tablet-portrait"));
  assert.ok(ids.includes("mobile"));
  assert.ok(ids.includes("laptop"));
  assert.ok(ids.includes("tablet-landscape"));
  assert.ok(ids.includes("large-desktop"));
  assert.ok(ids.includes("small-mobile"));

  const laptopChip = created.find((b) => b.dataset.copyVp === "laptop");
  assert.equal(laptopChip.textContent, "Laptop (1366×768)");
  assert.equal(laptopChip.attrs["aria-pressed"], "true");
  laptopChip.onclick();
  assert.deepEqual(toggled, ["laptop"]);

  // Unselected secondary presets are omitted
  renderCopySizeChips(
    shadow,
    ["desktop"],
    { desktop: [1920, 1080] },
    { on: false, width: 1024, height: 1366 },
    () => {},
  );
  const idsAfter = created.map((b) => b.dataset.copyVp);
  assert.ok(!idsAfter.includes("laptop"));
  assert.ok(!idsAfter.includes("large-desktop"));
});

test("viewport-job restore accepts 2px viewport tolerance and rejects larger drift", async () => {
  let reportedInnerWidth = 1279;
  let reportedInnerHeight = 721;
  const savedKey = "route-test";
  const record = {
    sessionId: "s1",
    ownerId: "o1",
    channel: { tabId: 1, key: savedKey, url: "https://example.com" },
    win: { id: 10, left: 0, top: 0, width: 1280, height: 800, state: "normal" },
    metrics: {
      availableWidth: 1920,
      availableHeight: 1080,
      innerWidth: 1280,
      innerHeight: 720,
      outerWidth: 1280,
      outerHeight: 800,
      devicePixelRatio: 1,
      key: savedKey,
    },
    zoom: 1,
    changed: false,
    createdAt: Date.now(),
  };

  const chromeMock = {
    tabs: {
      sendMessage: async (_tabId, msg) => {
        if (msg.type === "read-metrics") {
          return {
            ...record.metrics,
            innerWidth: reportedInnerWidth,
            innerHeight: reportedInnerHeight,
          };
        }
        return { ok: true };
      },
      get: async () => ({ id: 1, url: "https://example.com", windowId: 10 }),
      getZoom: async () => 1,
      setZoom: async () => {},
    },
    windows: {
      get: async () => ({ ...record.win }),
      update: async () => ({ ...record.win }),
    },
    storage: {
      local: {
        get: async () => ({}),
        set: async () => {},
        remove: async () => {},
      },
      session: {
        get: async () => ({}),
        set: async () => {},
        remove: async () => {},
      },
    },
  };

  const mod = await loadTsModule("extension/viewport-job.ts", {
    chrome: chromeMock,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    crypto: globalThis.crypto,
    TextEncoder,
    URL,
  });

  // Patch routeKey indirectly by matching record.channel.key with actual routeKey output
  const identityMod = await loadTsModule("shared/identity.ts", {
    crypto: globalThis.crypto,
    TextEncoder,
    URL,
  });
  record.channel.key = await identityMod.routeKey(record.channel.url);
  record.metrics.key = record.channel.key;

  const ok = await mod.restore(record);
  assert.equal(ok.restored, true);
  assert.equal(ok.message, "");

  reportedInnerWidth = 1275;
  const bad = await mod.restore(record);
  assert.equal(bad.restored, false);
  assert.match(bad.message, /viewport or zoom/);
});

test("picker.ts contains guards for custom dim clear, device menu dims, migration save, warning pluralization, and cancel state", () => {
  const src = readFileSync("extension/picker.ts", "utf8");
  assert.match(
    src,
    /if \(!Number\.isFinite\(raw\)\) \{\s*if \(clampOnInvalid\) el\.value = String\(prefs\.custom\[key\]\);\s*return;\s*\}/,
  );
  assert.match(
    src,
    /const \[w, h\] = prefs\.sizes\[presetId\] \?\? fallback;\s*small\.textContent = `\$\{w\}×\$\{h\}`;/,
  );
  assert.match(src, /if \(migrated\) savePrefs\(\);/);
  assert.match(
    src,
    /parts\.push\(`\$\{issueCount\} \$\{issueCount === 1 \? "warning" : "warnings"\}\.`\);/,
  );
  assert.match(src, /if \(captured === 0 && cancelledCount > 0\) return "cancelled";/);
  assert.match(src, /allCancelled\s*\?\s*"Capture cancelled\."/);
});
