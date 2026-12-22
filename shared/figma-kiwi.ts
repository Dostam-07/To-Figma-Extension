import { composeClipboardHtml, encodeFigmaData } from "@figit/fig-kiwi";
import { sha1 } from "@noble/hashes/sha1";
import { inferStack, prepareDocumentFlow, type Stack } from "./layout";
import { conicTransform, gradientsInPaintOrder, radialTransform } from "./gradient";
import { prepareVisibleViewport } from "./visible-viewport";
import { semanticLayerName } from "./naming";
import type { Capture, Color, Gradient, Layer } from "./schema";
import { sizing, type Sizing } from "./sizing";
import { preferredFontStyle } from "./fonts";

export interface FigmaClipboardResult {
  figBytes: Uint8Array;
  base64: string;
  html: string;
  stats: {
    nodes: number;
    frames: number;
    texts: number;
    rectangles: number;
    images: number;
    autoLayouts: number;
    complexSvgs: number;
    rasterizedSvgs: number;
    skippedTransparentTexts: number;
  };
  requestedFonts: string[];
  warnings: string[];
}

type KiwiGuid = { sessionID: number; localID: number };

const EPS = 0.01;
const BLOB_SESSION_ID = 1;

function decodeBase64(b64: string): Uint8Array {
  const clean = b64.includes(",") ? b64.slice(b64.indexOf(",") + 1) : b64;
  const bin = atob(clean);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function posKey(index: number): string {
  // Strictly ascending ASCII tokens starting with Figma's '!' convention.
  return "!" + String(index).padStart(6, "0");
}

function mapFontFamily(raw: string, fontMode: "original" | "arial" = "original"): string {
  if (fontMode === "arial") return "Arial";
  const parts = raw
    .split(",")
    .map((p) => p.replace(/['"]/g, "").trim())
    .filter(Boolean);
  let generic = "Arial";
  for (const clean of parts) {
    if (/^(sans-serif|ui-sans-serif|system-ui|-apple-system|BlinkMacSystemFont)$/i.test(clean)) {
      generic = "Arial";
      continue;
    }
    if (/^(monospace|ui-monospace)$/i.test(clean)) {
      generic = "Roboto Mono";
      continue;
    }
    if (/^(serif|ui-serif)$/i.test(clean)) {
      generic = "Georgia";
      continue;
    }
    if (/^(cursive|fantasy)$/i.test(clean)) continue;
    return clean;
  }
  return generic;
}

function arialFace(weight: number, italic?: boolean): { style: string; postscript: string } {
  const bold = (Number.isFinite(weight) ? weight : 400) >= 600;
  if (bold) {
    return italic
      ? { style: "Bold Italic", postscript: "Arial-BoldItalicMT" }
      : { style: "Bold", postscript: "Arial-BoldMT" };
  }
  return italic
    ? { style: "Italic", postscript: "Arial-ItalicMT" }
    : { style: "Regular", postscript: "ArialMT" };
}

/**
 * Figma Desktop resolves clipboard fonts through locally installed faces, so
 * non-local names (including Inter) paste blank without a warning. Arial ships
 * with Windows and macOS and must carry its PostScript name for Figma to find
 * the exact face.
 */
function resolveFontFace(
  weight: number,
  italic: boolean | undefined,
  family: string,
): { style: string; postscript: string } {
  if (family === "Arial") return arialFace(weight, italic);
  return { style: preferredFontStyle(weight, italic, family), postscript: "" };
}

function colorSignature(c: Color | undefined): string {
  if (!c || c.a <= 0.001) return "none";
  return `${Math.round(c.r * 255)},${Math.round(c.g * 255)},${Math.round(c.b * 255)},${Math.round(c.a * 1000)}`;
}

function toKiwiColor(c: Color): { r: number; g: number; b: number; a: number } {
  return {
    r: Math.max(0, Math.min(1, c.r || 0)),
    g: Math.max(0, Math.min(1, c.g || 0)),
    b: Math.max(0, Math.min(1, c.b || 0)),
    a: 1,
  };
}

function solidPaint(c: Color | undefined) {
  if (!c || c.a <= 0.001) return null;
  return {
    type: "SOLID",
    color: toKiwiColor(c),
    opacity: Math.max(0, Math.min(1, c.a)),
    visible: true,
    blendMode: "NORMAL",
  };
}

function gradientPaint(g: Gradient | undefined, width = 1, height = 1) {
  if (!g || !g.stops || g.stops.length < 2) return null;
  const rad = ((g.angle - 90) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const matrix =
    g.type === "conic"
      ? conicTransform(g, width, height)
      : g.type === "radial" && g.radial
        ? radialTransform(g.radial)
        : undefined;
  const type =
    g.type === "conic"
      ? "GRADIENT_ANGULAR"
      : g.type === "radial"
        ? "GRADIENT_RADIAL"
        : "GRADIENT_LINEAR";
  return {
    type,
    opacity: 1,
    visible: true,
    blendMode: "NORMAL",
    stops: g.stops.map((s) => ({
      color: {
        r: Math.max(0, Math.min(1, s.color.r || 0)),
        g: Math.max(0, Math.min(1, s.color.g || 0)),
        b: Math.max(0, Math.min(1, s.color.b || 0)),
        a: Math.max(0, Math.min(1, s.color.a ?? 1)),
      },
      position: Math.max(0, Math.min(1, s.position)),
    })),
    transform: matrix ? {
      m00: matrix[0][0], m01: matrix[0][1], m02: matrix[0][2],
      m10: matrix[1][0], m11: matrix[1][1], m12: matrix[1][2],
    } : {
      m00: cos,
      m01: -sin,
      m02: 0.5 - cos * 0.5 + sin * 0.5,
      m10: sin,
      m11: cos,
      m12: 0.5 - sin * 0.5 - cos * 0.5,
    },
  };
}

function clampFinite(value: number, min = -100000, max = 100000): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(min, Math.min(max, value));
}

function mapStackAlign(value: Stack["main"]): "MIN" | "CENTER" | "MAX" | "SPACE_BETWEEN" {
  switch (value) {
    case "center": return "CENTER";
    case "end": return "MAX";
    case "between": return "SPACE_BETWEEN";
    default: return "MIN";
  }
}

function mapCrossAlign(value: Stack["cross"]): "MIN" | "CENTER" | "MAX" {
  switch (value) {
    case "center": return "CENTER";
    case "end": return "MAX";
    default: return "MIN";
  }
}

function cloneLayerForFlow(node: Layer): Layer {
  return {
    ...node,
    box: { ...node.box },
    padding: [...node.padding] as Layer["padding"],
    radii: [...node.radii] as Layer["radii"],
    children: node.children.map(cloneLayerForFlow),
  };
}

/**
 * A text layer must live inside a native Auto Layout frame. Layered or
 * transformed containers (for example a rotated carousel slide) cannot be a
 * stack themselves, so give any leftover direct text its own tight Auto Layout
 * wrapper at the same measured box. Geometry is unchanged and the parent keeps
 * its source-driven overlay layout.
 */
function wrapLooseText(node: Layer): Layer {
  if (node.kind !== "frame") return node;
  const children = node.children.map(wrapLooseText);
  const planned: Layer = { ...node, children };
  if (inferStack(planned)) return planned;
  const wrapped = children.map((child): Layer => {
    if (child.kind !== "text") return child;
    return {
      kind: "frame",
      name: child.name ? child.name + " · Auto layout" : "Text · Auto layout",
      box: { ...child.box },
      opacity: child.opacity,
      paint: { r: 0, g: 0, b: 0, a: 0 },
      radii: [0, 0, 0, 0],
      stroke: { width: 0, color: { r: 0, g: 0, b: 0, a: 0 } },
      shadows: [],
      clip: false,
      floating: child.floating,
      grow: child.grow,
      ...(child.widthPolicy ? { widthPolicy: child.widthPolicy } : {}),
      ...(child.heightPolicy ? { heightPolicy: child.heightPolicy } : {}),
      ...(child.positioning ? { positioning: child.positioning } : {}),
      flow: "column",
      documentFlow: true,
      padding: [0, 0, 0, 0],
      children: [{ ...child, box: { ...child.box, x: 0, y: 0 }, floating: false }],
    };
  });
  return { ...node, children: wrapped };
}

/**
 * Convert a To Figma `Capture` into a native Figma Kiwi clipboard HTML payload.
 * Preserves Frames, Auto Layout (`HORIZONTAL`/`VERTICAL`), padding/spacing,
 * editable Text nodes, Rectangles, and embedded Image blobs without requiring
 * the companion plugin or local bridge.
 */
export function buildFigmaClipboardPayload(
  capture: Capture,
  options?: {
    svgRasterAssets?: Map<string, string>;
    svgShapes?: Map<string,{type:"RECTANGLE"|"ELLIPSE";color:Color}>;
    fileKey?: string;
    pasteID?: number;
    fontMode?: "original" | "arial";
  },
): FigmaClipboardResult {
  const fontMode = options?.fontMode ?? "original";
  const warnings = new Set<string>();
  const requestedFontSet = new Set<string>();
  const stats = {
    nodes: 0,
    frames: 0,
    texts: 0,
    rectangles: 0,
    images: 0,
    autoLayouts: 0,
    complexSvgs: 0,
    rasterizedSvgs: 0,
    skippedTransparentTexts: 0,
  };

  let nextLocalId = 2;
  const blobs: Array<{ bytes: Uint8Array }> = [];
  const blobCache = new Map<string, { blobIndex: number; hash: Uint8Array }>();

  const registerImageBytes = (base64Data: string) => {
    const existing = blobCache.get(base64Data);
    if (existing) return existing;
    const bytes = decodeBase64(base64Data);
    const hash = sha1(bytes);
    const blobIndex = blobs.length;
    blobs.push({ bytes });
    const entry = { blobIndex, hash };
    blobCache.set(base64Data, entry);
    stats.images += 1;
    return entry;
  };

  const docGuid: KiwiGuid = { sessionID: 0, localID: 0 };
  const canvasGuid: KiwiGuid = { sessionID: 0, localID: 1 };

  const nodeChanges: Array<Record<string, unknown>> = [
    {
      guid: docGuid,
      phase: "CREATED",
      type: "DOCUMENT",
      name: "Document",
    },
    {
      guid: canvasGuid,
      parentIndex: { guid: docGuid, position: posKey(0) },
      phase: "CREATED",
      type: "CANVAS",
      name: capture.meta?.sourceUrl ? `${capture.meta.sourceUrl}` : capture.root.name || "Page 1",
    },
  ];

  const makeImagePaint = (assetIndex: number | undefined, fit?: "cover" | "contain") => {
    if (assetIndex == null) return null;
    const b64 = capture.assets[assetIndex];
    if (!b64) {
      warnings.add(`Missing image asset #${assetIndex}`);
      return null;
    }
    try {
      const { blobIndex, hash } = registerImageBytes(b64);
      return {
        type: "IMAGE",
        opacity: 1,
        visible: true,
        blendMode: "NORMAL",
        image: {
          hash,
          name: `asset-${assetIndex}`,
          dataBlob: blobIndex,
        },
        imageScaleMode: fit === "contain" ? "FIT" : "FILL",
      };
    } catch {
      warnings.add(`Could not decode image asset #${assetIndex}`);
      return null;
    }
  };

  const buildFills = (layer: Layer) => {
    const fills: Array<Record<string, unknown>> = [];
    const base = solidPaint(layer.paint);
    if (base) fills.push(base);
    for (const gradient of gradientsInPaintOrder(layer)) {
      const fill = gradientPaint(gradient, layer.box.w, layer.box.h);
      if (fill) fills.push(fill);
    }
    const imgTarget = layer.kind === "image" ? layer : layer.background;
    if (imgTarget && imgTarget.asset != null) {
      const imgPaint = makeImagePaint(imgTarget.asset, imgTarget.fit);
      if (imgPaint) fills.push(imgPaint);
    }
    return fills;
  };

  const buildStrokesAndRadii = (layer: Layer, nc: Record<string, unknown>) => {
    const borderWidths = layer.borderWidths;
    const maxWeight = borderWidths
      ? Math.max(...borderWidths)
      : layer.stroke.width;
    const strokePaint = solidPaint(layer.stroke.color);
    if (strokePaint && maxWeight > 0) {
      nc.strokePaints = [strokePaint];
      nc.strokeAlign = "INSIDE";
      if (borderWidths && new Set(borderWidths).size > 1) {
        nc.borderStrokeWeightsIndependent = true;
        nc.borderTopWeight = Math.max(0, borderWidths[0]);
        nc.borderRightWeight = Math.max(0, borderWidths[1]);
        nc.borderBottomWeight = Math.max(0, borderWidths[2]);
        nc.borderLeftWeight = Math.max(0, borderWidths[3]);
      } else {
        nc.strokeWeight = Math.max(0, maxWeight);
      }
    }

    const [tl = 0, tr = 0, br = 0, bl = 0] = layer.radii;
    if (tl > EPS && tl === tr && tr === br && br === bl) {
      nc.cornerRadius = tl;
    } else if (tl > EPS || tr > EPS || br > EPS || bl > EPS) {
      nc.rectangleTopLeftCornerRadius = Math.max(0, tl);
      nc.rectangleTopRightCornerRadius = Math.max(0, tr);
      nc.rectangleBottomRightCornerRadius = Math.max(0, br);
      nc.rectangleBottomLeftCornerRadius = Math.max(0, bl);
    }
  };

  const buildEffects = (layer: Layer) => {
    if (!layer.shadows?.length) return undefined;
    return layer.shadows.map((s) => ({
      type: s.inset ? "INNER_SHADOW" : "DROP_SHADOW",
      color: {
        r: Math.max(0, Math.min(1, s.color.r)),
        g: Math.max(0, Math.min(1, s.color.g)),
        b: Math.max(0, Math.min(1, s.color.b)),
        a: Math.max(0, Math.min(1, s.color.a)),
      },
      offset: { x: clampFinite(s.x), y: clampFinite(s.y) },
      radius: Math.max(0, s.blur),
      spread: clampFinite(s.spread),
      visible: true,
      blendMode: "NORMAL",
      showShadowBehindNode: true,
    }));
  };

  const emitNode = (
    layer: Layer,
    parentGuid: KiwiGuid,
    siblingIndex: number,
    parentCtx?: { node: Layer; stack: Stack; size: Sizing },
  ) => {
    const guid: KiwiGuid = { sessionID: BLOB_SESSION_ID, localID: nextLocalId++ };
    const atCanvas =
      parentGuid.sessionID === canvasGuid.sessionID &&
      parentGuid.localID === canvasGuid.localID;
    // Children of a non-stack frame keep their measured offset; only the root
    // frame itself is anchored at the canvas origin.
    const x = parentCtx || !atCanvas ? layer.box.x : 0;
    const y = parentCtx || !atCanvas ? layer.box.y : 0;
    const w = Math.max(1, clampFinite(layer.box.w, 1, 65536));
    const h = Math.max(1, clampFinite(layer.box.h, 1, 65536));

    const stack = layer.kind === "frame" ? inferStack(layer) : null;
    const sizePolicy = sizing(layer, stack, parentCtx);

    const base: Record<string, unknown> = {
      guid,
      parentIndex: { guid: parentGuid, position: posKey(siblingIndex) },
      phase: "CREATED",
      name: semanticLayerName(layer),
      visible: true,
      opacity: Math.max(0, Math.min(1, layer.opacity ?? 1)),
      blendMode: "NORMAL",
      size: { x: w, y: h },
      transform: { m00: 1, m01: 0, m02: clampFinite(x), m10: 0, m11: 1, m12: clampFinite(y) },
      horizontalConstraint: "MIN",
      verticalConstraint: "MIN",
    };

    if (parentCtx) {
      if (layer.floating) {
        base.stackPositioning = "ABSOLUTE";
      } else {
        const isParentHoriz = parentCtx.stack.axis === "row";
        const mainPolicy = isParentHoriz ? sizePolicy.x : sizePolicy.y;
        const crossPolicy = isParentHoriz ? sizePolicy.y : sizePolicy.x;
        if (mainPolicy === "FILL") base.stackChildPrimaryGrow = 1;
        if (crossPolicy === "FILL") base.stackChildAlignSelf = "STRETCH";
      }
    }

    if (layer.kind === "text") {
      const t = layer.text;
      const baseFill = solidPaint(t.color);
      const firstOpaqueRunColor = t.runs?.find((r) => r.color && r.color.a > 0.001)?.color;
      if (!baseFill && !firstOpaqueRunColor) {
        stats.skippedTransparentTexts += 1;
        warnings.add("Skipped transparent text layer");
        return;
      }
      stats.texts += 1;
      stats.nodes += 1;
      const effectiveBaseColor = baseFill ? t.color : firstOpaqueRunColor;
      const fill = baseFill ?? solidPaint(firstOpaqueRunColor);
      const baseFamily = mapFontFamily(t.family, fontMode);
      const baseFace = resolveFontFace(t.weight || 400, t.italic, baseFamily);
      const baseStyle = baseFace.style;
      const baseSize = Math.max(1, Math.min(2000, t.size || 14));
      const baseDecoration = t.decoration ?? "NONE";
      const baseCase = t.textCase ?? "ORIGINAL";
      const baseHref = t.href ?? "";
      if (baseFamily !== "Inter" && baseFamily !== "Arial") requestedFontSet.add(baseFamily);

      const chars = t.value ?? "";
      const textData: Record<string, unknown> = {
        characters: chars,
      };
      if (t.runs && t.runs.length > 0 && chars.length > 0) {
        const characterStyleIDs = new Array<number>(chars.length).fill(0);
        const styleOverrideTable: Array<Record<string, unknown>> = [];
        const overrideIds = new Map<string, number>();
        let nextStyleId = 1;
        const baseColorSig = colorSignature(effectiveBaseColor);

        for (const run of t.runs) {
          const runFamily = mapFontFamily(run.family, fontMode);
          const runFace = resolveFontFace(run.weight || 400, run.italic, runFamily);
          const runStyle = runFace.style;
          const runSize = Math.max(1, Math.min(2000, run.size || baseSize));
          const runColorSig = colorSignature(run.color);
          const runFill = solidPaint(run.color);
          const runDecoration = run.decoration ?? "NONE";
          const runCase = run.textCase ?? "ORIGINAL";
          const runHref = run.href ?? "";

          const ov: Record<string, unknown> = {};
          if (runFamily !== baseFamily || runStyle !== baseStyle) {
            if (runFamily !== "Inter" && runFamily !== "Arial") requestedFontSet.add(runFamily);
            ov.fontName = { family: runFamily, style: runStyle, postscript: runFace.postscript };
          }
          if (Math.abs(runSize - baseSize) > 0.1) {
            ov.fontSize = runSize;
          }
          if (runColorSig !== baseColorSig) {
            ov.fillPaints = runFill ? [runFill] : [];
          }
          if (runDecoration !== baseDecoration) {
            ov.textDecoration = runDecoration;
          }
          if (runCase !== baseCase) {
            ov.textCase = runCase;
          }
          if (runHref && runHref !== baseHref) {
            ov.hyperlink = { url: runHref, openInNewTab: true };
          }
          if (Object.keys(ov).length === 0) continue;

          const key = JSON.stringify(ov);
          let styleID = overrideIds.get(key);
          if (styleID == null) {
            styleID = nextStyleId++;
            overrideIds.set(key, styleID);
            styleOverrideTable.push({ styleID, ...ov });
          }
          const start = Math.max(0, Math.min(chars.length, run.start));
          const end = Math.max(start, Math.min(chars.length, run.end));
          for (let i = start; i < end; i++) {
            characterStyleIDs[i] = styleID;
          }
        }
        if (styleOverrideTable.length > 0) {
          textData.characterStyleIDs = characterStyleIDs;
          textData.styleOverrideTable = styleOverrideTable;
        }
      }

      const nc: Record<string, unknown> = {
        ...base,
        type: "TEXT",
        fontSize: baseSize,
        fontName: {
          family: baseFamily,
          style: baseStyle,
          postscript: baseFace.postscript,
        },
        textData,
        textAlignHorizontal: (
          {
            left: "LEFT",
            right: "RIGHT",
            center: "CENTER",
            justify: "JUSTIFIED",
          } as const
        )[t.align ?? "left"],
        textAlignVertical: "TOP",
        textAutoResize:
          sizePolicy.x === "HUG"
            ? "WIDTH_AND_HEIGHT"
            : sizePolicy.y === "HUG"
              ? "HEIGHT"
              : "NONE",
        fillPaints: fill ? [fill] : [],
      };
      if (t.line && t.line > 0) {
        nc.lineHeight = { value: Math.max(1, Math.min(4000, t.line)), units: "PIXELS" };
      }
      if (t.tracking && Math.abs(t.tracking) > EPS) {
        nc.letterSpacing = { value: clampFinite(t.tracking, -200, 200), units: "PIXELS" };
      }
      if (t.textCase) nc.textCase = t.textCase;
      if (t.decoration) nc.textDecoration = t.decoration;
      if (baseHref) nc.hyperlink = { url: baseHref, openInNewTab: true };
      nodeChanges.push(nc);
      return;
    }

    if (layer.kind === "svg") {
      const primitive = options?.svgShapes?.get(layer.svg);
      if (primitive) {
        stats.nodes++;
        if (primitive.type==="RECTANGLE") stats.rectangles++;
        nodeChanges.push({...base,type:primitive.type,fillPaints:[solidPaint(primitive.color)]});
        return;
      }
      const rasterDataUrl = options?.svgRasterAssets?.get(layer.svg);
      if (rasterDataUrl) {
        stats.rectangles += 1;
        stats.rasterizedSvgs += 1;
        stats.nodes += 1;
        const { blobIndex, hash } = registerImageBytes(rasterDataUrl);
        nodeChanges.push({
          ...base,
          type: "RECTANGLE",
          fillPaints: [
            {
              type: "IMAGE",
              opacity: 1,
              visible: true,
              blendMode: "NORMAL",
              image: { hash, name: "svg-icon", dataBlob: blobIndex },
              imageScaleMode: "FIT",
            },
          ],
        });
        warnings.add(`SVG #${guid.localID} rasterized because its geometry or paint is unsupported by Quick Copy. Use Copy to Figma for editable vectors.`);
        return;
      }
      stats.complexSvgs += 1;
      stats.frames += 1;
      stats.nodes += 1;
      warnings.add(`${layer.name || "SVG"} uses vector markup; use Copy to Figma for editable vector paths.`);
      const nc: Record<string, unknown> = {
        ...base,
        type: "FRAME",
        frameMaskDisabled: false,
        fillPaints: buildFills(layer),
      };
      buildStrokesAndRadii(layer, nc);
      nodeChanges.push(nc);
      return;
    }

    if (layer.kind === "image") {
      stats.rectangles += 1;
      stats.nodes += 1;
      const nc: Record<string, unknown> = {
        ...base,
        type: "RECTANGLE",
        fillPaints: buildFills(layer),
      };
      buildStrokesAndRadii(layer, nc);
      const effects = buildEffects(layer);
      if (effects) nc.effects = effects;
      nodeChanges.push(nc);
      return;
    }

    // Container / Frame node (or leaf decorative rectangle)
    const isLeafRect =
      layer.children.length === 0 &&
      !stack &&
      !layer.scroll &&
      !layer.role &&
      !layer.background?.asset &&
      (layer.paint.a > 0 || layer.stroke.width > 0 || !!layer.gradient);
    if (isLeafRect) {
      stats.rectangles += 1;
      stats.nodes += 1;
      const nc: Record<string, unknown> = {
        ...base,
        type: "RECTANGLE",
        fillPaints: buildFills(layer),
      };
      buildStrokesAndRadii(layer, nc);
      const effects = buildEffects(layer);
      if (effects) nc.effects = effects;
      nodeChanges.push(nc);
      return;
    }

    stats.frames += 1;
    stats.nodes += 1;
    const nc: Record<string, unknown> = {
      ...base,
      type: "FRAME",
      frameMaskDisabled: !layer.clip && !layer.scroll,
      fillPaints: buildFills(layer),
    };
    buildStrokesAndRadii(layer, nc);
    const effects = buildEffects(layer);
    if (effects) nc.effects = effects;

    if (layer.scroll) {
      nc.scrollDirection =
        layer.scroll.horizontal && layer.scroll.vertical
          ? "BOTH"
          : layer.scroll.horizontal
            ? "HORIZONTAL"
            : "VERTICAL";
      nc.frameMaskDisabled = false;
    }

    if (stack) {
      stats.autoLayouts += 1;
      const isHoriz = stack.axis === "row";
      nc.stackMode = isHoriz ? "HORIZONTAL" : "VERTICAL";
      nc.stackSpacing = Math.max(0, stack.gap);
      nc.stackVerticalPadding = Math.max(0, layer.padding[0] || 0);
      nc.stackPaddingRight = Math.max(0, layer.padding[1] || 0);
      nc.stackPaddingBottom = Math.max(0, layer.padding[2] || 0);
      nc.stackHorizontalPadding = Math.max(0, layer.padding[3] || 0);
      nc.stackPrimaryAlignItems = mapStackAlign(stack.main);
      nc.stackCounterAlignItems = mapCrossAlign(stack.cross);

      const primaryPolicy = isHoriz ? sizePolicy.x : sizePolicy.y;
      const counterPolicy = isHoriz ? sizePolicy.y : sizePolicy.x;
      nc.stackPrimarySizing = primaryPolicy === "HUG" ? "RESIZE_TO_FIT" : "FIXED";
      nc.stackCounterSizing = counterPolicy === "HUG" ? "RESIZE_TO_FIT" : "FIXED";

      if (stack.wrapGap !== undefined) {
        nc.stackWrap = "WRAP";
        nc.stackCounterSpacing = Math.max(0, stack.wrapGap);
      } else {
        nc.stackWrap = "NO_WRAP";
      }
    }

    nodeChanges.push(nc);

    const nextParentCtx = stack ? { node: layer, stack, size: sizePolicy } : undefined;
    const orderedChildren = stack?.order
      ? (() => {
          const ordered = new Set(stack.order);
          return [...stack.order, ...layer.children.filter((c) => !ordered.has(c))];
        })()
      : layer.children;
    orderedChildren.forEach((child, idx) => {
      emitNode(child, guid, idx, nextParentCtx);
    });
  };

  const source = prepareVisibleViewport(cloneLayerForFlow(capture.root), capture.meta);
  const flowRoot = wrapLooseText(prepareDocumentFlow(source));
  emitNode(flowRoot, canvasGuid, 0);

  const pasteID =
    options?.pasteID ??
    (Math.floor(Math.random() * 900000) + 100000);
  const fileKey = options?.fileKey ?? "TOFIGMA01";

  const message = {
    type: "NODE_CHANGES",
    sessionID: 0,
    ackID: 0,
    pasteID,
    pasteFileKey: fileKey,
    nodeChanges,
    blobs,
  };

  const { figBytes, base64 } = encodeFigmaData(message);
  const html = composeClipboardHtml(base64, {
    dataType: "scene",
    fileKey,
    pasteID,
  });

  return {
    figBytes,
    base64,
    html,
    stats,
    requestedFonts: [...requestedFontSet].sort(),
    warnings: [...warnings],
  };
}
