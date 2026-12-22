import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { build } from "esbuild";

async function compileModule(source) {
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
}

async function compileMainScript({ minify = false } = {}) {
  const result = await build({
    entryPoints: ["plugin/main.ts"],
    bundle: true,
    format: "iife",
    target: "es2017",
    minify,
    legalComments: "none",
    write: false,
  });
  return result.outputFiles[0].text;
}

function makeMockFigma({ maxModes = Infinity, supportsRenameMode = true } = {}) {
  const nodes = [];
  const messages = [];
  const images = [];
  const paintStyles = [];
  const textStyles = [];
  const effectStyles = [];
  const collections = [];
  let undoCommits = 0;
  let zoomedTo = [];

  function make(type) {
    const n = {
      type,
      id: "n" + (nodes.length + 1),
      name: type,
      children: [],
      parent: null,
      x: 0,
      y: 0,
      width: 100,
      height: 40,
      opacity: 1,
      fills: [],
      strokes: [],
      strokeWeight: 0,
      effects: [],
      layoutMode: "NONE",
      layoutPositioning: "AUTO",
      layoutSizingHorizontal: "FIXED",
      layoutSizingVertical: "FIXED",
      paddingTop: 0,
      paddingRight: 0,
      paddingBottom: 0,
      paddingLeft: 0,
      itemSpacing: 0,
      topLeftRadius: 0,
      topRightRadius: 0,
      bottomLeftRadius: 0,
      bottomRightRadius: 0,
      cornerRadius: 0,
      clipsContent: false,
      removed: false,
      boundVariables: {},
      reactions: [],
      async setReactionsAsync(r) {
        this.reactions = r;
      },
      setBoundVariable(field, variable) {
        this.boundVariables[field] = variable;
      },
      _pluginData: {},
      setPluginData(k, v) {
        this._pluginData[k] = String(v);
      },
      getPluginData(k) {
        return this._pluginData[k] ?? "";
      },
      resize(w, h) {
        this.width = w;
        this.height = h;
      },
      appendChild(child) {
        this.insertChild(this.children.length, child);
      },
      insertChild(idx, child) {
        if (child.removed) throw Error("Cannot reparent removed node");
        const old = child.parent?.children;
        if (old?.includes(child)) old.splice(old.indexOf(child), 1);
        else {
          const pi = figma.currentPage.children.indexOf(child);
          if (pi >= 0) figma.currentPage.children.splice(pi, 1);
        }
        child.parent = this;
        this.children.splice(idx, 0, child);
      },
      remove() {
        this.removed = true;
        if (this.parent) {
          const i = this.parent.children.indexOf(this);
          if (i >= 0) this.parent.children.splice(i, 1);
        } else {
          const pi = figma.currentPage.children.indexOf(this);
          if (pi >= 0) figma.currentPage.children.splice(pi, 1);
        }
        for (const c of [...this.children]) c.remove();
      },
      clone() {
        return cloneNode(this, this.type);
      },
      async setFillStyleIdAsync(id) {
        this.fillStyleId = id;
      },
      async setTextStyleIdAsync(id) {
        this.textStyleId = id;
      },
      async setEffectStyleIdAsync(id) {
        this.effectStyleId = id;
      },
    };
    nodes.push(n);
    return n;
  }

  function cloneNode(src, typeOverride) {
    const copy = make(typeOverride ?? src.type);
    Object.assign(copy, {
      name: src.name,
      x: src.x,
      y: src.y,
      width: src.width,
      height: src.height,
      opacity: src.opacity,
      fills: structuredClone(src.fills),
      strokes: structuredClone(src.strokes),
      strokeWeight: src.strokeWeight,
      effects: structuredClone(src.effects),
      layoutMode: src.layoutMode,
      layoutPositioning: src.layoutPositioning,
      layoutSizingHorizontal: src.layoutSizingHorizontal,
      layoutSizingVertical: src.layoutSizingVertical,
      paddingTop: src.paddingTop,
      paddingRight: src.paddingRight,
      paddingBottom: src.paddingBottom,
      paddingLeft: src.paddingLeft,
      itemSpacing: src.itemSpacing,
      topLeftRadius: src.topLeftRadius,
      topRightRadius: src.topRightRadius,
      bottomLeftRadius: src.bottomLeftRadius,
      bottomRightRadius: src.bottomRightRadius,
      cornerRadius: src.cornerRadius,
      clipsContent: src.clipsContent,
      characters: src.characters,
      fontName: src.fontName,
      fontSize: src.fontSize,
      lineHeight: src.lineHeight,
      textAutoResize: src.textAutoResize,
      variant: src.variant,
    });
    copy.children = [];
    for (const c of src.children) copy.appendChild(cloneNode(c));
    return copy;
  }

  function makeCollection(name) {
    const modes = [{ modeId: "mode:0", name: "Mode 1" }];
    const col = {
      id: "col" + (collections.length + 1),
      name,
      modes,
      get defaultModeId() {
        return modes[0].modeId;
      },
      vars: [],
      addMode(modeName) {
        if (modes.length >= maxModes) {
          throw Error("Your plan is limited to " + maxModes + " mode(s)");
        }
        const m = { modeId: "mode:" + modes.length, name: modeName };
        modes.push(m);
        return m.modeId;
      },
      renameMode: supportsRenameMode
        ? (modeId, newName) => {
            const target = modes.find((m) => m.modeId === modeId);
            if (!target) throw Error("Mode not found");
            target.name = newName;
          }
        : undefined,
    };
    collections.push(col);
    return col;
  }

  const figma = {
    mixed: Symbol("mixed"),
    currentPage: {
      id: "page1",
      type: "PAGE",
      selection: [],
      children: [],
      appendChild(child) {
        const old = child.parent?.children;
        if (old?.includes(child)) old.splice(old.indexOf(child), 1);
        else {
          const pi = figma.currentPage.children.indexOf(child);
          if (pi >= 0) figma.currentPage.children.splice(pi, 1);
        }
        child.parent = figma.currentPage;
        figma.currentPage.children.push(child);
      },
    },
    viewport: {
      center: { x: 400, y: 300 },
      scrollAndZoomIntoView(items) {
        zoomedTo = items;
      },
    },
    createFrame() {
      const n = make("FRAME");
      figma.currentPage.appendChild(n);
      return n;
    },
    createNodeFromSvg(svg) {
      if (!svg.includes("<svg")) throw Error("Invalid SVG");
      const n = make("FRAME");
      n.svg = svg;
      return n;
    },
    createRectangle: () => make("RECTANGLE"),
    createText: () => make("TEXT"),
    createComponent() {
      const n = make("COMPONENT");
      figma.currentPage.appendChild(n);
      return n;
    },
    combineAsVariants(items, parent) {
      const set = make("COMPONENT_SET");
      set.name = "ComponentSet";
      for (const item of items) set.appendChild(item);
      if (parent?.appendChild) parent.appendChild(set);
      return set;
    },
    createComponentFromNode(node) {
      node.type = "COMPONENT";
      node.createInstance = () => {
        const inst = cloneNode(node, "INSTANCE");
        // Allow variant property setter in multi-variant test
        let variantVal = node.variant;
        Object.defineProperty(inst, "variant", {
          configurable: true,
          enumerable: true,
          get: () => variantVal,
          set: (v) => {
            variantVal = v;
            if (typeof node._onVariantSet === "function") {
              node._onVariantSet(inst, v);
            }
          },
        });
        return inst;
      };
      return node;
    },
    createPaintStyle() {
      const s = { id: "ps" + (paintStyles.length + 1), name: "", paints: [] };
      paintStyles.push(s);
      return s;
    },
    createTextStyle() {
      const s = { id: "ts" + (textStyles.length + 1), name: "" };
      textStyles.push(s);
      return s;
    },
    createEffectStyle() {
      const s = { id: "es" + (effectStyles.length + 1), name: "" };
      effectStyles.push(s);
      return s;
    },
    variables: {
      async getLocalVariableCollectionsAsync() {
        return collections;
      },
      async getLocalVariablesAsync(type) {
        return collections.flatMap((c) =>
          c.vars.filter((v) => !type || v.resolvedType === type),
        );
      },
      createVariableCollection: makeCollection,
      createVariable(name, col, resolvedType) {
        const v = {
          id: "v" + (col.vars.length + 1),
          name,
          resolvedType,
          variableCollectionId: col.id,
          valuesByMode: {},
          setValueForMode(m, val) {
            this.valuesByMode[m] = val;
          },
        };
        col.vars.push(v);
        return v;
      },
      setBoundVariableForPaint(paint, field, variable) {
        return {
          ...paint,
          boundVariables: { [field]: { type: "VARIABLE_ALIAS", id: variable.id } },
        };
      },
    },
    showUI() {},
    ui: { postMessage: (m) => messages.push(m) },
    commitUndo() {
      undoCommits++;
    },
    base64Decode: (data) => Buffer.from(data, "base64"),
    createImage(bytes) {
      images.push(bytes);
      return { hash: "img" + images.length };
    },
    async loadFontAsync() {},
  };

  return {
    figma,
    nodes,
    messages,
    paintStyles,
    collections,
    make,
    getUndoCommits: () => undoCommits,
    getZoomedTo: () => zoomedTo,
  };
}

function solidFill(r, g, b, a = 1) {
  return { type: "SOLID", color: { r, g, b }, opacity: a };
}

test("Bug 2 & 3: applyDesignSystem renames Mode 1, guards 1-mode plans, preserves legacy cssTokens, and binds COMPONENT", async () => {
  const ds = await compileModule(
    'export { applyDesignSystem } from "./plugin/design-system";',
  );

  // 1-mode Starter plan with light + dark tokens and legacy cssTokens
  {
    const mock = makeMockFigma({ maxModes: 1 });
    globalThis.figma = mock.figma;
    const comp = mock.make("COMPONENT");
    comp.name = "Card";
    comp.paddingTop = 16;
    comp.topLeftRadius = 8;
    comp.fills = [solidFill(0, 102 / 255, 255 / 255, 1)];
    mock.figma.currentPage.appendChild(comp);

    const warnings = new Set();
    const res = await ds.applyDesignSystem([comp], warnings, {
      cssTokenModes: [
        {
          mode: "light",
          tokens: [
            { name: "--brand-blue", value: "#0066ff", kind: "color" },
            { name: "--space-md", value: "16px", kind: "number" },
          ],
        },
        {
          mode: "dark",
          tokens: [{ name: "--brand-blue", value: "#3388ff", kind: "color" }],
        },
      ],
    });

    assert.equal(mock.collections.length, 1);
    assert.deepEqual(
      mock.collections[0].modes.map((m) => m.name),
      ["Light"],
    );
    assert.ok(res.variablesCreated >= 2, "Variables must still be created on 1-mode plan");
    assert.ok(
      [...warnings].some((w) => /Dark mode skipped/i.test(w)),
      "Should add advisory warning for skipped Dark mode",
    );
    assert.ok(
      ![...warnings].some((w) => /Figma Variables unavailable/i.test(w)),
      "Should not report Variables unavailable on 1-mode plan",
    );
    // Bug 9: COMPONENT should have spacing and radius variables bound
    assert.ok(comp.boundVariables.paddingTop, "COMPONENT paddingTop should be bound");
    assert.ok(comp.boundVariables.topLeftRadius, "COMPONENT topLeftRadius should be bound");
  }

  // Paid plan with light + dark tokens -> ["Light", "Dark"], no "Mode 1"
  {
    const mock = makeMockFigma({ maxModes: 4 });
    globalThis.figma = mock.figma;
    const frame = mock.make("FRAME");
    frame.fills = [solidFill(0, 102 / 255, 255 / 255, 1)];
    mock.figma.currentPage.appendChild(frame);

    const warnings = new Set();
    await ds.applyDesignSystem([frame], warnings, {
      cssTokenModes: [
        { mode: "light", tokens: [{ name: "--brand-blue", value: "#0066ff", kind: "color" }] },
        { mode: "dark", tokens: [{ name: "--brand-blue", value: "#3388ff", kind: "color" }] },
      ],
    });
    assert.deepEqual(
      mock.collections[0].modes.map((m) => m.name),
      ["Light", "Dark"],
    );
    assert.equal(warnings.size, 0);
  }

  // Bug 3: Legacy cssTokens preserve CSS variable/style names
  {
    const mock = makeMockFigma({ maxModes: 4 });
    globalThis.figma = mock.figma;
    const frame = mock.make("FRAME");
    frame.fills = [solidFill(0, 102 / 255, 255 / 255, 1)];
    mock.figma.currentPage.appendChild(frame);

    const warnings = new Set();
    await ds.applyDesignSystem([frame], warnings, {
      cssTokens: [{ name: "--brand-blue", value: "#0066ff", kind: "color" }],
    });
    assert.equal(mock.paintStyles.length, 1);
    assert.match(mock.paintStyles[0].name, /^Token \/ brand-blue/);
    assert.ok(
      mock.collections[0].vars.some((v) => v.name === "css/brand-blue"),
      "Legacy cssTokens should name variable css/brand-blue",
    );
    assert.deepEqual(
      mock.collections[0].modes.map((m) => m.name),
      ["Light"],
      "Light-only legacy tokens should not add Dark mode",
    );
  }
});

test("Bug 1: extractComponentsAcrossRoots checks each variant against its own signature and does not double-count master", async () => {
  const ds = await compileModule(
    'export { extractComponentsAcrossRoots } from "./plugin/design-system";',
  );
  const mock = makeMockFigma();
  globalThis.figma = mock.figma;

  const root = mock.make("FRAME");
  root.name = "Root";
  root.layoutMode = "VERTICAL";
  mock.figma.currentPage.appendChild(root);

  function makeBtn(name, bgColor) {
    const f = mock.make("FRAME");
    f.name = name;
    f.width = 120;
    f.height = 40;
    f.layoutMode = "HORIZONTAL";
    f.fills = [bgColor];
    const t = mock.make("TEXT");
    t.name = "Label";
    t.characters = "Submit";
    t.fontName = { family: "Inter", style: "Regular" };
    t.fontSize = 14;
    t.width = 50;
    t.height = 18;
    t.fills = [solidFill(1, 1, 1, 1)];
    f.appendChild(t);
    root.appendChild(f);
    return f;
  }

  const primary = makeBtn("Button", solidFill(0, 0.4, 1, 1));
  const secondary = makeBtn("Button", solidFill(0, 0.4, 1, 1));
  // Diverge secondary's fill after initial collection so both enter the
  // multi-variant branch inside extractComponentsAcrossRoots (lines 809-905).
  let secondaryReads = 0;
  let secondaryFills = [solidFill(0, 0.4, 1, 1)];
  Object.defineProperty(secondary, "fills", {
    configurable: true,
    enumerable: true,
    get() {
      secondaryReads++;
      if (secondaryReads >= 2) {
        return [solidFill(0.2, 0.2, 0.2, 1)];
      }
      return secondaryFills;
    },
    set(v) {
      secondaryFills = v;
    },
  });
  // Simulate Figma applying a variant fill when variant property changes
  const origCreateComp = mock.figma.createComponentFromNode.bind(mock.figma);
  mock.figma.createComponentFromNode = (node) => {
    const comp = origCreateComp(node);
    const origCreateInstance = comp.createInstance;
    comp.createInstance = () => {
      const inst = origCreateInstance();
      // Give the converted non-master instance its matching secondary fill
      inst.fills = [solidFill(0.2, 0.2, 0.2, 1)];
      return inst;
    };
    return comp;
  };

  const warnings = new Set();
  const res = await ds.extractComponentsAcrossRoots([root], warnings);
  assert.equal(res.componentsCreated, 1);
  assert.equal(res.instancesCreated, 1, "Master component must not be counted as an instance");
  assert.equal(res.variantsCreated, 1);
  assert.equal(warnings.size, 0, "Valid variant matching its own source signature must not fail");
  assert.equal(primary.removed, true);
  assert.equal(secondary.removed, true);
});

test("Bug 4: applyVectorBackdrops handles COMPONENT nodes as well as FRAME nodes", async () => {
  const renderMod = await compileModule(
    'export { render } from "./plugin/render";',
  );
  const mock = makeMockFigma();
  globalThis.figma = mock.figma;

  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="12" viewBox="0 0 40 12"><rect width="40" height="12" fill="#6849ed"/></svg>';
  const clear = { r: 0, g: 0, b: 0, a: 0 };
  const makeCard = (name) => ({
    kind: "frame",
    name,
    box: { x: 0, y: 0, w: 180, h: 48 },
    padding: [8, 8, 8, 8],
    flow: "column",
    opacity: 1,
    paint: { r: 1, g: 1, b: 1, a: 1 },
    radii: [0, 0, 0, 0],
    stroke: { width: 0, color: clear },
    shadows: [],
    clip: false,
    floating: false,
    grow: false,
    background: { svg },
    children: [
      {
        kind: "text",
        name: "Title",
        box: { x: 8, y: 8, w: 164, h: 20 },
        padding: [0, 0, 0, 0],
        flow: "free",
        opacity: 1,
        paint: clear,
        radii: [0, 0, 0, 0],
        stroke: { width: 0, color: clear },
        shadows: [],
        clip: false,
        floating: false,
        grow: false,
        text: {
          value: "Hello",
          family: "Inter",
          size: 14,
          weight: 400,
          color: { r: 0, g: 0, b: 0, a: 1 },
          line: 20,
          align: "left",
          metrics: { sizing: "fixed" },
          runs: [],
        },
        children: [],
      },
    ],
  });

  const data = {
    version: 1,
    meta: { scope: "selection" },
    warnings: [],
    assets: [],
    interactions: [
      {
        label: "Hover",
        trigger: "HOVER",
        action: "CHANGE_TO",
        fromVariant: 0,
        variant: 1,
        layerPath: [],
        observed: true,
      },
    ],
    root: makeCard("State=Default"),
    variants: [
      {
        label: "State=Default",
        kind: "viewport",
        viewport: { width: 180, height: 48 },
        root: makeCard("State=Default"),
      },
      {
        label: "State=Hover",
        kind: "component-state",
        viewport: { width: 180, height: 48 },
        root: makeCard("State=Hover"),
      },
    ],
  };

  const res = await renderMod.render(data, true, () => {});
  const compNodes = mock.nodes.filter((n) => n.type === "COMPONENT");
  assert.ok(compNodes.length >= 2, "Expected COMPONENT nodes for component-state variants");
  for (const compNode of compNodes) {
    const bgVector = compNode.children.find((c) => /Background vector/i.test(c.name));
    assert.ok(bgVector, `COMPONENT ${compNode.name} should retain SVG background vector child`);
  }
  assert.ok(
    !res.report.warnings.some((w) => /non-frame layer kept as pixels/i.test(w)),
    "COMPONENT should not warn as non-frame layer",
  );
});

test("Bug 9: balanceLineRounding handles COMPONENT nodes alongside FRAME", async () => {
  const nl = await compileModule(
    'export { balanceLineRounding } from "./plugin/native-layout";',
  );
  const labelSrc = {
    kind: "text",
    name: "Label",
    box: { x: 8, y: 4, w: 40.2, h: 16 },
    padding: [0, 0, 0, 0],
    flow: "free",
    floating: false,
    clip: false,
    text: { value: "Save", line: 16 },
    children: [],
  };
  const compSrc = {
    kind: "frame",
    name: "Btn",
    box: { x: 0, y: 0, w: 56.2, h: 24 },
    padding: [4, 8, 4, 8],
    flow: "row",
    floating: false,
    clip: false,
    children: [labelSrc],
  };
  const labelNode = {
    type: "TEXT",
    removed: false,
    characters: "Save",
    textAutoResize: "WIDTH_AND_HEIGHT",
    width: 41,
    height: 16,
  };
  const compNode = {
    type: "COMPONENT",
    removed: false,
    layoutSizingHorizontal: "HUG",
    layoutSizingVertical: "HUG",
    paddingRight: 8,
    paddingBottom: 4,
    paddingTop: 4,
    itemSpacing: 0,
    width: 57,
    height: 24,
  };
  const mappings = new Map([
    [labelSrc, { source: labelSrc, node: labelNode, stack: null }],
    [compSrc, { source: compSrc, node: compNode, stack: { axis: "row", main: "start" } }],
  ]);

  nl.balanceLineRounding(mappings);
  assert.ok(compNode.paddingRight < 8, "COMPONENT paddingRight should absorb subpixel rounding");
});

test("Bugs 6, 7, 8: main.ts collision checks, reconstruct-image parity, and import-ds exportable flag", async () => {
  const code = await compileMainScript();
  const mock = makeMockFigma();
  runInNewContext(code, {
    figma: mock.figma,
    __html__: "",
    setTimeout,
    console,
  });

  // Valid minimal PNG header (>= 12 bytes)
  const pngBytes = new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  ]);

  // Bug 6a: Pre-occupy viewport center; import-image must shift x clear with 72px gap
  const blocker = mock.figma.createFrame();
  blocker.name = "Existing";
  blocker.x = 300;
  blocker.y = 200;
  blocker.width = 200;
  blocker.height = 200;

  await mock.figma.ui.onmessage({
    type: "import-image",
    requestId: "img1",
    bytes: pngBytes,
    width: 200,
    height: 200,
    name: "Ref",
  });
  const imgFrame = mock.figma.currentPage.children.find((n) => n.name === "Ref");
  assert.ok(imgFrame);
  assert.equal(imgFrame.x, 572, "import-image should shift past blocker (300+200+72)");
  assert.equal(mock.messages.at(-1).exportable, true);

  // Bug 7: reconstruct-image design-system-only handles undefined root, commits undo, reports importStatus + exportable:false
  const capture = {
    version: 1,
    warnings: [],
    assets: [],
    root: {
      kind: "frame",
      name: "Screen",
      box: { x: 0, y: 0, w: 300, h: 100 },
      padding: [0, 0, 0, 0],
      flow: "column",
      opacity: 1,
      paint: { r: 1, g: 1, b: 1, a: 1 },
      radii: [0, 0, 0, 0],
      stroke: { width: 0, color: { r: 0, g: 0, b: 0, a: 0 } },
      shadows: [],
      clip: false,
      floating: false,
      grow: false,
      children: [],
    },
  };
  const commitsBefore = mock.getUndoCommits();
  await mock.figma.ui.onmessage({
    type: "reconstruct-image",
    requestId: "rec-ds",
    mode: "design-system-only",
    capture,
    width: 300,
    height: 100,
    extractDesignSystem: true,
  });
  const recDsReply = mock.messages.at(-1);
  assert.equal(recDsReply.done, true);
  assert.equal(recDsReply.exportable, false);
  assert.equal(typeof recDsReply.importStatus, "string");
  assert.ok(mock.getUndoCommits() > commitsBefore);

  // Bug 7b: reconstruct-image normal mode selects/zooms created root and sets exportable:true
  await mock.figma.ui.onmessage({
    type: "reconstruct-image",
    requestId: "rec-normal",
    mode: "smart-auto-layout",
    capture,
    width: 300,
    height: 100,
  });
  const recReply = mock.messages.at(-1);
  assert.equal(recReply.done, true);
  assert.equal(recReply.exportable, true);
  assert.equal(typeof recReply.importStatus, "string");
  assert.equal(mock.figma.currentPage.selection.length, 1);
  assert.equal(mock.getZoomedTo().length, 1);

  // Bug 6b: placeAfter shifts clear of occupied frame sitting immediately right of previous
  const prevRoot = mock.figma.currentPage.selection[0];
  const rightBlocker = mock.figma.createFrame();
  rightBlocker.name = "RightBlocker";
  rightBlocker.x = Math.round(prevRoot.x + prevRoot.width + 72);
  rightBlocker.y = Math.round(prevRoot.y);
  rightBlocker.width = 180;
  rightBlocker.height = 100;

  await mock.figma.ui.onmessage({
    type: "import",
    requestId: "imp-after",
    raw: "TO-FIGMA/1 " + JSON.stringify(capture),
    mode: "smart",
    placeAfter: true,
    confirmed: true,
  });
  const placed = mock.figma.currentPage.selection[0];
  assert.equal(
    placed.x,
    Math.ceil(rightBlocker.x + rightBlocker.width + 72),
    "placeAfter should skip past rightBlocker with 72px gap",
  );

  // Bug 8: import-ds sets exportable: false
  await mock.figma.ui.onmessage({
    type: "import-ds",
    requestId: "ds1",
    raw: "TO-FIGMA/1 " + JSON.stringify(capture),
    options: { designSystem: true, components: false },
    confirmed: true,
  });
  const dsReply = mock.messages.at(-1);
  assert.equal(dsReply.done, true);
  assert.equal(dsReply.exportable, false);
});

test("Bugs 5, 8, 9: plugin/ui.html staging, export visibility, and polish checks", () => {
  const html = readFileSync("plugin/ui.html", "utf8");

  // Bug 5: No auto-submitImageFile in file change, drop, or paste handlers
  assert.equal(
    (html.match(/submitImageFile\(/g) || []).length,
    2,
    "submitImageFile should only appear at its declaration and inside reconstructBtn.onclick",
  );
  assert.match(html, /if \(mode === "image-only"\)\s*\{\s*await submitImageFile\(file\);\s*return;\s*\}/);

  // Bug 8: save.hidden respects exportable !== false and import-ds
  assert.match(html, /pm\.exportable !== false/);
  assert.match(html, /pendingImport\?\.type !== "import-ds"/);

  // Bug 9a: aria-label on #img-file
  assert.match(html, /id="img-file"[^>]*aria-label="Choose image reference file"/);

  // Bug 9b: Open bundle file button in #panel-ds wired to #bundle-file
  assert.match(html, /id="ds-bundle-open"[^>]*>Open bundle file<\/button>/);
  assert.match(html, /dsBundleOpen\.onclick\s*=\s*\(\)\s*=>\s*bundleFile\.click\(\)/);

  // Bug 9c: Clear All neutral status copy
  assert.match(html, /"Select at least one viewport"/);

  // Bug 9d: syncPageViewportOption disables/unchecks #opt-page-viewport when generatePrototype is false
  assert.match(html, /function syncPageViewportOption\(\)/);
  assert.match(html, /optPageViewport\.disabled = !enabled/);
  assert.match(html, /optPrototype\.addEventListener\("change", syncPageViewportOption\)/);
});

test("SES rule: edited plugin files contain no forbidden import( or import. text", async () => {
  const code = await compileMainScript({ minify: true });
  assert.equal(/import\s*\(/.test(code), false, "Minified bundle contains import(");
  assert.equal(/import\./.test(code), false, "Minified bundle contains import.");
  for (const file of [
    "plugin/design-system.ts",
    "plugin/render.ts",
    "plugin/native-layout.ts",
    "plugin/main.ts",
  ]) {
    const src = readFileSync(file, "utf8");
    assert.equal(/import\s*\(/.test(src), false, `${file} contains import(`);
    assert.equal(/import\./.test(src), false, `${file} contains import.`);
  }
});
