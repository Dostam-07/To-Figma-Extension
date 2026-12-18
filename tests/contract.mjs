import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

// A call recorder, deliberately without an implementation of Figma's typesetter.
// Frames can simulate a failed reflow to exercise the geometry guard.
export function plugin({ rejectFonts = false, drift = false, availableFonts = ["Inter"] } = {}) {
  const nodes = [],
    messages = [],
    images = [],
    paintStyles = [],
    textStyles = [],
    effectStyles = [],
    collections = [];
  function make(type) {
    const n = {
      type,
      id: "rec" + (nodes.length + 1),
      children: [],
      parent: null,
      reactions: [],
      async setReactionsAsync(reactions) {
        this.reactions = reactions;
      },
      layoutMode: "NONE",
      get gridRowSizes() { return this._gridRows ??= Array.from({ length: this.gridRowCount }, () => ({})); },
      get gridColumnSizes() { return this._gridColumns ??= Array.from({ length: this.gridColumnCount }, () => ({})); },
      appendChildAt(child, row, column) {
        this.appendChild(child);
        child.gridRowAnchorIndex = row;
        child.gridColumnAnchorIndex = column;
      },
      get layoutSizingHorizontal(){return this._x??"FIXED"},
      set layoutSizingHorizontal(value){
       if(this.type==="TEXT"&&(!this.parent||this.parent.layoutMode==="NONE"))throw Error("Text outside Auto Layout")
       this._x=value
      },
      get layoutSizingVertical(){return this._y??"FIXED"},
      set layoutSizingVertical(value){
       if(this.type==="TEXT"&&(!this.parent||this.parent.layoutMode==="NONE"))throw Error("Text outside Auto Layout")
       this._y=value
      },
      lockAspectRatio() {
        this.locked = true;
      },
      setRangeHyperlink(start, end, link) {
        (this.links ??= []).push({ start, end, link });
      },
      setRangeFontName(start, end, font) {
        (this.rangeFonts ??= []).push({ start, end, font });
      },
      setRangeFontSize() {},
      setRangeLineHeight(start, end, height) {
        (this.rangeLineHeights ??= []).push({ start, end, height });
      },
      setRangeTextCase(start, end, textCase) {
        (this.rangeTextCases ??= []).push({ start, end, textCase });
      },
      setRangeLetterSpacing() {},
      setRangeFills() {},
      setRangeTextDecoration() {},
      removed: false,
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
        [...this.children].forEach((child) => child.remove());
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
      set counterAxisAlignItems(value) {
        if (drift && this.children.length) this.children[0].x += 4;
      },
    };
    nodes.push(n);
    return n;
  }
  function cloneTree(src) {
    const copy = make(src.type === "COMPONENT" ? "INSTANCE" : src.type);
    Object.assign(copy, {
      name: src.name,
      width: src.width,
      height: src.height,
      x: src.x,
      y: src.y,
      fills: src.fills,
      characters: src.characters,
      fontName: src.fontName,
      layoutMode: src.layoutMode,
      layoutSizingHorizontal: src.layoutSizingHorizontal,
      layoutSizingVertical: src.layoutSizingVertical,
    });
    copy.children = [];
    for (const c of src.children) copy.appendChild(cloneTree(c));
    return copy;
  }
  const figma = {
    mixed: Symbol("mixed"),
    currentPage: {
      id: "page",
      type: "PAGE",
      selection: [],
      children: [],
      appendChild(child) {
        const page = figma.currentPage;
        const old = child.parent?.children;
        if (old?.includes(child)) old.splice(old.indexOf(child), 1);
        else {
          const pi = page.children.indexOf(child);
          if (pi >= 0) page.children.splice(pi, 1);
        }
        child.parent = page;
        page.children.push(child);
      },
    },
    viewport: { center: { x: 400, y: 400 }, scrollAndZoomIntoView() {} },
    createFrame: () => {
      const n = make("FRAME");
      figma.currentPage.children.push(n);
      return n;
    },
    createNodeFromSvg: (svg) => {
      if (!svg.includes("<svg")) throw Error("Invalid SVG");
      const n = make("FRAME");
      n.svg = svg;
      return n;
    },
    createRectangle: () => make("RECTANGLE"),
    createText: () => make("TEXT"),
    createComponentFromNode(node) {
      node.type = "COMPONENT";
      node.createInstance = () => cloneTree(node);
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
      const s = { id: "es" + (effectStyles.length + 1), name: "", effects: [] };
      effectStyles.push(s);
      return s;
    },
    variables: {
      async getLocalVariableCollectionsAsync() {
        return collections;
      },
      createVariableCollection(name) {
        const c = { name, defaultModeId: "m1", vars: [] };
        collections.push(c);
        return c;
      },
      createVariable(name, col, type) {
        const v = { id: "v" + (col.vars.length + 1), name, type, values: {}, setValueForMode(m, val) { this.values[m] = val; } };
        col.vars.push(v);
        return v;
      },
      setBoundVariableForPaint(paint, field, variable) {
        return { ...paint, boundVariables: { [field]: { type: "VARIABLE_ALIAS", id: variable.id } } };
      },
    },
    showUI() {},
    ui: { postMessage: (m) => messages.push(m) },
    commitUndo() {},
    base64Decode: (data) => Buffer.from(data, "base64"),
    createImage(bytes) {
      images.push(bytes);
      return { hash: "image" + images.length };
    },
    async loadFontAsync(f) {
      if (rejectFonts || !availableFonts.includes(f.family)) throw Error("No face");
    },
  };
  runInNewContext(readFileSync("dist/plugin/main.js", "utf8"), {
    figma,
    __html__: "",
    setTimeout,
    console,
  });
  return {
    nodes,
    images,
    messages,
    paintStyles,
    textStyles,
    effectStyles,
    collections,
    figma,
    send: (m) => figma.ui.onmessage(m),
  };
}
