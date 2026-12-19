import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { chromium } from "playwright";
import { plugin } from "./contract.mjs";

const compileCapture = async () => {
  const result = await build({
    stdin: {
      contents:
        'export {capture, captureSelection, discoverContainerQueries} from "./extension/capture";',
      resolveDir: process.cwd(),
    },
    bundle: true,
    platform: "browser",
    format: "iife",
    globalName: "cap",
    write: false,
  });
  return result.outputFiles[0].text;
};

const compilePlugin = async (source) => {
  const result = await build({
    stdin: { contents: source, resolveDir: process.cwd() },
    bundle: true,
    platform: "node",
    format: "esm",
    write: false,
  });
  return import(
    "data:text/javascript;base64," +
      Buffer.from(result.outputFiles[0].text).toString("base64")
  );
};

const clear = { r: 0, g: 0, b: 0, a: 0 };
const white = { r: 255, g: 255, b: 255, a: 1 };
const grey = { r: 240, g: 240, b: 240, a: 1 };

test("container query metadata is deduplicated and bounded to the schema limit", async (t) => {
  const browser = await chromium.launch({ channel: "chromium" });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.setContent(
    Array.from(
      { length: 48 },
      (_, i) =>
        `<style>@container c${i} (min-width: ${i + 1}px) { .x { color:red } }</style>`,
    ).join(""),
  );
  await page.addScriptTag({ content: await compileCapture() });
  const result = await page.evaluate(() =>
    window.cap.discoverContainerQueries(document),
  );
  assert.equal(result.length, 32);
  assert.ok(
    result.every((q) => q.name.length <= 120 && q.condition.length <= 500),
  );
});

function frame(name, box, children = [], extra = {}) {
  return {
    kind: "frame",
    name,
    box,
    padding: [0, 0, 0, 0],
    flow: "free",
    opacity: 1,
    paint: white,
    radii: [0, 0, 0, 0],
    stroke: { width: 0, color: clear },
    shadows: [],
    clip: false,
    floating: false,
    grow: false,
    children,
    ...extra,
  };
}

function text(name, box, value) {
  return {
    kind: "text",
    name,
    box,
    padding: [0, 0, 0, 0],
    flow: "free",
    opacity: 1,
    paint: { r: 20, g: 20, b: 20, a: 1 },
    radii: [0, 0, 0, 0],
    stroke: { width: 0, color: clear },
    shadows: [],
    clip: false,
    floating: false,
    grow: false,
    text: {
      family: "Inter",
      weight: 400,
      italic: false,
      size: 14,
      line: 18,
      tracking: 0,
      color: { r: 20, g: 20, b: 20, a: 1 },
      value,
      align: "left",
    },
    children: [],
  };
}

function findLayer(node, predicate) {
  if (predicate(node)) return node;
  for (const child of node.children ?? []) {
    const found = findLayer(child, predicate);
    if (found) return found;
  }
  return undefined;
}

test("quick depth captures only the rendered visual state while deep capture traverses scrollables, lazy content, and restores scroll", async (t) => {
  const injected = await compileCapture();
  const browser = await chromium.launch({
    channel: "chromium",
    headless: true,
  });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.setContent(`<!doctype html><style>
    body { margin: 0; background: #fff; font-family: Arial, sans-serif; }
    #root { width: 360px; padding: 8px; background: #fff; }
    #vscroll { width: 200px; height: 120px; overflow-y: auto; position: relative; border: 1px solid #ccc; }
    .sticky { position: sticky; top: 0; height: 24px; background: #ffe9a8; }
    .vitem { height: 60px; }
    #hscroll { width: 200px; margin-top: 8px; overflow-x: auto; display: flex; scroll-snap-type: x mandatory; border: 1px solid #ccc; }
    .slide { flex: 0 0 140px; height: 70px; scroll-snap-align: start; }
    #lazybox { width: 220px; height: 100px; overflow-y: auto; margin-top: 8px; border: 1px solid #ccc; }
    .litem { height: 50px; }
  </style>
  <div id="root">
    <div id="vscroll" aria-label="Vertical list">
      <div class="sticky">Sticky header</div>
      ${Array.from({ length: 8 }, (_, i) => `<div class="vitem" data-id="v${i + 1}">Item v${i + 1}</div>`).join("")}
    </div>
    <div id="hscroll" aria-label="Carousel">
      ${Array.from({ length: 4 }, (_, i) => `<div class="slide" data-slide="s${i + 1}">Slide s${i + 1}</div>`).join("")}
    </div>
    <div id="lazybox" aria-label="Lazy list">
      <div class="litem" data-index="0">Lazy 0</div>
      <div class="litem" data-index="1">Lazy 1</div>
      <div class="litem" data-index="2">Lazy 2</div>
    </div>
  </div>
  <script>
    const v = document.getElementById("vscroll");
    v.scrollTop = 30;
    const h = document.getElementById("hscroll");
    h.scrollLeft = 40;
    const lazy = document.getElementById("lazybox");
    let count = 3;
    let loading = false;
    lazy.addEventListener("scroll", () => {
      if (loading) return;
      if (lazy.scrollTop + lazy.clientHeight >= lazy.scrollHeight - 10 && count < 9) {
        loading = true;
        setTimeout(() => {
          for (let i = 0; i < 2 && count < 9; i++, count++) {
            const d = document.createElement("div");
            d.className = "litem";
            d.dataset.index = String(count);
            d.style.height = "50px";
            d.textContent = "Lazy " + count;
            lazy.appendChild(d);
          }
          loading = false;
        }, 20);
      }
    });
  </script>`);
  await page.addScriptTag({ content: injected });

  const quick = await page.evaluate(async () => {
    const out = await cap.capture(
      document.getElementById("root"),
      new AbortController().signal,
      () => {},
      false,
      {
        depth: "quick",
        fullPage: true,
        includeScrollable: true,
        nestedScrollables: true,
      },
    );
    return {
      out,
      scrollLeft: document.getElementById("hscroll").scrollLeft,
      scrollTop: document.getElementById("vscroll").scrollTop,
    };
  });
  const quickText = JSON.stringify(quick.out);
  assert.ok(
    quickText.includes("Item v1"),
    "visible item present in Quick Copy",
  );
  assert.ok(
    !quickText.includes("Item v8"),
    "offscreen vertical item omitted from Quick Copy",
  );
  assert.ok(
    !quickText.includes("Slide s4"),
    "offscreen carousel slide omitted from Quick Copy",
  );
  assert.ok(
    !quickText.includes("Lazy 4"),
    "lazy content not expanded by Quick Copy",
  );
  assert.equal(
    findLayer(quick.out.root, (n) => !!n.scroll),
    undefined,
    "Quick Copy has no scroll containers",
  );
  assert.equal(quick.out.meta.options.depth, "quick");
  assert.match(
    quick.out.warnings.join("\n"),
    /Offscreen scrollable content excluded/,
  );

  const initialScroll = await page.evaluate(async () => {
    const h = document.getElementById("hscroll");
    const v = document.getElementById("vscroll");
    h.scrollLeft = 300;
    v.scrollTop = 30;
    await new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(resolve)),
    );
    return { hx: h.scrollLeft, vy: v.scrollTop };
  });
  assert.ok(
    initialScroll.hx > 0,
    "carousel scroll position established before deep capture",
  );

  const deep = await page.evaluate(async () => {
    const out = await cap.capture(
      document.getElementById("root"),
      new AbortController().signal,
      () => {},
      false,
      {
        depth: "deep",
        deepCapture: true,
        fullPage: true,
        includeScrollable: true,
        nestedScrollables: true,
        includeHorizontalScrollables: true,
        includeVerticalScrollables: true,
        loadLazyContent: true,
        maxScrollExtent: 4000,
        maxScrollSteps: 80,
        maxScrollDurationMs: 5000,
        maxScrollItems: 100,
      },
    );
    return {
      out,
      scrollLeft: document.getElementById("hscroll").scrollLeft,
      scrollTop: document.getElementById("vscroll").scrollTop,
      lazyTop: document.getElementById("lazybox").scrollTop,
    };
  });
  const deepText = JSON.stringify(deep.out);
  assert.ok(
    deepText.includes("Item v8"),
    "deep capture includes all vertically scrollable items",
  );
  assert.ok(
    deepText.includes("Slide s4"),
    "deep capture includes carousel slides",
  );
  assert.ok(
    deepText.includes("Lazy 4"),
    "deep capture scrolls lazy content into the DOM and captures it",
  );
  const vertical = findLayer(deep.out.root, (n) => n.scroll?.vertical);
  assert.ok(vertical, "vertical scroll container is recorded");
  assert.equal(
    vertical.scroll.y,
    initialScroll.vy,
    "original vertical scroll position is stored",
  );
  assert.ok(vertical.scroll.traversal && vertical.scroll.traversal.steps > 0);
  assert.equal(vertical.scroll.traversal.restored, true);
  assert.ok(
    vertical.scroll.itemIdentities || JSON.stringify(vertical).includes("v8"),
  );
  const carousel = findLayer(deep.out.root, (n) => n.scroll?.horizontal);
  assert.ok(carousel, "horizontal carousel scroll container is recorded");
  assert.equal(carousel.scroll.x, initialScroll.hx);
  assert.equal(carousel.scroll.snapType, "x mandatory");
  assert.ok(carousel.scroll.itemIdentities.some((id) => id.includes("s4")));
  assert.equal(
    deep.scrollLeft,
    initialScroll.hx,
    "horizontal scroll position restored after traversal",
  );
  assert.equal(
    deep.scrollTop,
    initialScroll.vy,
    "vertical scroll position restored after traversal",
  );
  assert.equal(
    deep.lazyTop,
    0,
    "lazy-list scroll position restored after traversal",
  );
  const sticky = findLayer(
    deep.out.root,
    (n) => n.name === "div" && n.positioning === "sticky",
  );
  assert.ok(sticky, "sticky positioning is captured for native fixed children");
  assert.equal(deep.out.meta.options.depth, "deep");
  assert.equal(deep.out.meta.options.includeHorizontalScrollables, true);
  assert.equal(deep.out.meta.captureCompleteness.complete, true);

  const horizontalOff = await page.evaluate(async () => {
    const out = await cap.capture(
      document.getElementById("root"),
      new AbortController().signal,
      () => {},
      false,
      {
        depth: "deep",
        deepCapture: true,
        fullPage: true,
        includeScrollable: true,
        nestedScrollables: true,
        includeHorizontalScrollables: false,
        includeVerticalScrollables: true,
        loadLazyContent: true,
        maxScrollExtent: 4000,
        maxScrollItems: 2,
        maxScrollDurationMs: 3000,
      },
    );
    return out;
  });
  const offText = JSON.stringify(horizontalOff);
  assert.ok(
    offText.includes("Item v1"),
    "vertical scrollables remain when horizontal is disabled",
  );
  assert.ok(
    !offText.includes("Slide s1"),
    "horizontal scrollable content outside the current scroll position is excluded when the horizontal axis is disabled",
  );
  assert.equal(
    findLayer(horizontalOff.root, (n) => n.scroll?.horizontal),
    undefined,
  );
  assert.equal(horizontalOff.meta.options.includeHorizontalScrollables, false);
  assert.equal(horizontalOff.meta.captureCompleteness.truncated, true);
  assert.match(
    horizontalOff.warnings.join("\n"),
    /Scroll item budget|scrollable content excluded on disabled axis/,
  );
});

test("regression input: hidden and visible siblings sharing a rectangle keep their own content", async (t) => {
  const browser = await chromium.launch({ channel: "chromium" });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 500, height: 300 } });
  await page.setContent(`<style>body{margin:0;height:1200px}main{height:1100px;position:relative}
    section{position:absolute;top:0;width:480px;height:200px}</style>
    <main><section style="opacity:0">Inactive</section><section>Visible</section></main>`);
  await page.addScriptTag({ content: await compileCapture() });
  const result = await page.evaluate(async () => {
    const capture = await cap.capture(
      document.body,
      new AbortController().signal,
      () => {},
      false,
      { depth: "deep" },
    );
    const text = (n) =>
      n.kind === "text" ? [n.text.value] : n.children.flatMap(text);
    return text(capture.root);
  });
  assert.deepEqual(result, ["Visible"]);
});

test("regression input: recycled rows retain layers, repeated text, styles and content coordinates", async (t) => {
  const browser = await chromium.launch({ channel: "chromium" });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.setContent(`<div id="list" style="height:100px;width:200px;overflow:auto">
    <div style="height:600px;position:relative"><div></div><div></div><div></div></div></div>`);
  await page.addScriptTag({ content: await compileCapture() });
  const result = await page.evaluate(async () => {
    const list = document.querySelector("#list");
    function render() {
      const start = Math.min(9, Math.floor(list.scrollTop / 50));
      Array.from(list.firstElementChild.children).forEach((row, i) => {
        const index = start + i;
        row.dataset.index = String(index);
        row.style.cssText =
          "position:absolute;height:50px;width:190px;top:" +
          index * 50 +
          "px;background:rgb(" +
          index +
          ",40,60)";
        row.textContent = index % 2 ? "Repeated" : "Index " + index;
      });
    }
    list.addEventListener("scroll", render);
    render();
    const capture = await cap.capture(
      list,
      new AbortController().signal,
      () => {},
      false,
      { depth: "deep" },
    );
    return {
      root: capture.root,
      scroll: list.scrollTop,
      mounted: list.firstElementChild.childElementCount,
    };
  });
  assert.equal(result.scroll, 0);
  assert.equal(result.mounted, 3);
  assert.equal(result.root.scroll.traversal.retained, 12);
  const rows = result.root.children[0].children;
  assert.equal(rows.length, 12);
  rows.forEach((row, i) => {
    assert.equal(row.box.y, i * 50);
    assert.equal(Math.round(row.paint.r * 255), i);
    assert.equal(row.children[0].text.value, i % 2 ? "Repeated" : "Index " + i);
  });
});

test("regression input: nested pin distance changes each ancestor once and respects anchored overlays", async () => {
  const { normalizePinSpacers, reconcileScrollTree } = await compilePlugin(
    'export * from "./shared/scroll-geometry";',
  );
  const box = (h) => ({ x: 0, y: 0, w: 300, h });
  const pin = frame("pin", box(100), [], { pinSpacerRemoved: 250 });
  const wrapper = frame("wrapper", box(450), [pin]);
  const next = frame("next", { ...box(50), y: 490 });
  const overlay = frame("overlay", { ...box(100), y: 515 }, [], {
    positioning: "absolute",
  });
  const root = frame("root", box(600), [wrapper, next, overlay], {
    scroll: {
      width: 300,
      height: 600,
      totalHeight: 600,
      vertical: true,
      x: 0,
      y: 0,
    },
  });
  normalizePinSpacers(root, true);
  reconcileScrollTree(root, true);
  assert.deepEqual(
    [
      wrapper.box.h,
      next.box.y,
      overlay.box.y,
      root.box.h,
      root.scroll.height,
      root.scroll.totalHeight,
    ],
    [200, 240, 515, 350, 350, 350],
  );
});

test("plugin render creates native scroll frames with fixed children and observed prototype reactions", async () => {
  const recorder = plugin();
  globalThis.figma = recorder.figma;
  const { render } = await compilePlugin(
    'export { render } from "./plugin/render";',
  );

  const scroller = (scrollX) =>
    frame(
      "Vertical scroller",
      { x: 0, y: 0, w: 320, h: 200 },
      [
        frame("Fixed nav", { x: 40, y: 0, w: 320, h: 32 }, [], {
          positioning: "fixed",
          paint: grey,
        }),
        text("Scroll item", { x: 0, y: 60, w: 200, h: 20 }, "Scrollable item"),
      ],
      {
        clip: true,
        positioning: "relative",
        scroll: {
          x: scrollX,
          y: 0,
          width: 640,
          height: 800,
          totalWidth: 640,
          totalHeight: 800,
          horizontal: false,
          vertical: true,
          overflowY: "auto",
          traversal: {
            steps: 1,
            discovered: 2,
            durationMs: 10,
            restored: true,
          },
        },
      },
    );

  const base = frame("Page", { x: 0, y: 0, w: 320, h: 200 }, [
    scroller(24),
    frame("Open menu", { x: 20, y: 20, w: 80, h: 30 }, [], { role: "action" }),
  ]);
  const hovered = frame("Page", { x: 0, y: 0, w: 320, h: 200 }, [
    scroller(120),
    frame("Open menu", { x: 20, y: 20, w: 80, h: 30 }, [], { role: "action" }),
  ]);
  const capture = {
    version: 1,
    warnings: [],
    assets: [],
    root: base,
    meta: {
      viewport: { width: 320, height: 200 },
      scope: "full",
      options: { depth: "deep", deepCapture: true },
    },
    variants: [
      {
        label: "Default",
        viewport: { width: 320, height: 200 },
        root: base,
        kind: "viewport",
        baseVariant: 0,
      },
      {
        label: "Hover · Menu",
        viewport: { width: 320, height: 200 },
        root: hovered,
        kind: "interaction",
        baseVariant: 0,
        state: "hover",
        observed: true,
      },
    ],
    interactions: [
      {
        variant: 1,
        fromVariant: 0,
        layerPath: [1],
        trigger: "ON_HOVER",
        action: "NAVIGATE",
        state: "hover",
        label: "Hover menu",
        observed: true,
      },
    ],
  };
  const result = await render(capture, true, () => {}, {
    preserveScroll: true,
    generatePrototype: true,
    wrapFullPageViewport: false,
  });
  const defaultRoot = result.roots[0];
  const scrollerNode = defaultRoot.children.find(
    (n) => n.name === "Vertical scroller",
  );
  assert.ok(scrollerNode, "scroll frame imported");
  assert.equal(scrollerNode.overflowDirection, "VERTICAL");
  assert.equal(scrollerNode.numberOfFixedChildren, 1);
  const content = scrollerNode.children.find(
    (n) => n.name === "Vertical scroller · Scroll content",
  );
  assert.ok(content, "inner content frame created");
  assert.equal(content.width, 640);
  assert.equal(content.height, 800);
  const fixed = scrollerNode.children.find((n) => n.name === "Fixed nav");
  assert.ok(fixed, "fixed child kept outside scroll content");
  assert.equal(
    Math.round(fixed.x),
    16,
    "fixed child offset corrected for stored scroll offset",
  );

  const stateRoot = result.roots[1];
  const frozenScroller = stateRoot.children.find(
    (n) => n.name === "Vertical scroller",
  );
  assert.ok(frozenScroller, "interaction state frame imported");
  assert.equal(frozenScroller.scroll, undefined);
  assert.equal(
    frozenScroller.overflowDirection,
    undefined,
    "frozen state snapshot has no native overflow",
  );
  assert.equal(
    Math.round(frozenScroller.children.find((n) => n.name === "Scroll item").x),
    -120,
    "frozen scrolled state starts showing content at the captured scroll offset",
  );
  const actionNode = defaultRoot.children.find((n) => n.name === "Open menu");
  assert.ok(
    actionNode.reactions?.length,
    "observed interaction reaction created",
  );
  assert.equal(actionNode.reactions[0].trigger.type, "ON_HOVER");
  assert.equal(actionNode.reactions[0].actions[0].destinationId, stateRoot.id);
  assert.match(result.summary, /observed interaction reaction created/);
  assert.equal(result.report.interactions.requested, 1);
  assert.equal(result.report.interactions.created, 1);
});

test("observed selection states become a native component set with variants, CHANGE_TO reactions, and a Present preview", async () => {
  const recorder = plugin();
  globalThis.figma = recorder.figma;
  recorder.figma.createComponent = () => {
    const node = recorder.figma.createFrame();
    node.type = "COMPONENT";
    node.createInstance = () => {
      const instance = recorder.figma.createFrame();
      instance.type = "INSTANCE";
      return instance;
    };
    return node;
  };
  recorder.figma.combineAsVariants = (nodes, parent) => {
    const set = recorder.figma.createFrame();
    set.type = "COMPONENT_SET";
    set.name = "Variants";
    set.width = 400;
    set.height = 200;
    parent.appendChild(set);
    for (const node of nodes) set.appendChild(node);
    return set;
  };
  const { render } = await compilePlugin(
    'export { render } from "./plugin/render";',
  );

  const card = (expanded) =>
    frame("Accordion card", { x: 0, y: 0, w: 240, h: expanded ? 120 : 60 }, [
      frame(
        "Toggle",
        { x: 0, y: 0, w: 240, h: 40 },
        [
          text(
            "Title",
            { x: 8, y: 8, w: 180, h: 20 },
            expanded ? "Close details" : "Open details",
          ),
        ],
        { role: "action" },
      ),
      ...(expanded
        ? [text("Details", { x: 8, y: 48, w: 200, h: 18 }, "Expanded details")]
        : []),
    ]);
  const defaultRoot = card(false);
  const expandedRoot = card(true);
  const capture = {
    version: 1,
    warnings: [],
    assets: [],
    root: defaultRoot,
    meta: {
      viewport: { width: 240, height: 120 },
      scope: "selection",
      options: { depth: "deep", deepCapture: true },
    },
    variants: [
      {
        label: "Default",
        viewport: { width: 240, height: 120 },
        root: defaultRoot,
        kind: "viewport",
        baseVariant: 0,
      },
      {
        label: "Expanded · Details",
        viewport: { width: 240, height: 120 },
        root: expandedRoot,
        kind: "interaction",
        baseVariant: 0,
        state: "expanded",
        observed: true,
      },
    ],
    interactions: [
      {
        variant: 1,
        fromVariant: 0,
        layerPath: [0],
        trigger: "ON_CLICK",
        action: "NAVIGATE",
        state: "expanded",
        label: "Click Details → Expanded",
        observed: true,
      },
      {
        variant: 0,
        fromVariant: 1,
        layerPath: [0],
        trigger: "ON_CLICK",
        action: "NAVIGATE",
        state: "default",
        label: "Click Details → Default",
        observed: true,
      },
    ],
  };
  const result = await render(capture, true, () => {}, {
    preserveScroll: true,
    generatePrototype: true,
  });
  const set = result.roots.find((n) => n.type === "COMPONENT_SET");
  assert.ok(set, "native component set created");
  assert.equal(set.children.length, 2);
  const names = set.children.map((n) => n.name).sort();
  assert.deepEqual(names, ["State=Default", "State=expanded"]);
  assert.match(result.summary, /observed variant/);
  const defaultVariant = set.children.find((n) => n.name === "State=Default");
  const expandedVariant = set.children.find((n) => n.name === "State=expanded");
  const toggle = defaultVariant.children.find((n) => n.name === "Toggle");
  assert.equal(toggle.reactions?.[0]?.actions?.[0]?.navigation, "CHANGE_TO");
  assert.equal(
    toggle.reactions?.[0]?.actions?.[0]?.destinationId,
    expandedVariant.id,
  );
  const expandedToggle = expandedVariant.children.find(
    (n) => n.name === "Toggle",
  );
  assert.equal(
    expandedToggle.reactions?.[0]?.actions?.[0]?.navigation,
    "CHANGE_TO",
  );
  assert.equal(
    expandedToggle.reactions?.[0]?.actions?.[0]?.destinationId,
    defaultVariant.id,
  );
  assert.equal(result.report.interactions.requested, 2);
  assert.equal(result.report.interactions.created, 2);
  const preview = result.roots.find((n) => n.name.includes("State preview"));
  assert.ok(
    preview,
    "Present preview frame exists for the interactive component instance",
  );
  assert.ok(preview.children.some((n) => n.type === "INSTANCE"));
});
