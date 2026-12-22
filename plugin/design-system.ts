import type { CaptureMeta, Color } from "../shared/schema";

type BuiltNode = FrameNode | ComponentNode | ComponentSetNode | TextNode | RectangleNode;

export class ImportTransaction {
  readonly nodes: SceneNode[] = [];
  readonly paintStyles: PaintStyle[] = [];
  readonly textStyles: TextStyle[] = [];
  readonly effectStyles: EffectStyle[] = [];
  readonly variables: Variable[] = [];
  readonly createdCollections: VariableCollection[] = [];
  private rolledBack = false;

  rollback() {
    if (this.rolledBack) return;
    this.rolledBack = true;
    for (let i = this.nodes.length - 1; i >= 0; i--) {
      const n = this.nodes[i];
      try {
        if (!n.removed) n.remove();
      } catch {
        /* ignore already removed */
      }
    }
    for (const s of [...this.paintStyles, ...this.textStyles, ...this.effectStyles]) {
      try {
        if (typeof (s as { remove?: () => void }).remove === "function") {
          (s as { remove: () => void }).remove();
        }
      } catch {
        /* ignore host style removal error */
      }
    }
    for (const v of this.variables) {
      try {
        if (typeof (v as { remove?: () => void }).remove === "function") {
          (v as { remove: () => void }).remove();
        }
      } catch {
        /* ignore */
      }
    }
    for (const c of this.createdCollections) {
      try {
        if (typeof (c as { remove?: () => void }).remove === "function") {
          (c as { remove: () => void }).remove();
        }
      } catch {
        /* ignore */
      }
    }
  }
}

function hex({ r, g, b, a }: Color) {
  const byte = (v: number) =>
    Math.round(Math.max(0, Math.min(1, v)) * 255)
      .toString(16)
      .padStart(2, "0")
      .toUpperCase();
  const base = `#${byte(r)}${byte(g)}${byte(b)}`;
  return a < 0.999 ? `${base} (${Math.round(a * 100)}%)` : base;
}

function colorKey(p: SolidPaint) {
  const { r, g, b } = p.color;
  const a = p.opacity ?? 1;
  return JSON.stringify([r,g,b,a]);
}

function cssColorToKey(raw: string): string | null {
  const m = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+%?))?\s*\)$/i.exec(
    raw,
  );
  if (m) {
    const r = Math.round(Number(m[1]));
    const g = Math.round(Number(m[2]));
    const b = Math.round(Number(m[3]));
    let a = 1;
    if (m[4] !== undefined) {
      a = m[4].endsWith("%") ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
    }
    return `${r}-${g}-${b}-${Math.round((Number.isFinite(a) ? a : 1) * 100)}`;
  }
  const h = /^#([0-9a-f]{3,8})$/i.exec(raw.trim());
  if (!h) return null;
  const s = h[1];
  if (s.length === 3 || s.length === 4) {
    const r = parseInt(s[0] + s[0], 16);
    const g = parseInt(s[1] + s[1], 16);
    const b = parseInt(s[2] + s[2], 16);
    const a = s.length === 4 ? parseInt(s[3] + s[3], 16) / 255 : 1;
    return `${r}-${g}-${b}-${Math.round(a * 100)}`;
  }
  if (s.length === 6 || s.length === 8) {
    const r = parseInt(s.slice(0, 2), 16);
    const g = parseInt(s.slice(2, 4), 16);
    const b = parseInt(s.slice(4, 6), 16);
    const a = s.length === 8 ? parseInt(s.slice(6, 8), 16) / 255 : 1;
    return `${r}-${g}-${b}-${Math.round(a * 100)}`;
  }
  return null;
}

export async function applyDesignSystem(
  nodes: BuiltNode[],
  warnings: Set<string>,
  opts: {
    tx?: ImportTransaction;
    cancel?: () => boolean;
    cssTokens?: CaptureMeta["cssTokens"];
    cssTokenModes?: CaptureMeta["cssTokenModes"];
  } = {},
): Promise<{ stylesCreated: number; variablesCreated: number }> {
  let stylesCreated = 0;
  let variablesCreated = 0;
  if (
    typeof figma.createPaintStyle !== "function" ||
    typeof figma.createTextStyle !== "function"
  ) {
    return { stylesCreated, variablesCreated };
  }

  const paintStyles = new Map<string, PaintStyle>();
  const textStyles = new Map<string, TextStyle>();
  const effectStyles = new Map<string, EffectStyle>();

  // Pre-seed existing local styles to avoid duplicates across repeated imports.
  try {
    if (typeof figma.getLocalPaintStylesAsync === "function") {
      for (const s of await figma.getLocalPaintStylesAsync()) {
        if (s.paints.length === 1 && s.paints[0].type === "SOLID") {
          paintStyles.set(colorKey(s.paints[0]), s);
        }
      }
    }
    if (typeof figma.getLocalTextStylesAsync === "function") {
      for (const s of await figma.getLocalTextStylesAsync()) {
        const lh = s.lineHeight.unit === "PIXELS" ? s.lineHeight.value : 0;
        textStyles.set(
          JSON.stringify([s.fontName.family,s.fontName.style,s.fontSize,s.lineHeight,s.letterSpacing]),
          s,
        );
      }
    }
    if (typeof figma.getLocalEffectStylesAsync === "function") {
      for (const s of await figma.getLocalEffectStylesAsync()) {
        effectStyles.set(JSON.stringify(s.effects), s);
      }
    }
  } catch {
    /* Older plugin hosts omit async local style enumeration. */
  }

  // Build token map by mode from cssTokenModes (preferred) or fall back to cssTokens
  const tokensByMode = new Map<"light" | "dark" | "custom", Map<string, { value: string; kind: "color" | "number" | "other" }>>();
  const modesPresent = new Set<"light" | "dark" | "custom">();

  if (opts.cssTokenModes && opts.cssTokenModes.length > 0) {
    for (const entry of opts.cssTokenModes) {
      const modeMap = tokensByMode.get(entry.mode) ?? new Map();
      for (const tok of entry.tokens) {
        modeMap.set(tok.name, { value: tok.value, kind: tok.kind });
      }
      tokensByMode.set(entry.mode, modeMap);
      modesPresent.add(entry.mode);
    }
  } else if (opts.cssTokens && opts.cssTokens.length > 0) {
    // Backward compatibility: treat legacy cssTokens as "light" mode
    const modeMap = new Map<string, { value: string; kind: "color" | "number" | "other" }>();
    for (const tok of opts.cssTokens) {
      modeMap.set(tok.name, { value: tok.value, kind: tok.kind });
    }
    tokensByMode.set("light", modeMap);
    modesPresent.add("light");
  }

  // Index explicit CSS custom property color names (provenance-preserving).
  const cssColorNames = new Map<string, string>();
  for (const modeMap of tokensByMode.values()) {
    for (const [name, tok] of modeMap) {
      if (tok.kind === "color") {
        const k = cssColorToKey(tok.value);
        if (k && !cssColorNames.has(k)) {
          cssColorNames.set(k, name);
        }
      }
    }
  }

  let colorCollection: VariableCollection | undefined;
  const colorVars = new Map<string, Variable>();
  const modeIds = new Map<"light" | "dark" | "custom", string>();
  try {
    if (typeof figma.variables?.createVariableCollection === "function") {
      const existing = await figma.variables.getLocalVariableCollectionsAsync();
      const matched = existing.find((c) => c.name === "To Figma · Tokens");
      if (matched) {
        colorCollection = matched;
      } else {
        colorCollection = figma.variables.createVariableCollection("To Figma · Tokens");
        opts.tx?.createdCollections.push(colorCollection);
      }
      // Ensure modes exist without breaking 1-mode plans or leaving an unused "Mode 1".
      if (colorCollection) {
        const existingModes = new Set(colorCollection.modes.map(m => m.name));
        const needsLight = modesPresent.has("light") || modesPresent.size === 0;
        const needsDark = modesPresent.has("dark");
        const needsCustom = modesPresent.has("custom");

        const defaultMode =
          colorCollection.modes.length === 1 &&
          colorCollection.modes[0].name === "Mode 1"
            ? colorCollection.modes[0]
            : undefined;
        if (defaultMode && typeof colorCollection.renameMode === "function") {
          const primaryName = needsLight
            ? "Light"
            : needsDark
              ? "Dark"
              : "Custom";
          try {
            colorCollection.renameMode(defaultMode.modeId, primaryName);
            existingModes.delete("Mode 1");
            existingModes.add(primaryName);
          } catch {
            // Keep existing default mode name if renameMode is rejected.
          }
        }

        if (needsLight && !existingModes.has("Light")) {
          try {
            colorCollection.addMode("Light");
            existingModes.add("Light");
          } catch {
            warnings.add("Plan mode limit reached; Light mode skipped.");
          }
        }
        if (needsDark && !existingModes.has("Dark")) {
          try {
            colorCollection.addMode("Dark");
            existingModes.add("Dark");
          } catch {
            warnings.add("Plan mode limit reached; Dark mode skipped.");
          }
        }
        if (needsCustom && !existingModes.has("Custom")) {
          try {
            colorCollection.addMode("Custom");
            existingModes.add("Custom");
          } catch {
            warnings.add("Plan mode limit reached; Custom mode skipped.");
          }
        }

        // Map mode names to mode IDs
        for (const mode of colorCollection.modes) {
          if (mode.name === "Light") modeIds.set("light", mode.modeId);
          else if (mode.name === "Dark") modeIds.set("dark", mode.modeId);
          else if (mode.name === "Custom") modeIds.set("custom", mode.modeId);
        }
        // Fallback so single-mode collections remain usable if renaming was unsupported.
        if (modeIds.size === 0 && colorCollection.modes[0]) {
          const primaryKey = needsLight ? "light" : needsDark ? "dark" : "custom";
          modeIds.set(primaryKey, colorCollection.modes[0].modeId);
        }
        if (
          typeof figma.variables.getLocalVariablesAsync === "function"
        ) {
          const existingVars = await figma.variables.getLocalVariablesAsync("COLOR");
          for (const v of existingVars) {
            if (v.variableCollectionId === colorCollection.id) {
              // Use first mode for indexing
              const firstModeId = colorCollection.modes[0]?.modeId;
              if (firstModeId) {
                const val = v.valuesByMode?.[firstModeId] as
                  | RGBA
                  | undefined;
                if (val && typeof val.r === "number") {
                  const k = JSON.stringify([val.r, val.g, val.b, val.a ?? 1]);
                  colorVars.set(k, v);
                }
              }
            }
          }
        }
      }
    }
  } catch (err) {
    warnings.add(
      "Figma Variables unavailable (" +
        (err instanceof Error ? err.message : String(err)) +
        "); used Styles",
    );
  }

  const dimensions = new Map<string, Variable>();
  if (colorCollection && figma.variables?.getLocalVariablesAsync) {
    try {
      for (const v of await figma.variables.getLocalVariablesAsync("FLOAT")) {
        if (v.variableCollectionId === colorCollection.id) {
          // Index by name+value for first mode
          const firstModeId = colorCollection.modes[0]?.modeId;
          if (firstModeId) {
            dimensions.set(v.name + "=" + v.valuesByMode[firstModeId], v);
          }
        }
      }
    } catch {
      warnings.add("Could not inspect existing dimensions.");
    }
  }
  for (let idx = 0; idx < nodes.length; idx++) {
    if (opts.cancel?.()) throw Error("Import cancelled.");
    if (idx > 0 && idx % 40 === 0) {
      await new Promise((r) => setTimeout(r, 0));
      if (opts.cancel?.()) throw Error("Import cancelled.");
    }
    const node = nodes[idx];
    if (node.removed) continue;
    if(colorCollection&&(node.type==="FRAME"||node.type==="COMPONENT")&&typeof node.setBoundVariable==="function"){
      for(const field of ["paddingTop","paddingLeft","paddingRight","paddingBottom","itemSpacing","topLeftRadius","topRightRadius","bottomLeftRadius","bottomRightRadius"] as const){
       const value=node[field]
       if(!Number.isFinite(value)||value<=0)continue
       const kind=field.endsWith("Radius")?"radius":"space"
       // Check all modes for explicit token match - the key IS the token name
       let explicitName: string | undefined;
       for (const modeMap of tokensByMode.values()) {
         const found = Array.from(modeMap.entries()).find(
           ([name, tok]) => tok.kind === "number" && tok.value === value + "px" &&
             (kind === "radius" ? /radius|round/i.test(name) : /gap|space|padding/i.test(name))
         );
         if (found) { explicitName = found[0]; break; }
       }
       const name = explicitName ? "css/" + explicitName.slice(2) : "inferred/" + kind + "/" + value;
       const key = name + "=" + value;
       try {
       let v = dimensions.get(key);
       if (!v) {
        v = figma.variables.createVariable(name, colorCollection, "FLOAT");
        opts.tx?.variables.push(v);
        // Set value for all modes (same value for spacing/radius across themes)
        for (const modeId of modeIds.values()) {
          v.setValueForMode(modeId, value);
        }
        dimensions.set(key, v);
        variablesCreated++;
       }
       node.setBoundVariable(field, v);
       } catch { warnings.add("Could not bind all spacing and radius values."); }
      }
    }

    if ("fills" in node && Array.isArray(node.fills) && node.fills.length === 1) {
      const fill = node.fills[0];
      if (fill.type === "SOLID") {
        const key = colorKey(fill);
        let style = paintStyles.get(key);
        if (!style) {
          try {
            const label = hex({
              r: fill.color.r,
              g: fill.color.g,
              b: fill.color.b,
              a: fill.opacity ?? 1,
            });
            const cssVarName = cssColorNames.get([fill.color.r,fill.color.g,fill.color.b].map(c=>Math.round(c*255)).concat(Math.round((fill.opacity??1)*100)).join("-"));
            style = figma.createPaintStyle();
            style.name = cssVarName
              ? `Token / ${cssVarName.replace(/^--/, "")} (${label})`
              : `Inferred / ${label}`;
            opts.tx?.paintStyles.push(style);

            let paint = fill;
            if (colorCollection && !colorVars.has(key)) {
              try {
                const varName = cssVarName
                  ? `css/${cssVarName.replace(/^--/, "").replace(/[^A-Za-z0-9/_-]/g, "-")}`
                  : `inferred/${label.replace(/[^A-Za-z0-9]/g, "-").toLowerCase()}`;
                const v = figma.variables.createVariable(
                  varName,
                  colorCollection,
                  "COLOR",
                );
                opts.tx?.variables.push(v);
                // Set values for each mode from captured tokens; fall back to the current fill for modes without a token.
                const currentRgba = {
                  r: fill.color.r,
                  g: fill.color.g,
                  b: fill.color.b,
                  a: fill.opacity ?? 1,
                };
                if (modeIds.size > 0) {
                  for (const [mode, modeId] of modeIds) {
                    const modeMap = tokensByMode.get(mode);
                    let modeValue = currentRgba;
                    if (modeMap && cssVarName) {
                      const token = modeMap.get(cssVarName);
                      if (token) {
                        const parsed = cssColorToKey(token.value);
                        if (parsed) {
                          const [r, g, b, aPct] = parsed.split("-").map(Number);
                          modeValue = { r: r / 255, g: g / 255, b: b / 255, a: aPct / 100 };
                        }
                      }
                    }
                    v.setValueForMode(modeId, modeValue);
                  }
                } else {
                  v.setValueForMode(colorCollection.defaultModeId, currentRgba);
                }
                colorVars.set(key, v);
                variablesCreated++;
                paint = figma.variables.setBoundVariableForPaint(
                  fill,
                  "color",
                  v,
                );
              } catch {
                warnings.add("Variable quota or plan limit reached; kept PaintStyle");
              }
            }
            if(paint===fill&&colorVars.has(key))paint=figma.variables.setBoundVariableForPaint(fill,"color",colorVars.get(key)!)
            style.paints = [paint];
            paintStyles.set(key, style);
            stylesCreated++;
          } catch (err) {
            warnings.add(
              "Could not create PaintStyle: " +
                (err instanceof Error ? err.message : String(err)),
            );
          }
        }
        if (style && typeof node.setFillStyleIdAsync === "function") {
          try {
            await node.setFillStyleIdAsync(style.id);
          } catch (err) {
            warnings.add(
              "Could not bind fill style on " +
                node.name +
                ": " +
                (err instanceof Error ? err.message : String(err)),
            );
          }
        }
      }
    }

    if (
      node.type === "TEXT" &&
      node.fontName !== figma.mixed &&
      node.fontSize !== figma.mixed
    ) {
      const fn = node.fontName;
      const fs = node.fontSize;
      const lh =
        node.lineHeight !== figma.mixed && node.lineHeight.unit === "PIXELS"
          ? node.lineHeight.value
          : 0;
      const key = JSON.stringify([fn.family,fn.style,fs,node.lineHeight,node.letterSpacing]);
      let style = textStyles.get(key);
      if (!style) {
        try {
          style = figma.createTextStyle();
          style.name = `Type / ${fn.family} ${fn.style} · ${Math.round(fs)}`;
          await figma.loadFontAsync(fn);
          style.fontName = fn;
          style.fontSize = fs;
          if (node.lineHeight !== figma.mixed) style.lineHeight = node.lineHeight;
          if (node.letterSpacing !== figma.mixed) {
            style.letterSpacing = node.letterSpacing;
          }
          opts.tx?.textStyles.push(style);
          textStyles.set(key, style);
          stylesCreated++;
        } catch (err) {
          warnings.add(
            "Could not create TextStyle: " +
              (err instanceof Error ? err.message : String(err)),
          );
        }
      }
      if (style && typeof node.setTextStyleIdAsync === "function") {
        try {
          await node.setTextStyleIdAsync(style.id);
        } catch (err) {
          warnings.add(
            "Could not bind TextStyle on " +
              node.name +
              ": " +
              (err instanceof Error ? err.message : String(err)),
          );
        }
      }
    }

    if (
      "effects" in node &&
      Array.isArray(node.effects) &&
      node.effects.length > 0 &&
      typeof figma.createEffectStyle === "function"
    ) {
      const key = JSON.stringify(node.effects);
      let style = effectStyles.get(key);
      if (!style) {
        try {
          style = figma.createEffectStyle();
          style.name = `Effect / Elevation ${effectStyles.size + 1}`;
          style.effects = node.effects;
          opts.tx?.effectStyles.push(style);
          effectStyles.set(key, style);
          stylesCreated++;
        } catch (err) {
          warnings.add(
            "Could not create EffectStyle: " +
              (err instanceof Error ? err.message : String(err)),
          );
        }
      }
      if (style && typeof node.setEffectStyleIdAsync === "function") {
        try {
          await node.setEffectStyleIdAsync(style.id);
        } catch {
          /* Ignore unsupported effect style bind in minimal hosts */
        }
      }
    }
  }
  return { stylesCreated, variablesCreated };
}

const appearanceKeys=("width height opacity visible blendMode rotation fills strokes strokeAlign strokeWeight strokeTopWeight strokeRightWeight strokeBottomWeight strokeLeftWeight strokeCap strokeJoin dashPattern effects topLeftRadius topRightRadius bottomRightRadius bottomLeftRadius cornerSmoothing clipsContent overflowDirection layoutMode layoutWrap layoutGrow layoutAlign layoutPositioning layoutSizingHorizontal layoutSizingVertical primaryAxisSizingMode counterAxisSizingMode primaryAxisAlignItems counterAxisAlignItems paddingLeft paddingRight paddingTop paddingBottom itemSpacing counterAxisSpacing minWidth minHeight maxWidth maxHeight constraints strokesIncludedInLayout itemReverseZIndex characters fontName fontSize lineHeight letterSpacing paragraphSpacing paragraphIndent textAlignHorizontal textAlignVertical textAutoResize textCase textDecoration textTruncation maxLines boundVariables fillStyleId strokeStyleId effectStyleId textStyleId").split(" ")

/** Properties that may vary between variants of the same component.
 * These are excluded from the base signature but tracked for variant detection. */
const variantKeys = new Set([
  // State variants
  "opacity", "visible", "fills", "strokes", "effects",
  // Size variants
  "width", "height", "minWidth", "minHeight", "maxWidth", "maxHeight",
  "paddingLeft", "paddingRight", "paddingTop", "paddingBottom",
  "itemSpacing", "counterAxisSpacing",
  // Text variants
  "characters", "fontSize", "fontName", "lineHeight", "letterSpacing",
  "textAlignHorizontal", "textAlignVertical", "textCase", "textDecoration",
  // Layout variants
  "layoutMode", "layoutWrap", "layoutAlign", "layoutPositioning",
  "primaryAxisSizingMode", "counterAxisSizingMode",
  "primaryAxisAlignItems", "counterAxisAlignItems",
]);

/** Keys that define component identity (excluded from variant detection). */
const identityKeys = new Set([
  "type", "name", "children",
  "topLeftRadius", "topRightRadius", "bottomLeftRadius", "bottomRightRadius",
  "cornerSmoothing", "strokeAlign", "strokeWeight", "strokeCap", "strokeJoin",
  "dashPattern", "blendMode", "rotation", "clipsContent",
  "overflowDirection", "layoutGrow", "constraints",
  "strokesIncludedInLayout", "itemReverseZIndex",
  "textAutoResize", "textTruncation", "maxLines", "paragraphSpacing",
  "paragraphIndent", "boundVariables", "fillStyleId", "strokeStyleId",
  "effectStyleId", "textStyleId",
]);

/** True when a node and every ancestor are still attached to a live document tree.
 * Figma can leave cached child references whose backing node was removed with an
 * ancestor; reading geometry from those throws "The node with id ... does not exist". */
export function nodeAlive(node: SceneNode): boolean {
  try {
    if (node.removed) return false;
    let current: BaseNode | null = node;
    let depth = 0;
    while (current && depth++ < 512) {
      if (current.removed) return false;
      if (current.type === "PAGE" || current.type === "DOCUMENT") return true;
      current = current.parent;
    }
    return true;
  } catch {
    return false;
  }
}

/** Viewport-independent visual signature for cross-viewport component matching.
 * Excludes x, y, and any viewport-dependent layout positioning. */
export function visualSignature(node: SceneNode, nested = false): string | null {
  try {
    if (!nodeAlive(node) || !["FRAME", "TEXT", "RECTANGLE", "INSTANCE", "COMPONENT"].includes(node.type)) return null;
    const attrs: Record<string, unknown> = {};
    // Do NOT include x, y positions - they differ across viewports
    // if (nested) { attrs.x = node.x; attrs.y = node.y; }
    for (const key of appearanceKeys) {
      if (!(key in node)) continue;
      const value = (node as unknown as Record<string, unknown>)[key];
      if (typeof value === "symbol") return null;
      attrs[key] = value;
    }
    const children: string[] = [];
    if ("children" in node) {
      for (const c of node.children) {
        const s = visualSignature(c, true);
        if (!s) return null;
        children.push(s);
      }
    }
    return JSON.stringify([node.type === "TEXT" || node.type === "RECTANGLE" ? node.type : "FRAME", node.name, attrs, children]);
  } catch {
    return null;
  }
}

/** Viewport-dependent signature for within-viewport drift detection (includes positions). */
export function visualSignatureWithPosition(node: SceneNode, nested = false): string | null {
  try {
    if (!nodeAlive(node) || !["FRAME", "TEXT", "RECTANGLE", "INSTANCE", "COMPONENT"].includes(node.type)) return null;
    const attrs: Record<string, unknown> = {};
    if (nested) { attrs.x = node.x; attrs.y = node.y; }
    for (const key of appearanceKeys) {
      if (!(key in node)) continue;
      const value = (node as unknown as Record<string, unknown>)[key];
      if (typeof value === "symbol") return null;
      attrs[key] = value;
    }
    const children: string[] = [];
    if ("children" in node) {
      for (const c of node.children) {
        const s = visualSignatureWithPosition(c, true);
        if (!s) return null;
        children.push(s);
      }
    }
    return JSON.stringify([node.type === "TEXT" || node.type === "RECTANGLE" ? node.type : "FRAME", node.name, attrs, children]);
  } catch {
    return null;
  }
}

/** Compute variant signature: captures only variant-defining properties for grouping. */
function variantSignature(node: SceneNode, nested = false): string | null {
  try {
    if (!nodeAlive(node) || !["FRAME", "TEXT", "RECTANGLE", "INSTANCE", "COMPONENT"].includes(node.type)) return null;
    const attrs: Record<string, unknown> = {};
    for (const key of appearanceKeys) {
      if (!(key in node)) continue;
      if (!variantKeys.has(key)) continue;
      const value = (node as unknown as Record<string, unknown>)[key];
      if (typeof value === "symbol") return null;
      attrs[key] = value;
    }
    const children: string[] = [];
    if ("children" in node) {
      for (const c of node.children) {
        const s = variantSignature(c, true);
        if (!s) return null;
        children.push(s);
      }
    }
    return JSON.stringify([node.type === "TEXT" || node.type === "RECTANGLE" ? node.type : "FRAME", node.name, attrs, children]);
  } catch {
    return null;
  }
}

/** Compute identity signature: only identity-defining properties. */
function identitySignature(node: SceneNode, nested = false): string | null {
  try {
    if (!nodeAlive(node) || !["FRAME", "TEXT", "RECTANGLE", "INSTANCE", "COMPONENT"].includes(node.type)) return null;
    const attrs: Record<string, unknown> = {};
    for (const key of appearanceKeys) {
      if (!(key in node)) continue;
      if (!identityKeys.has(key)) continue;
      const value = (node as unknown as Record<string, unknown>)[key];
      if (typeof value === "symbol") return null;
      attrs[key] = value;
    }
    const children: string[] = [];
    if ("children" in node) {
      for (const c of node.children) {
        const s = identitySignature(c, true);
        if (!s) return null;
        children.push(s);
      }
    }
    return JSON.stringify([node.type === "TEXT" || node.type === "RECTANGLE" ? node.type : "FRAME", node.name, attrs, children]);
  } catch {
    return null;
  }
}

/** Extract components across multiple roots (viewports), consolidating duplicates
 * using viewport-independent visual signatures. Creates Figma component variants for
 * frames that share identity but differ in variant properties (state, size, text). */
export async function extractComponentsAcrossRoots(
  roots: FrameNode[],
  warnings: Set<string>,
  opts: { tx?: ImportTransaction; cancel?: () => boolean;
    onReplace?: (before: FrameNode, after: ComponentNode | InstanceNode) => void } = {},
): Promise<{
  componentsCreated: number;
  instancesCreated: number;
  variantsCreated: number;
}> {
  if (typeof figma.createComponentFromNode !== "function") {
    return { componentsCreated: 0, instancesCreated: 0, variantsCreated: 0 };
  }
  let componentsCreated = 0;
  let instancesCreated = 0;
  let variantsCreated = 0;
  const groups = new Map<string, FrameNode[]>();

  function collect(frame: FrameNode) {
    if (!nodeAlive(frame)) return;
    let children: readonly SceneNode[];
    try {
      children = frame.children;
    } catch {
      return;
    }
    for (const child of [...children]) {
      if (child.type !== "FRAME" || !nodeAlive(child)) continue;
      collect(child as FrameNode);
      if (!nodeAlive(child)) continue;
      let childCount = 0;
      try {
        childCount = (child as FrameNode).children.length;
      } catch {
        continue;
      }
      if (
        childCount >= 1 &&
        !child.name.endsWith("· Scroll content") &&
        !["div", "section", "main"].includes(child.name.toLowerCase())
      ) {
        const sig = visualSignature(child); // viewport-independent (identity only)
        if (sig) {
          const list = groups.get(sig) ?? [];
          list.push(child);
          groups.set(sig, list);
        }
      }
    }
  }
  for (const root of roots) collect(root);

  let step = 0;
  for (const list of groups.values()) {
    if (opts.cancel?.()) throw Error("Import cancelled.");
    if (++step % 20 === 0) {
      await new Promise((r) => setTimeout(r, 0));
      if (opts.cancel?.()) throw Error("Import cancelled.");
    }
    const active = list.filter((n) => nodeAlive(n) && n.parent);
    if (active.length < 2) continue;

    // Group by identity signature (structural similarity)
    const identityGroups = new Map<string, FrameNode[]>();
    for (const node of active) {
      const idSig = identitySignature(node);
      if (!idSig) continue;
      const group = identityGroups.get(idSig) ?? [];
      group.push(node);
      identityGroups.set(idSig, group);
    }

    // For each identity group, check for variants
    for (const [idSig, identityGroupRaw] of identityGroups) {
      const identityGroup = identityGroupRaw.filter((n) => nodeAlive(n));
      if (identityGroup.length < 2) continue;

      // Sub-group by variant signature
      const variantGroups = new Map<string, FrameNode[]>();
      for (const node of identityGroup) {
        const varSig = variantSignature(node);
        if (!varSig) continue;
        const group = variantGroups.get(varSig) ?? [];
        group.push(node);
        variantGroups.set(varSig, group);
      }

      // If only one variant, fall back to simple deduplication
      if (variantGroups.size === 1) {
        const [master, ...duplicates] = identityGroup;
        const expected = visualSignature(master);
        if (!expected || duplicates.some(n => !nodeAlive(n) || visualSignature(n) !== expected)) continue;
        const parent = nodeAlive(master) ? master.parent : null;
        if (!parent) continue;
        try {
          if (parent.children.indexOf(master) < 0) continue;
        } catch {
          continue;
        }
        const created: SceneNode[] = [];
        try {
          const sample = master.clone();
          created.push(sample);
          opts.tx?.nodes.push(sample);
          const comp = figma.createComponentFromNode(sample);
          created.push(comp);
          opts.tx?.nodes.push(comp);
          const staged: [FrameNode, ComponentNode | InstanceNode][] = [[master, comp]];
          for (const dup of duplicates) {
            if (opts.cancel?.()) throw Error("Import cancelled.");
            const inst = comp.createInstance();
            created.push(inst);
            opts.tx?.nodes.push(inst);
            inst.name = dup.name;
            staged.push([dup, inst]);
          }
          for (const [src, dst] of staged) {
            if (!nodeAlive(src)) throw Error("Source node was replaced");
            const p = src.parent!;
            const index = p.children.indexOf(src);
            if (index < 0) throw Error("Source node was detached");
            p.insertChild(index, dst);
            dst.layoutPositioning = src.layoutPositioning;
            dst.layoutSizingHorizontal = src.layoutSizingHorizontal;
            dst.layoutSizingVertical = src.layoutSizingVertical;
            if (!("layoutMode" in p) || p.layoutMode === "NONE" || src.layoutPositioning === "ABSOLUTE") {
              dst.x = src.x;
              dst.y = src.y;
            }
            if (visualSignature(dst) !== expected) throw Error("Appearance changed during conversion");
          }
          for (const [src, dst] of staged) {
            opts.onReplace?.(src, dst);
            if (nodeAlive(src)) src.remove();
          }
          instancesCreated += duplicates.length;
          componentsCreated++;
        } catch (err) {
          for (const node of created.reverse()) if (!node.removed) node.remove();
          if (opts.cancel?.()) throw err;
          warnings.add(
            "Skipped component extraction on " +
              master.name +
              ": " +
              (err instanceof Error ? err.message : String(err)),
          );
        }
        continue;
      }

      // Multiple variants detected - create component with variant properties
      const variantEntries = Array.from(variantGroups.entries());
      const [firstVarSig, firstVariantGroup] = variantEntries[0];
      const master = firstVariantGroup[0];
      const masterExpected = visualSignature(master);
      if (!masterExpected || !nodeAlive(master)) continue;
      const parent = master.parent;
      if (!parent) continue;
      try {
        if (parent.children.indexOf(master) < 0) continue;
      } catch {
        continue;
      }

      const created: SceneNode[] = [];
      try {
        // Create master component from first variant
        const sample = master.clone();
        created.push(sample);
        opts.tx?.nodes.push(sample);
        const comp = figma.createComponentFromNode(sample);
        created.push(comp);
        opts.tx?.nodes.push(comp);

        // Determine variant property names from variant signatures
        const variantProps = new Map<string, Set<string>>(); // propertyName -> set of values
        for (const [varSig, group] of variantEntries) {
          // Parse variant signature to extract property differences
          try {
            const parsed = JSON.parse(varSig);
            if (Array.isArray(parsed) && parsed.length >= 3) {
              const attrs = parsed[2] as Record<string, unknown>;
              for (const [key, value] of Object.entries(attrs)) {
                if (!variantProps.has(key)) variantProps.set(key, new Set());
                variantProps.get(key)!.add(String(value));
              }
            }
          } catch {
            // Ignore parsing errors
          }
        }

        const staged: [FrameNode, ComponentNode | InstanceNode, string][] = [
          [master, comp, masterExpected],
        ];

        // For each other variant group, create instances with variant properties
        for (const [varSig, group] of variantEntries.slice(1)) {
          for (const dup of group) {
            if (opts.cancel?.()) throw Error("Import cancelled.");
            if (!nodeAlive(dup)) throw Error("Source node was replaced");
            const dupExpected = visualSignature(dup);
            if (!dupExpected) throw Error("Could not capture variant signature");
            const inst = comp.createInstance();
            created.push(inst);
            opts.tx?.nodes.push(inst);
            inst.name = dup.name;

            // Set variant property values based on this variant's signature
            try {
              const parsed = JSON.parse(varSig);
              if (Array.isArray(parsed) && parsed.length >= 3) {
                const attrs = parsed[2] as Record<string, unknown>;
                for (const [key, value] of Object.entries(attrs)) {
                  try {
                    (inst as any)[key] = value;
                  } catch {
                    // Ignore property set errors
                  }
                }
              }
            } catch {
              // Ignore
            }

            staged.push([dup, inst, dupExpected]);
          }
        }

        // Replace all duplicates with instances
        for (const [src, dst, expectedSig] of staged) {
          if (!nodeAlive(src)) throw Error("Source node was replaced");
          const p = src.parent!;
          const index = p.children.indexOf(src);
          if (index < 0) throw Error("Source node was detached");
          p.insertChild(index, dst);
          dst.layoutPositioning = src.layoutPositioning;
          dst.layoutSizingHorizontal = src.layoutSizingHorizontal;
          dst.layoutSizingVertical = src.layoutSizingVertical;
          if (!("layoutMode" in p) || p.layoutMode === "NONE" || src.layoutPositioning === "ABSOLUTE") {
            dst.x = src.x;
            dst.y = src.y;
          }
          if (visualSignature(dst) !== expectedSig) throw Error("Appearance changed during conversion");
        }
        for (const [src, dst] of staged) {
          opts.onReplace?.(src, dst);
          if (nodeAlive(src)) src.remove();
        }
        instancesCreated += staged.length - 1;
        componentsCreated++;
        variantsCreated += variantEntries.length - 1; // additional variants beyond base
      } catch (err) {
        for (const node of created.reverse()) if (!node.removed) node.remove();
        if (opts.cancel?.()) throw err;
        warnings.add(
          "Skipped component extraction on " +
            master.name +
            ": " +
            (err instanceof Error ? err.message : String(err)),
        );
      }
    }
  }
  return { componentsCreated, instancesCreated, variantsCreated };
}
