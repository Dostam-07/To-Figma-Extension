import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { runInNewContext } from "node:vm";
import { routeKey } from "../shared/identity.ts";

async function module(file, globals = {}) {
  const { outputFiles } = await build({
    entryPoints: [file],
    bundle: true,
    write: false,
    format: "iife",
    globalName: "api",
    platform: "browser",
  });
  return runInNewContext(outputFiles[0].text + ";api", {
    structuredClone,
    TextEncoder,
    TextDecoder,
    console,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    ...globals,
  });
}
test("responsive measured block text keeps its captured column width", async () => {
  const { applySizing } = await module("plugin/responsive.ts");
  const count = {
    kind: "text",
    box: { x: 0, y: 0, w: 346, h: 18 },
    text: { value: "6", line: 18 },
    children: [],
  };
  const root = { kind: "frame", children: [count] };
  const nativeCount = {
    type: "TEXT",
    width: 346,
    set textAutoResize(mode) {
      this.resizeMode = mode;
      if (mode === "WIDTH_AND_HEIGHT") this.width = 13;
    },
  };
  applySizing(new Map([
    [root, { node: { type: "FRAME" }, stack: null }],
    [count, { node: nativeCount, stack: null }],
  ]), root);
  assert.equal(nativeCount.resizeMode, "HEIGHT");
  assert.equal(nativeCount.width, count.box.w);
  assert.equal(nativeCount.layoutSizingHorizontal, undefined);
});

test("recursive audit detects cross-frame overflow and bounded repair moves following content", async () => {
  const { auditLayout } = await module("plugin/layout-audit.ts");
  const { repairReflow } = await module("plugin/native-layout.ts");
  const text = { kind: "text", name: "Paragraph", box: { x: 0, y: 0, w: 100, h: 20 },
    text: { metrics: { owner: "p[1]", sizing: "wrap", segments: 1 } }, children: [] };
  const paragraph = { kind: "frame", name: "Paragraph frame", documentFlow: true,
    box: { x: 0, y: 0, w: 100, h: 20 }, children: [text] };
  const image = { kind: "image", name: "Image", box: { x: 0, y: 25, w: 100, h: 10 }, children: [] };
  const root = { kind: "frame", name: "Article", documentFlow: true,
    box: { x: 0, y: 0, w: 100, h: 35 }, children: [paragraph, image] };
  function instantiate(source, parent, height = source.box.h) {
    return { parent, type: {frame:"FRAME", text:"TEXT", image:"RECTANGLE"}[source.kind],
      layoutMode: "NONE", x: source.box.x, y: source.box.y, width: source.box.w, height,
      resize(w, h) { this.width = w; this.height = h; } };
  }
  const article = instantiate(root);
  const block = instantiate(paragraph, article);
  const renderedText = instantiate(text, block, 32);
  const renderedImage = instantiate(image, article);
  const map = new Map([[root, article], [paragraph, block], [text, renderedText], [image, renderedImage]]
    .map(([source, node]) => [source, { source, node, stack: null }]));
  const before = auditLayout([map], new Set(), true);
  assert.equal(before.overlaps, 1);
  assert.equal(before.overflow, 1);
  assert.equal(repairReflow(map).size, 2);
  assert.equal(article.height, 47);
  assert.equal(renderedImage.y, 37);
  assert.equal(repairReflow(map).size, 0);
  const after = auditLayout([map], new Set(), true);
  assert.equal(after.overlaps, 0);
  assert.equal(after.overflow, 0);
});

test("session retry preserves ordering, duplicate labels and completed results on cancellation", async () => {
  const s = await module("shared/session.ts");
  const capture = {
    root: {
      kind: "frame",
      name: "Fixture",
      children: [],
      box: { x: 0, y: 0, w: 390, h: 844 },
    },
    assets: [],
    warnings: [],
  };
  const views = ["one", "two", "three"].map((id, i) => ({
    id,
    label: "Same label",
    width: i === 2 ? 0 : 390 + i * 50,
    height: i === 2 ? 0 : 844,
  }));
  const config = {
    sessionId: "trial",
    routeKey: "route",
    scope: { mode: "full", targets: [] },
    viewports: views,
  };
  let state = s.newSession(config, { width: 1200, height: 800 });
  config.scope.mode = "element";
  assert.equal(state.config.scope.mode, "full");
  assert.equal(state.viewports[2].resolved.width, 1200);
  const result = (i) => ({
    capture: { ...capture, meta: { ...capture.meta, captureId: "id" + i } },
    measured: { width: 390, height: 844 },
    method: "live-tab",
  });
  state = s.applyResults(
    state,
    { one: result(1), two: result(2) },
    { three: "failed" },
  );
  state = s.applyResults(state, {}, {}, ["three"]);
  assert.equal(s.capturedCount(state), 2);
    assert.equal(JSON.parse(s.sessionBundle(state).slice(11)).meta.status,"partial");
  state = s.applyResults(state, {}, { three: "failed again" });
  state = s.applyResults(state, { three: result(3) }, {});
  const truncated = result(2);
  truncated.capture.meta.captureCompleteness={complete:false,truncated:true};
  const partial = result(3);
  partial.capture.meta.status="partial";
  const incomplete = s.applyResults(state,{two:truncated,three:partial},{});
    assert.equal(s.capturedCount(incomplete),1);
  assert.deepEqual(incomplete.viewports.map(v=>v.state),["captured","truncated","partial"]);
  assert.equal(JSON.parse(s.sessionBundle(incomplete).slice(11)).meta.status,"truncated");
  assert.notEqual(s.configKey(config),s.configKey({...config,includeHiddenOpacity0:true}));
  assert.equal(s.requestOptions({...config,includeHiddenOpacity0:true}).includeHiddenOpacity0,true);
  assert.deepEqual(
    JSON.parse(s.sessionBundle(state).slice(11)).variants.map(
      (v) => v.meta.captureId,
    ),
    ["id1", "id2", "id3"],
  );
  for (const width of [undefined, NaN, Infinity, -1, 1.5, 200, 4000])
    assert.equal(
      s.validateViewports([{ id: "bad", width, height: 844 }], {
        width: 1200,
        height: 800,
      }).ok,
      false,
    );
});

test("cancel the active viewport at each step and restore only after it stops", async () => {
  const url = "http://localhost:4175/",
    key = await routeKey(url);
  for (const stopAt of [1, 2, 3]) {
    const data = {},
      abort = new AbortController(),
      events = [];
    let step = 0,
      finishCapture;
    const measured = { width: 900, height: 800 };
    const tab = { id: 1, windowId: 2, url, active: true };
    const chrome = {
      storage: {
        session: {
          async get(k) {
            return k === null ? { ...data } : { [k]: data[k] };
          },
          async set(v) {
            Object.assign(data, v);
          },
          async remove(k) {
            delete data[k];
          },
        },
      },
      windows: {
        async get() {
          return {
            id: 2,
            state: "normal",
            type: "normal",
            width: 900,
            height: 880,
            left: 0,
            top: 0,
          };
        },
      },
      tabs: {
        async get() {
          return tab;
        },
        async getZoom() {
          return 1;
        },
        async sendMessage(_tab, msg) {
          switch (msg.type) {
            case "read-metrics":
              return {
                innerWidth: 900,
                innerHeight: 800,
                availableWidth: 1920,
                availableHeight: 1080,
                key,
              };
            case "save-scroll":
              return { ok: true };
            case "restore-scroll":
              events.push("restore");
              return { ok: true };
            case "cancel-capture":
              if (finishCapture) {
                events.push("capture stopped");
                finishCapture({ ok: false });
                finishCapture = undefined;
              }
              return { ok: true };
            case "capture-live-tab":
              step += 1;
              if (step === stopAt)
                return new Promise((r) => {
                  finishCapture = r;
                  setTimeout(() => abort.abort(), 0);
                });
              return {
                ok: true,
                capture: {
                  meta: { viewport: measured, routeKey: key, sourceUrl: url },
                },
              };
            default:
              throw Error("Unexpected message " + msg.type);
          }
        },
      },
    };
    const runner = await module("extension/viewport-job.ts", { chrome, URL });
    const ids = ["d", "t", "m"];
    const result = await runner.captureViewports(
      { tabId: 1, documentId: "fixture", key, url },
      {
        sessionId: "job-" + stopAt,
        ownerId: "owner",
        scope: { mode: "full", targets: [] },
        options: {},
        viewports: ids.map((id) => ({ id, label: id, ...measured })),
      },
      { progress() {}, state() {}, captured() {}, failed() {} },
      abort.signal,
    );
    assert.deepEqual(Object.keys(result.results), ids.slice(0, stopAt - 1));
    assert.equal(
      JSON.stringify(result.cancelled),
      JSON.stringify(ids.slice(stopAt - 1)),
    );
    assert.deepEqual(events, ["capture stopped", "restore"]);
    assert.deepEqual(data, {});
  }
});
test("coordinator atomically excludes same-window claims and protects recovery ownership", async () => {
  const data = {};
  const storage = {
    async get(k) {
      await new Promise((r) => setTimeout(r, 2));
      return k === null ? { ...data } : { [k]: data[k] };
    },
    async set(v) {
      Object.assign(data, v);
    },
    async remove(k) {
      delete data[k];
    },
  };
  const c = await module("extension/capture-lock.ts", {
    chrome: { storage: { session: storage } },
  });
  const request = (id, windowId = 1) => ({
    ownerId: id,
    sessionId: id,
    requestId: id,
    tabId: 1,
    windowId,
  });
  const results = await Promise.all(
    ["a", "b"].map((id) => c.acquireLock(request(id))),
  );
  assert.equal(results.filter((x) => x.ok).length, 1);
  assert.ok((await c.acquireLock(request("other-window", 2))).ok);
  await c.releaseLock("intruder", "a");
  assert.equal((await c.acquireLock(request("c"))).reason, "busy");
  await c.releaseLock("a", "a");
  assert.ok((await c.acquireLock(request("c"))).ok);
});
test("transfer validates byte counts, corruption, missing chunks and clipboard budget", async () => {
  const t = await module("shared/transfer.ts");
  for (const size of [32, 1e6, 13e6]) {
    const raw = t.prefix + "é".repeat(size);
    const header = t.payloadHeader(raw),
      parts = t.chunkText(raw);
    assert.ok(t.verifyPayload(parts, header).ok);
    assert.equal(t.verifyPayload(parts, { ...header, bytes: 0 }).ok, false);
    assert.equal(
      t.transferRoute(raw).route,
      size === 13e6 ? "file" : "clipboard",
    );
    assert.equal(t.verifyPayload(parts.slice(1), header).ok, false);
    assert.equal(
      t.verifyPayload(["x" + raw.slice(1)], { ...header, chunks: 1 }).ok,
      false,
    );
  }
});

test("the audit separates invented Auto Layout sizing from an ancestor geometry escape", async () => {
  const { auditLayout } = await module("plugin/layout-audit.ts");
  const child = {
    kind: "image",
    name: "Badge",
    box: { x: 40, y: 0, w: 20, h: 20 },
    children: [],
  };
  const root = { kind: "frame", name: "Card", box: { x: 0, y: 0, w: 100, h: 40 }, children: [child] };
  const rootNode = {
    type: "FRAME",
    layoutMode: "NONE",
    x: 0,
    y: 0,
    width: 100,
    height: 40,
    absoluteTransform: [[1, 0, 0], [0, 1, 0]],
  };
  const childNode = {
    type: "RECTANGLE",
    layoutMode: "NONE",
    // FILL with no Auto Layout parent, and pushed past the card's right edge.
    layoutSizingHorizontal: "FILL",
    x: 90,
    y: 0,
    width: 20,
    height: 20,
    absoluteTransform: [[1, 0, 90], [0, 1, 0]],
  };
  const map = new Map([
    [root, { source: root, node: rootNode, stack: null }],
    [child, { source: child, node: childNode, stack: null }],
  ]);
  const result = auditLayout([map], new Set(), false);
  assert.equal(result.parentChildMismatch, 1);
  assert.equal(result.ancestorOverflow, 1);
  assert.equal(result.destroyedNodes, 0);
});

test("reflow growth keeps Hug parents honest and introduces no new overlap", async () => {
  const { auditLayout } = await module("plugin/layout-audit.ts");
  const { repairReflow } = await module("plugin/native-layout.ts");
  const paragraph = {
    kind: "text",
    name: "Paragraph",
    box: { x: 0, y: 0, w: 300, h: 20 },
    text: { metrics: { owner: "p[1]", sizing: "wrap", segments: 1 } },
    children: [],
  };
  const caption = {
    kind: "text",
    name: "Caption",
    box: { x: 0, y: 24, w: 300, h: 16 },
    text: { metrics: { owner: "p[2]", sizing: "wrap", segments: 1 } },
    children: [],
  };
  const card = {
    kind: "frame",
    name: "Card",
    documentFlow: true,
    box: { x: 0, y: 0, w: 300, h: 40 },
    padding: [0, 0, 0, 0],
    children: [paragraph, caption],
  };
  const cardNode = {
    type: "FRAME",
    layoutMode: "VERTICAL",
    layoutSizingVertical: "HUG",
    x: 0,
    y: 0,
    width: 300,
    height: 40,
    paddingTop: 0,
    paddingBottom: 0,
    paddingLeft: 0,
    paddingRight: 0,
    resize(w, h) {
      this.width = w;
      this.height = h;
    },
  };
  const textNode = (source, height) => ({
    type: "TEXT",
    x: source.box.x,
    y: source.box.y,
    width: source.box.w,
    height,
    textAutoResize: "HEIGHT",
    layoutSizingHorizontal: "FILL",
    layoutSizingVertical: "HUG",
    resize(w, h) {
      this.width = w;
      this.height = h;
    },
  });
  // The first paragraph reflowed to three lines, the caption stayed put.
  const paragraphNode = textNode(paragraph, 56);
  const captionNode = textNode(caption, 16);
  const map = new Map([
    [card, { source: card, node: cardNode, stack: null }],
    [paragraph, { source: paragraph, node: paragraphNode, stack: null }],
    [caption, { source: caption, node: captionNode, stack: null }],
  ]);

  repairReflow(map);

  assert.ok(
    cardNode.height >= 76,
    `card should grow to hold the reflowed paragraph, got ${cardNode.height}`,
  );
  // Growth must not disable the sizing the reconstruction asked for.
  assert.equal(paragraphNode.layoutSizingVertical, "HUG");
  assert.equal(paragraphNode.layoutSizingHorizontal, "FILL");
  const after = auditLayout([map], new Set(), true);
  assert.equal(after.overlaps, 0, "growth must not create a text overlap");
  assert.equal(after.ancestorOverflow, 0, "text must stay inside the card");
});

test("the audit counts a fill-in-hug cycle once and accepts a hug-in-fill child", async () => {
  const { auditLayout } = await module("plugin/layout-audit.ts");
  const build = (childMode, parentMode) => {
    const kid = { kind: "frame", name: "Kid", box: { x: 0, y: 0, w: 50, h: 20 }, children: [] };
    const parent = { kind: "frame", name: "Parent", box: { x: 0, y: 0, w: 100, h: 20 }, children: [kid] };
    const parentNode = {
      type: "FRAME",
      layoutMode: "VERTICAL",
      layoutSizingHorizontal: parentMode,
      layoutSizingVertical: parentMode,
      x: 0,
      y: 0,
      width: 100,
      height: 20,
      absoluteTransform: [[1, 0, 0], [0, 1, 0]],
    };
    const kidNode = {
      type: "FRAME",
      layoutMode: "HORIZONTAL",
      layoutSizingHorizontal: childMode,
      layoutSizingVertical: childMode,
      x: 0,
      y: 0,
      width: 50,
      height: 20,
      absoluteTransform: [[1, 0, 0], [0, 1, 0]],
    };
    kidNode.parent = parentNode;
    parentNode.children = [kidNode];
    const map = new Map([
      [parent, { source: parent, node: parentNode, stack: null }],
      [kid, { source: kid, node: kidNode, stack: null }],
    ]);
    return auditLayout([map], new Set(), false);
  };

  const cycle = build("FILL", "HUG");
  assert.equal(cycle.circularSizing, 1, "fill under hug is the real cycle");
  assert.equal(cycle.invalidSizing, 0, "and must not be counted twice");

  // A hugging child inside a filling parent is ordinary Figma layout, not a cycle.
  const healthy = build("HUG", "FILL");
  assert.equal(healthy.circularSizing, 0);
  assert.equal(healthy.invalidSizing, 0);
});

test("a flow row whose items carry margins becomes a native stack", async () => {
  const { prepareDocumentFlow, inferStack } = await module("shared/layout.ts");
  // Footer list from iana.org: inline items with 5px side margins, 5px lead.
  const item = (name, x, w) => ({
    kind: "text", name, box: { x, y: 0, w, h: 17 },
    margin: [0, 5, 0, 5],
    padding: [0, 0, 0, 0], opacity: 1, paint: { r: 0, g: 0, b: 0, a: 1 },
    radii: [0, 0, 0, 0], stroke: { width: 0, color: { r: 0, g: 0, b: 0, a: 0 } },
    shadows: [], clip: false, floating: false, grow: false, flow: "free",
    text: { value: name, line: 17, size: 14 }, children: [],
  });
  const ul = {
    kind: "frame", name: "ul", box: { x: 0, y: 5, w: 385.921875, h: 17 },
    margin: [16, 0, 16, 0], padding: [0, 0, 0, 0], flow: "infer",
    opacity: 1, paint: { r: 0, g: 0, b: 0, a: 0 },
    radii: [0, 0, 0, 0], stroke: { width: 0, color: { r: 0, g: 0, b: 0, a: 0 } },
    shadows: [], clip: false, floating: false, grow: false, children: [],
  };
  const list = { ...ul, children: [item("Number Registries", 5, 105.34375), item("RIR Allocation Data", 120.34375, 107.515625), item("Abuse Information", 237.859375, 105.984375)] };
  assert.equal(inferStack(list), null, "margins alone do not solve");
  const prepared = prepareDocumentFlow(list);
  assert.equal(inferStack(prepared)?.axis, "row", "the margined list becomes a native row");
  const wrapper = prepared.children[0];
  assert.match(wrapper.name, /Margin$/);
  assert.equal(wrapper.padding.join(","), "0,5,0,5");
  assert.equal(wrapper.box.x, 0);
  assert.equal(wrapper.box.w, 115.34375);
});

test("a container that cannot stack does not gain margin wrappers", async () => {
  const { prepareDocumentFlow } = await module("shared/layout.ts");
  const box = (x, y, w, h) => ({ x, y, w, h });
  const child = (name, b) => ({
    kind: "text", name, box: b, margin: [0, 7, 0, 3],
    padding: [0, 0, 0, 0], opacity: 1, paint: { r: 0, g: 0, b: 0, a: 1 },
    radii: [0, 0, 0, 0], stroke: { width: 0, color: { r: 0, g: 0, b: 0, a: 0 } },
    shadows: [], clip: false, floating: false, grow: false, flow: "free",
    text: { value: name, line: 17, size: 14 }, children: [],
  });
  const root = {
    kind: "frame", name: "div", box: box(0, 0, 400, 300), padding: [0, 0, 0, 0], flow: "infer",
    opacity: 1, paint: { r: 0, g: 0, b: 0, a: 0 },
    radii: [0, 0, 0, 0], stroke: { width: 0, color: { r: 0, g: 0, b: 0, a: 0 } },
    shadows: [], clip: false, floating: false, grow: false,
    children: [child("one", box(3, 0, 100, 17)), child("two", box(200, 140, 100, 17))],
  };
  const prepared = prepareDocumentFlow(root);
  assert.equal(prepared.children.length, 2);
  assert.equal(prepared.children[0].kind, "text");
});

test("COMPONENT nodes construct native Auto Layout and wrapped containers keep FIXED height when taller than rows", async () => {
  const { constructLayouts } = await module("plugin/native-layout.ts");
  const { sizing } = await module("shared/sizing.ts");
  const childSource = {
    kind: "text", name: "Label", box: { x: 16, y: 12, w: 68, h: 20 },
    padding: [0, 0, 0, 0], opacity: 1, paint: { r: 0, g: 0, b: 0, a: 1 },
    radii: [0, 0, 0, 0], stroke: { width: 0, color: { r: 0, g: 0, b: 0, a: 0 } },
    shadows: [], clip: false, floating: false, grow: false, flow: "free",
    text: { value: "Label", line: 20, size: 14 }, children: [],
  };
  const compSource = {
    kind: "frame", name: "CardComponent", box: { x: 0, y: 0, w: 200, h: 240 },
    padding: [12, 16, 12, 16], opacity: 1, paint: { r: 1, g: 1, b: 1, a: 1 },
    radii: [0, 0, 0, 0], stroke: { width: 0, color: { r: 0, g: 0, b: 0, a: 0 } },
    shadows: [], clip: false, floating: false, grow: false, flow: "row",
    flexDirection: "row", flexWrap: "wrap", rowGap: 8, columnGap: 8, heightPolicy: "fixed",
    children: [childSource],
  };
  const compNode = { type: "COMPONENT", width: 200, height: 240, appendChild() {}, resize(w, h) { this.width = w; this.height = h; } };
  const childNode = { type: "TEXT", x: 16, y: 12, width: 68, height: 20 };
  const stack = { axis: "row", main: "start", cross: "start", gap: 8, wrapGap: 8, error: 0 };
  const mappings = new Map([
    [compSource, { node: compNode, source: compSource, stack }],
    [childSource, { node: childNode, source: childSource, stack: null }],
  ]);
  constructLayouts(mappings, new Set());
  assert.equal(compNode.layoutMode, "HORIZONTAL");
  assert.equal(compNode.layoutWrap, "WRAP");

  const sizeFixed = sizing(compSource, stack);
  assert.equal(sizeFixed.y, "FIXED", "wrapped container with fixed height keeps FIXED vertical sizing");
  const sizeTallAuto = sizing({ ...compSource, heightPolicy: "auto" }, stack);
  assert.equal(sizeTallAuto.y, "FIXED", "wrapped container taller than rows keeps FIXED vertical sizing");
  const sizeTightAuto = sizing({ ...compSource, heightPolicy: "auto", box: { x: 0, y: 0, w: 200, h: 44 } }, stack);
  assert.equal(sizeTightAuto.y, "HUG", "wrapped container fitting its rows hugs vertically");
});
