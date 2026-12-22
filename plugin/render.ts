import { reconcileScrollTree } from "../shared/scroll-geometry";
import { conicTransform, gradientsInPaintOrder, radialTransform } from "../shared/gradient";
import { prepareVisibleViewport } from "../shared/visible-viewport";
import type { Capture, Layer, Color, Gradient, CaptureMeta, CapturedTextStyle } from "../shared/schema";
import { applyResponsiveSizing, measureTypography, type Mapping } from "./responsive";
import { inferGrid, inferStack, prepareDocumentFlow } from "../shared/layout";
import { balanceLineRounding, constructLayouts, repairReflow } from "./native-layout";
import { auditLayout } from "./layout-audit";
import { visibleTextReflow } from "./text-reflow";
import {
  applyDesignSystem,
  extractComponentsAcrossRoots,
  ImportTransaction,
  visualSignatureWithPosition,
} from "./design-system";
import { semanticLayerName } from "../shared/naming";
import { fontStyleCandidates, preferredFontStyle } from "../shared/fonts";

const rgb = ({ r, g, b }: Color) => ({ r, g, b });
const paint = (c: Color): SolidPaint[] =>
  c.a ? [{ type: "SOLID", color: rgb(c), opacity: c.a }] : [];

function gradientPaint(g: Gradient, width = 1, height = 1): GradientPaint {
  const type = g.type ?? "linear";
  if (type === "radial") {
    // Radial gradient in Figma
    return {
      type: "GRADIENT_RADIAL",
      gradientTransform: g.radial ? radialTransform(g.radial) : [
        [1, 0, 0.5],
        [0, 1, 0.5],
      ],
      gradientStops: g.stops.map((s) => ({
        position: s.position,
        color: s.color,
      })),
    };
  }
  if (type === "conic") {
    // Conic gradient - Figma supports via ANGULAR gradient
    return {
      type: "GRADIENT_ANGULAR",
      gradientTransform: conicTransform(g, width, height),
      gradientStops: g.stops.map((s) => ({
        position: s.position,
        color: s.color,
      })),
    };
  }
  // Linear gradient (default)
  const rad = ((g.angle - 90) * Math.PI) / 180;
  const dx = Math.cos(rad);
  const dy = Math.sin(rad);
  const cx = 0.5;
  const cy = 0.5;
  const startX = cx - dx * 0.5;
  const startY = cy - dy * 0.5;
  return {
    type: "GRADIENT_LINEAR",
    gradientTransform: [
      [dx, -dy, startX],
      [dy, dx, startY],
    ],
    gradientStops: g.stops.map((s) => ({
      position: s.position,
      color: s.color,
    })),
  };
}

const MAX_DIM = 32768;
const MIN_DIM = 0.01;
const MAX_COORD = 65536;
const MAX_BLUR = 250;

function clampDim(v: number, warn?: (msg: string) => void) {
  if (!Number.isFinite(v)) return MIN_DIM;
  if (v < MIN_DIM) return MIN_DIM;
  if (v > MAX_DIM) {
    warn?.(`Dimension ${Math.round(v)} px clamped to ${MAX_DIM} px`);
    return MAX_DIM;
  }
  return v;
}
function clampCoord(v: number) {
  return Number.isFinite(v) ? Math.max(-MAX_COORD, Math.min(MAX_COORD, v)) : 0;
}
type Output = FrameNode | ComponentNode | ComponentSetNode | TextNode | RectangleNode;

function decorate(
  n: FrameNode | ComponentNode | RectangleNode,
  d: Layer,
  warn?: (msg: string) => void,
) {
  const fills: Paint[] = [...paint(d.paint)];
  for (const gradient of gradientsInPaintOrder(d)) fills.push(gradientPaint(gradient, d.box.w, d.box.h));
  n.fills = fills;

  const hasStroke =
    d.stroke.width > 0 || (d.borderWidths?.some((w) => w > 0) ?? false);
  n.strokes = hasStroke ? paint(d.stroke.color) : [];
  n.strokeAlign = "INSIDE";
  if (
    d.borderWidths &&
    "strokeTopWeight" in n &&
    typeof n.strokeTopWeight === "number"
  ) {
    const [top, right, bottom, left] = d.borderWidths.map((w) => Math.max(0, w));
    n.strokeTopWeight = top;
    n.strokeRightWeight = right;
    n.strokeBottomWeight = bottom;
    n.strokeLeftWeight = left;
  } else {
    n.strokeWeight = Math.max(0, d.stroke.width);
  }
  if (d.borderStyle === "dashed") n.dashPattern = [6, 4];
  else if (d.borderStyle === "dotted") n.dashPattern = [2, 3];

  const [tl, tr, br, bl] = d.radii.map((r) => Math.max(0, r));
  n.topLeftRadius = tl;
  n.topRightRadius = tr;
  n.bottomRightRadius = br;
  n.bottomLeftRadius = bl;
  n.effects = d.shadows.map((s) => {
    const blur = Math.max(0, Math.min(MAX_BLUR, s.blur));
    if (s.blur > MAX_BLUR) {
      warn?.(`Shadow blur ${s.blur} px clamped to ${MAX_BLUR} px`);
    }
    return {
      type: s.inset ? "INNER_SHADOW" : "DROP_SHADOW",
      visible: true,
      blendMode: "NORMAL",
      color: s.color,
      offset: { x: clampCoord(s.x), y: clampCoord(s.y) },
      radius: blur,
      spread: s.spread,
    };
  });
}

function drift(node: Mapping["node"], d: Layer) {
  return { x: node.x - d.box.x, y: node.y - d.box.y, w: node.width - d.box.w, h: node.height - d.box.h };
}

export type RenderOptions = {
  designSystem?: boolean;
  components?: boolean;
  cancel?: () => boolean;
  selectedViewportIndices?: number[];
  designSystemOnly?: boolean; // import tokens/styles/components without layout frames
  preserveScroll?: boolean;
  generatePrototype?: boolean;
  wrapFullPageViewport?: boolean;
  fallbackFont?: string;
  fontSubstitutions?: Record<string, string>;
};

export type JobState =
  | "pending"
  | "capturing"
  | "processing"
  | "importing"
  | "completed"
  | "partial"
  | "cancelled"
  | "failed";

type MapCounts = {
  provider: string;
  state?: unknown;
  markers: number;
  controls: number;
  popups: number;
  labels: number;
  vectors: number;
  tiles: number;
  surfaces: number;
  other: number;
};

function collectMaps(root: Layer): MapCounts[] {
  const result: MapCounts[] = [];
  const visit = (layer: Layer, current?: MapCounts) => {
    let summary = current;
    if (layer.map?.role === "container") {
      summary = {
        provider: layer.map.provider,
        state: layer.map.state,
        markers: 0,
        controls: 0,
        popups: 0,
        labels: 0,
        vectors: 0,
        tiles: 0,
        surfaces: 0,
        other: 0,
      };
      result.push(summary);
    } else if (summary && layer.map?.role) {
      const role = layer.map.role;
      if (role === "marker") summary.markers++;
      else if (role === "control") summary.controls++;
      else if (role === "popup") summary.popups++;
      else if (role === "label") summary.labels++;
      else if (role === "vector") summary.vectors++;
      else if (role === "tile") summary.tiles++;
      else if (role === "surface") summary.surfaces++;
      else summary.other++;
    }
    for (const child of layer.children) visit(child, summary);
  };
  visit(root);
  return result;
}

function freezeScrollTree(layer: Layer, dx = 0, dy = 0): Layer {
  const shifted =
    dx || dy
      ? { ...layer, box: { ...layer.box, x: layer.box.x + dx, y: layer.box.y + dy } }
      : layer;
  const scroll = shifted.scroll;
  let children = shifted.children.map((child) => freezeScrollTree(child));
  if (scroll && (Math.abs(scroll.x) > 0.5 || Math.abs(scroll.y) > 0.5)) {
    children = shifted.children.map((child) => freezeScrollTree(child, -scroll.x, -scroll.y));
    return { ...shifted, scroll: undefined, clip: true, children };
  }
  if (children.some((child, index) => child !== shifted.children[index])) {
    return { ...shifted, children };
  }
  return shifted;
}

export async function render(
  data: Capture,
  smart: boolean,
  progress: (s: string) => void,
  options: RenderOptions = {},
) {
  const tx = new ImportTransaction();
  const warnings = new Set(data.warnings);
  const fonts = new Map<string, FontName>();
  const images = new Map<number, string>();
  const imageByContent = new Map<string, string>();

  const survivingMade: Output[] = [];
  const survivingMappings = new Map<Layer, Mapping>();
  const viewportMappings: Map<Layer, Mapping>[] = [];
  let activeMade: Output[] = [];
  let activeMappings = new Map<Layer, Mapping>();

  const page = figma.currentPage;
  // Snapshot page siblings before createFrame adds the import to the canvas.
  const occupied = page.children.map(node => node.absoluteBoundingBox ?? {
    x: node.x, y: node.y, width: node.width, height: node.height,
  });
  const scrolls: string[] = [];
  const substitutions: string[] = [];
  const repairedLayouts = new Set<Layer>();
  let vectors = 0,
    maxError = 0,
    stylesCreated = 0,
    variablesCreated = 0,
    componentsCreated = 0,
    instancesCreated = 0;

  async function font(t: CapturedTextStyle & { line?: number }) {
    if (options.cancel?.()) throw Error("Import cancelled.");
    const overridden = options.fontSubstitutions?.[t.family]?.trim();
    const mapped = overridden || t.family;
    const family = /^(ui-sans-serif|system-ui|-apple-system)$/i.test(mapped)
      ? "Segoe UI"
      : mapped;
    const faces = fontStyleCandidates(t.weight, t.italic, t.family);
    const face = faces[0] || preferredFontStyle(t.weight, t.italic, family);
    const requested = t.family + " " + face;
    const userFallback = options.fallbackFont?.trim() || "Inter";
    const key = JSON.stringify([requested, t.localFonts, overridden, userFallback]);
    if (!fonts.has(key)) {
      const localAliases = (t.localFonts ?? []).filter(name => name !== family);
      const candidates: Array<{ family: string; style: string }> = [];
      const seen = new Set<string>();
      const add = (familyName: string, styleName: string) => {
        const id = familyName + "\u0000" + styleName;
        if (!seen.has(id)) {
          seen.add(id);
          candidates.push({ family: familyName, style: styleName });
        }
      };
      for (const styleName of faces) add(family, styleName);
      for (const alias of localAliases) {
        for (const styleName of faces) add(alias, styleName);
      }
      if (userFallback !== "Inter") {
        for (const styleName of fontStyleCandidates(t.weight, t.italic, userFallback)) {
          add(userFallback, styleName);
        }
        add(userFallback, "Regular");
      }
      const fallbackStyles = fontStyleCandidates(t.weight, t.italic, "Inter");
      for (const styleName of fallbackStyles) add("Inter", styleName);
      add("Inter", "Regular");

      for (const candidate of candidates) {
        if (options.cancel?.()) throw Error("Import cancelled.");
        try {
          await figma.loadFontAsync(candidate);
          fonts.set(key, candidate);
          if (candidate.family !== t.family || candidate.style !== face) {
            const sub = requested + " → " + candidate.family + " " + candidate.style;
            warnings.add(sub);
            substitutions.push(sub);
          }
          break;
        } catch {
          /* Try the next available face. */
        }
      }
    }
    if (!fonts.has(key)) throw Error("No usable font for " + requested);
    return fonts.get(key)!;
  }

  /**
   * An element whose CSS background is an SVG arrives with vector markup
   * instead of a raster asset. It is placed as an absolutely positioned first
   * child so Auto Layout ignores it and the element's content stays on top.
   */
  function applyVectorBackdrops(map: Map<Layer, Mapping>, warn: Set<string>) {
    for (const { node, source } of [...map.values()].reverse()) {
      const bg = source.background;
      if (!bg?.svg || node.removed) continue;
      if (node.type !== "FRAME" && node.type !== "COMPONENT") {
        warn.add(source.name + " · SVG background on a non-frame layer kept as pixels");
        continue;
      }
      try {
        const vector = figma.createNodeFromSvg(bg.svg);
        vectors++;
        vector.name = source.name + " · Background vector";
        vector.resize(
          clampDim(source.box.w, (m) => warn.add(source.name + " · " + m)),
          clampDim(source.box.h, (m) => warn.add(source.name + " · " + m)),
        );
        vector.x = 0;
        vector.y = 0;
        if (node.layoutMode !== "NONE") vector.layoutPositioning = "ABSOLUTE";
        node.insertChild(0, vector);
      } catch {
        warn.add(source.name + " · SVG background kept as pixels");
      }
    }
  }

  async function build(d: Layer, parent?: FrameNode | ComponentNode, asComponent = false): Promise<Output> {
    if (options.cancel?.()) throw Error("Import cancelled.");
    if (figma.currentPage.id !== page.id) {
      throw Error("Page changed while importing.");
    }
    if (d.kind === "svg") {
      let n: FrameNode;
      try {
        n = figma.createNodeFromSvg(d.svg);
        vectors++;
      } catch {
        warnings.add(d.name + " · SVG vector fallback to placeholder frame");
        n = figma.createFrame();
        decorate(n, d);
      }
      tx.nodes.push(n);
      activeMade.push(n);
      activeMappings.set(d, { node: n, source: d, stack: null });
      if (parent) parent.appendChild(n);
      const totalCount = survivingMade.length + activeMade.length;
      if (totalCount % 40 === 0) {
        progress(`Building layer ${totalCount}…`);
        await new Promise((resolve) => setTimeout(resolve, 0));
        if (options.cancel?.()) throw Error("Import cancelled.");
      }
      n.opacity = d.opacity;
      n.name = semanticLayerName(d);
      n.resize(
        clampDim(d.box.w, (m) => warnings.add(m)),
        clampDim(d.box.h, (m) => warnings.add(m)),
      );
      n.x = clampCoord(d.box.x);
      n.y = clampCoord(d.box.y);
      return n;
    }

    const n: Output =
      d.kind === "text"
        ? figma.createText()
        : d.kind === "image"
          ? figma.createRectangle()
          : asComponent &&
              typeof figma.createComponent === "function" &&
              typeof figma.combineAsVariants === "function"
            ? figma.createComponent()
            : figma.createFrame();
    tx.nodes.push(n);
    activeMade.push(n);
    const canLayout = n.type === "FRAME" || n.type === "COMPONENT";
    const grid = smart && !options.designSystemOnly && canLayout ? inferGrid(d) ?? undefined : undefined;
    const stack = smart && !options.designSystemOnly && canLayout && !grid ? inferStack(d) : null;
    const mapping: Mapping = {
      node: n, source: d,
      stack,
      grid,
    };
    activeMappings.set(d, mapping);
    if (parent) parent.appendChild(n);

    const totalCount = survivingMade.length + activeMade.length;
    if (totalCount % 40 === 0) {
      progress(`Building layer ${totalCount}…`);
      await new Promise((resolve) => setTimeout(resolve, 0));
      if (options.cancel?.()) throw Error("Import cancelled.");
    }

    n.opacity = d.opacity;
    if (n.type === "TEXT" && d.kind === "text") {
      const t = d.text;
      const baseFont = await font(t);
      const runs = [];
      for (const run of t.runs ?? []) runs.push({ run, face: await font({ ...run, line: run.line ?? t.line }) });
      n.fontName = baseFont;
      n.fontSize = Math.max(1, Math.min(2000, t.size));
      n.lineHeight = {
        unit: "PIXELS",
        value: Math.max(1, Math.min(4000, t.line)),
      };
      n.letterSpacing = { unit: "PIXELS", value: t.tracking };
      n.textAlignHorizontal = (
        {
          left: "LEFT",
          right: "RIGHT",
          center: "CENTER",
          justify: "JUSTIFIED",
        } as const
      )[t.align];
      n.fills = paint(t.color);
      n.characters = t.value;
      if (t.textCase) n.textCase = t.textCase;
      if (t.decoration) n.textDecoration = t.decoration;
      for (const { run, face } of runs) {
        const { start, end } = run;
        const runLine = run.line ?? t.line;
        if (run.href) n.setRangeHyperlink(start, end, { type: "URL", value: run.href });
        if (face.family !== baseFont.family || face.style !== baseFont.style)
          n.setRangeFontName(start, end, face);
        if (run.size !== t.size) n.setRangeFontSize(start, end, Math.max(1, Math.min(2000, run.size)));
        if (runLine !== t.line)
          n.setRangeLineHeight(start, end, { unit: "PIXELS", value: Math.max(1, Math.min(4000, runLine)) });
        if (run.textCase !== t.textCase) n.setRangeTextCase(start, end, run.textCase ?? "ORIGINAL");
        if (run.tracking !== t.tracking)
          n.setRangeLetterSpacing(start, end, { unit: "PIXELS", value: run.tracking });
        if (run.href || JSON.stringify(run.color) !== JSON.stringify(t.color))
          n.setRangeFills(start, end, paint(run.color));
        if (run.href || run.decoration !== t.decoration)
          n.setRangeTextDecoration(start, end, run.decoration ?? "NONE");
      }
      n.textAutoResize = "NONE";
    } else if (n.type !== "TEXT") {
      decorate(n, d, (m) => warnings.add(d.name + " · " + m));
      const image = d.kind === "image" ? d : d.background;
      if (image && image.asset != null) {
        const i = image.asset;
        try {
          if (options.cancel?.()) throw Error("Import cancelled.");
          const b64 = data.assets[i];
          if (!images.has(i)) {
            let hash = imageByContent.get(b64);
            if (!hash) {
              hash = figma.createImage(figma.base64Decode(b64)).hash;
              imageByContent.set(b64, hash);
            }
            images.set(i, hash);
          }
          n.fills = [
            ...(n.fills as Paint[]),
            {
              type: "IMAGE",
              imageHash: images.get(i)!,
              scaleMode: image.fit === "contain" ? "FIT" : "FILL",
            },
          ];
        } catch (err) {
          if (options.cancel?.()) throw err;
          warnings.add(d.name + " · Figma rejected the image");
        }
      }
    }

    n.name = semanticLayerName(d);
    n.resize(
      clampDim(d.box.w, (m) => warnings.add(d.name + " · " + m)),
      clampDim(d.box.h, (m) => warnings.add(d.name + " · " + m)),
    );
    n.x = clampCoord(d.box.x);
    n.y = clampCoord(d.box.y);

    // Store capture fingerprint for re-import sync
    if (d.wrapperScore !== undefined && typeof n.setPluginData === "function") {
      n.setPluginData("to-figma:fingerprint", JSON.stringify({
        v: 1,
        wrapperScore: d.wrapperScore,
        scroll: d.scroll ? {
          virtualized: d.scroll.virtualized,
          totalWidth: d.scroll.totalWidth,
          totalHeight: d.scroll.totalHeight,
          mountedRange: d.scroll.mountedRange,
        } : undefined,
        children: d.children.map(c => ({
          name: c.name,
          kind: c.kind,
          box: c.box,
        })),
      }));
    }

    if (n.type === "FRAME" || n.type === "COMPONENT") {
      n.clipsContent = d.clip;
      let content = n;
      const scrollActive = !!d.scroll && options.preserveScroll !== false;
      if (scrollActive && d.scroll) {
        content = figma.createFrame();
        tx.nodes.push(content);
        activeMade.push(content);
        n.appendChild(content);
        content.name = d.name + " · Scroll content";
        content.fills = [];
        content.clipsContent = false;
        content.resize(
          clampDim(Math.max(d.scroll.width, 1), (m) =>
            warnings.add(d.name + " · " + m),
          ),
          clampDim(Math.max(d.scroll.height, 1), (m) =>
            warnings.add(d.name + " · " + m),
          ),
        );
        content.x = 0;
        content.y = 0;
        n.clipsContent = true;
        if (smart && !options.designSystemOnly) {
          const inner: Layer = {
            ...d, clip: false, scroll: undefined,
            box: { x: 0, y: 0, w: content.width, h: content.height },
          };
          const stack = inferStack(inner);
          if (stack) mapping.inner = { node: content, source: inner, stack };
        }

        // Prototype: link scroll content to parent for native overflow prototype
        if (typeof n.setPluginData === "function") {
          try {
            n.setPluginData("to-figma:prototype", JSON.stringify({
              v: 1,
              scrollDestinationId: content.id,
              trigger: "ON_DRAG",
              scrollBehavior: "INSTANT",
            }));
          } catch {
            // Prototype API may not be available in all environments
          }
        }
      } else if (d.scroll) {
        n.clipsContent = true;
      }
      const fixedSources = scrollActive && d.scroll
        ? d.children.filter((child) => child.positioning === "fixed" || child.positioning === "sticky")
        : [];
      const fixedSet = new Set(fixedSources);
      const fixedNodes: SceneNode[] = [];
      for (const source of fixedSources) {
        if (!d.scroll) continue;
        const adjusted: Layer = {
          ...source,
          box: {
            ...source.box,
            x: source.box.x - d.scroll.x,
            y: source.box.y - d.scroll.y,
          },
        };
        const fixedNode = await build(adjusted, mapping.grid ? undefined : n);
        // Keep the mapping addressable by the original capture layer while
        // measuring drift against the viewport-relative geometry.
        const fixedMapping = activeMappings.get(adjusted);
        if (fixedMapping) {
          activeMappings.delete(adjusted);
          activeMappings.set(source, fixedMapping);
          fixedMapping.source = adjusted;
        }
        fixedNodes.push(fixedNode);
      }
      for (const source of d.children) {
        if (fixedSet.has(source)) continue;
        await build(source, mapping.grid ? undefined : content);
      }
      if (scrollActive && fixedNodes.length) {
        try {
          for (let i = 0; i < fixedNodes.length; i++) {
            const fixedNode = fixedNodes[i];
            if (fixedNode.removed) continue;
            if (typeof n.insertChild === "function") n.insertChild(i, fixedNode);
          }
          const fixedFrame = n as FrameNode & { numberOfFixedChildren?: number };
          fixedFrame.numberOfFixedChildren = fixedNodes.length;
        } catch (error) {
          warnings.add(d.name + " · Fixed or sticky children were not marked fixed: " + String(error).slice(0, 100));
        }
      }
      if (scrollActive && d.scroll) {
        const { horizontal, vertical } = d.scroll;
        n.overflowDirection =
          horizontal && vertical
            ? "BOTH"
            : horizontal
              ? "HORIZONTAL"
              : "VERTICAL";
        scrolls.push(
          `${d.name} (${Math.round(d.box.w)}×${Math.round(d.box.h)} of ${d.scroll.width}×${d.scroll.height})`,
        );
      }

    }
    return n;
  }

  try {
    // Design System Only mode: skip layout building, just extract tokens/styles/components
    if (options.designSystemOnly) {
      progress("Extracting design system from all viewports…");
      const dsVariants =
        data.variants && data.variants.length > 0
          ? data.variants
          : [{ root: data.root, meta: data.meta }];
      const allNodes: Output[] = [];
      for (const variant of dsVariants) {
        const built = await build(variant.root);
        allNodes.push(built);
        survivingMade.push(...activeMade);
        activeMade = [];
        for (const [k, v] of activeMappings) survivingMappings.set(k, v);
        activeMappings = new Map();
      }

      if (options.designSystem) {
        progress("Generating design system tokens & styles…");
        const allCssTokenModes: NonNullable<CaptureMeta["cssTokenModes"]> = [];
        if (data.meta?.cssTokenModes) {
          allCssTokenModes.push(...data.meta.cssTokenModes);
        }
        for (const variant of dsVariants) {
          if (variant.meta?.cssTokenModes) {
            allCssTokenModes.push(...variant.meta.cssTokenModes);
          }
        }
        const ds = await applyDesignSystem(
          survivingMade.filter((n) => !n.removed),
          warnings,
          {
            tx,
            cancel: options.cancel,
            cssTokens: data.meta?.cssTokens,
            cssTokenModes: allCssTokenModes.length > 0 ? allCssTokenModes : undefined,
          },
        );
        stylesCreated = ds.stylesCreated;
        variablesCreated = ds.variablesCreated;
      }

      if (options.components) {
        progress("Extracting reusable components…");
        const frameRoots = survivingMade.filter((n): n is FrameNode => !n.removed && n.type === "FRAME");
        if (frameRoots.length > 0) {
          const byNode = new Map<SceneNode, Mapping>([...survivingMappings.values()].map(mapping => [mapping.node, mapping]));
          function replaceMapping(before: SceneNode, after: SceneNode) {
            const mapping = byNode.get(before);
            if (mapping) {
              mapping.node = after as Mapping["node"];
              byNode.set(after, mapping);
              survivingMappings.set(mapping.source, mapping);
            }
            if ("children" in before && "children" in after)
              before.children.forEach((child, index) => {
                if (after.children[index]) replaceMapping(child, after.children[index]);
              });
          }
          let comp = { componentsCreated: 0, instancesCreated: 0, variantsCreated: 0 };
          try {
            comp = await extractComponentsAcrossRoots(frameRoots, warnings, {
              tx,
              cancel: options.cancel,
              onReplace: replaceMapping,
            });
          } catch (error) {
            if (options.cancel?.()) throw error;
            warnings.add("Component extraction stopped early: " + String(error).slice(0, 160));
          }
          componentsCreated += comp.componentsCreated;
          instancesCreated += comp.instancesCreated;
        }
      }

      // Design System Only: keep only extracted component masters on the page.
      // Screen layout frames are temporary scaffolding and must not be left behind.
      const masters: ComponentNode[] = [];
      if (options.components) {
        const collectTopComponents = (node: SceneNode) => {
          if (node.removed || node.type === "INSTANCE") return;
          if (node.type === "COMPONENT") {
            masters.push(node);
            return;
          }
          if ("children" in node) for (const child of [...node.children]) collectTopComponents(child);
        };
        for (const root of allNodes) collectTopComponents(root);
        let cursorX = 0;
        let cursorY = 0;
        let rowHeight = 0;
        for (const master of masters) {
          try {
            page.appendChild(master);
            const width = master.width;
            const height = master.height;
            if (cursorX > 0 && cursorX + width > 4800) {
              cursorX = 0;
              cursorY += rowHeight + 80;
              rowHeight = 0;
            }
            master.x = cursorX;
            master.y = cursorY;
            cursorX += width + 80;
            rowHeight = Math.max(rowHeight, height);
          } catch {
            warnings.add(master.name + " · Component master could not be kept outside the screen layout");
          }
        }
      }
      for (const root of allNodes) {
        try {
          if (!root.removed) root.remove();
        } catch {
          // Temporary scaffolding may already have been removed with a component conversion.
        }
      }
      const remaining: SceneNode[] = [];
      const countRemaining = (node: SceneNode) => {
        if (node.removed) return;
        remaining.push(node);
        if ("children" in node) for (const child of node.children) countRemaining(child);
      };
      for (const master of masters) countRemaining(master);
      const liveNodes = remaining.filter((n) => !n.removed);
      const liveTexts = liveNodes.filter((n) => n.type === "TEXT").length;

      const summaryParts = [
        stylesCreated ? `${stylesCreated} styles` : "",
        variablesCreated ? `${variablesCreated} variables` : "",
        componentsCreated ? `${componentsCreated} components` : "",
      ].filter(Boolean);
      const summary = [
        summaryParts.join(" · ") || "Design system extracted",
        ...warnings,
      ].join("\n");

      const report = {
        jobState: "completed" as JobState,
        name: "Design System",
        requestedViewports: [],
        viewports: [],
        succeededViewports: [],
        failedViewports: [],
        cancelledViewports: [],
        skippedViewports: [],
        viewport: { width: 0, height: 0 },
        breakpoints: data.meta?.breakpoints ?? [],
        layers: liveNodes.length,
        texts: liveTexts,
        layouts: 0,
        containers: 0,
        coverage: 0,
        vectors: 0,
        stylesCreated,
        variablesCreated,
        componentsCreated,
        instancesCreated,
        assetsUsed: 0,
        assetsTotal: data.assets.length,
        maxError: 0,
        scrolls: [],
        substitutions: [],
        layoutStatus: "validated" as const,
        warnings: [...warnings],
      };
      return { roots: [], summary, report, jobState: "completed" };
    }

    // Filter variants if specific viewport indices are selected. Observed
    // interaction states attached to a selected base viewport stay in the
    // import so prototype reactions keep valid destinations.
    let variantsToImport: typeof data.variants = data.variants;
    if (options.selectedViewportIndices && options.selectedViewportIndices.length > 0) {
      const chosen = [...options.selectedViewportIndices];
      if (data.variants) {
        data.variants.forEach((variant, idx) => {
          const kind = variant.kind;
          if (
            (kind === "interaction" || kind === "component-state" || kind === "map-state") &&
            !chosen.includes(idx) &&
            chosen.includes(variant.baseVariant ?? 0)
          ) {
            chosen.push(idx);
          }
        });
      }
      variantsToImport = chosen
        .map((idx) => data.variants?.[idx])
        .filter((v): v is NonNullable<typeof data.variants>[0] => !!v);
    }
    const selectedIndices = options.selectedViewportIndices ?? [];
    const filteredIndices =
      selectedIndices.length > 0 && data.variants
        ? (() => {
            const chosen = [...selectedIndices];
            data.variants.forEach((variant, idx) => {
              const kind = variant.kind;
              if (
                (kind === "interaction" || kind === "component-state" || kind === "map-state") &&
                !chosen.includes(idx) &&
                chosen.includes(variant.baseVariant ?? 0)
              ) {
                chosen.push(idx);
              }
            });
            return chosen;
          })()
        : [];
    const entries =
      variantsToImport && variantsToImport.length > 0
        ? variantsToImport.map((v, i) => ({
            layer: v.root,
            name:
              v.kind === "interaction" || v.kind === "component-state"
                ? `${v.label} · Observed state (${v.viewport.width}×${v.viewport.height})`
                : `${v.label} (${v.viewport.width}×${v.viewport.height})`,
            vpTag: `${v.viewport.width}×${v.viewport.height}`,
            variantIndex: filteredIndices.length > 0 ? filteredIndices[i] : i,
            kind: v.kind,
            viewport: v.viewport,
            meta: v.meta,
          }))
        : [
            {
              layer: data.root,
              name: data.root.name,
              meta: data.meta,
              vpTag: `${data.meta?.viewport?.width ?? Math.round(data.root.box.w)}×${data.meta?.viewport?.height ?? Math.round(data.root.box.h)}`,
              variantIndex: 0,
              kind: "viewport" as const,
              viewport: data.meta?.viewport ?? { width: Math.round(data.root.box.w), height: Math.round(data.root.box.h) },
            },
          ];

    const componentStates =
      data.meta?.scope === "selection" &&
      entries.length > 1 &&
      entries.every((entry, index) => index === 0 || entry.kind === "interaction" || entry.kind === "component-state") &&
      entries.every((entry) => entry.layer.kind === "frame") &&
      (data.interactions ?? []).some((interaction) => interaction.observed) &&
      typeof figma.createComponent === "function" &&
      typeof figma.combineAsVariants === "function";
    const requestedViewports = entries.map((e) => e.vpTag);
    const succeededViewports: string[] = [];
    const failedViewports: string[] = [];
    const cancelledViewports: string[] = [];
    const skippedViewports: string[] = [];
    const roots: Output[] = [];
    const entryRoots = new Map<(typeof entries)[number], Output>();
    const entryMappings = new Map<
      (typeof entries)[number],
      Map<Layer, Mapping>
    >();
    const entryPreparedLayers = new Map<(typeof entries)[number], Layer>();

    for (let idx = 0; idx < entries.length; idx++) {
      const entry = entries[idx];
      if (idx > 0) {
        progress(`Importing ${entry.name} (${idx + 1}/${entries.length})…`);
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
      if (options.cancel?.()) {
        cancelledViewports.push(entry.vpTag);
        for (let k = idx + 1; k < entries.length; k++) {
          skippedViewports.push(entries[k].vpTag);
        }
        if (roots.length === 0) throw Error("Import cancelled.");
        warnings.add(
          `Import cancelled after ${roots.length} of ${entries.length} viewports`,
        );
        break;
      }

      activeMade = [];
      activeMappings = new Map();
      try {
        let sourceLayer = prepareVisibleViewport(entry.layer, entry.meta);
        const viewportForRoot = entry.viewport ?? data.meta?.viewport;
        const fullDocument = data.meta?.scope === "full" && (!entry.kind || entry.kind === "viewport");
        reconcileScrollTree(sourceLayer,fullDocument);
        if (fullDocument && (!options.wrapFullPageViewport || options.preserveScroll === false)) {
          sourceLayer = {...sourceLayer, scroll:undefined};
        }
        const deepRoot = data.meta?.options?.depth === "deep" || data.meta?.options?.deepCapture === true;
        if (entry.kind === "interaction" || entry.kind === "component-state") {
          const rootScroll = sourceLayer.scroll;
          if (
            deepRoot &&
            rootScroll &&
            rootScroll.vertical &&
            viewportForRoot &&
            sourceLayer.box.h > viewportForRoot.height + 1 &&
            sourceLayer.box.w <= viewportForRoot.width + 2 &&
            sourceLayer.box.h >= rootScroll.height - 2
          ) {
            // Full-page observed state: snapshot the viewport at the observed
            // scroll position so the state frame matches what the user saw.
            const frozenRoot: Layer = {
              ...sourceLayer,
              box: {
                ...sourceLayer.box,
                w: viewportForRoot.width,
                h: viewportForRoot.height,
              },
              scroll: undefined,
              clip: true,
              children: sourceLayer.children.map((child) =>
                freezeScrollTree(child, -(rootScroll.x || 0), -(rootScroll.y || 0)),
              ),
            };
            sourceLayer = frozenRoot;
            entry.layer = frozenRoot;
          } else {
            const frozen = freezeScrollTree(sourceLayer);
            if (frozen !== sourceLayer) {
              sourceLayer = frozen;
              entry.layer = frozen;
            }
          }
        }
        let rootScrollWrapped = false;
        if (
          deepRoot &&
          options.wrapFullPageViewport === true &&
          fullDocument &&
          options.preserveScroll !== false &&
          viewportForRoot &&
          !options.designSystemOnly &&
          sourceLayer.scroll &&
          ((sourceLayer.scroll.vertical && sourceLayer.box.h > viewportForRoot.height + 1) ||
           (sourceLayer.scroll.horizontal && sourceLayer.box.w > viewportForRoot.width + 1))
        ) {
          // Full-page deep capture: prepare the document flow first so inner
          // children receive Auto Layout wrappers, then wrap the document in
          // a fixed-size viewport frame with native scrolling.
          const preparedDoc = smart
            ? prepareDocumentFlow({ ...sourceLayer, scroll: undefined })
            : sourceLayer;
          const viewportHeight = Math.max(1, Math.min(preparedDoc.box.h, viewportForRoot.height));
          sourceLayer = {
            ...preparedDoc,
            box: { x: 0, y: 0, w: viewportForRoot.width, h: viewportHeight },
            clip: true,
            scroll: {
              ...sourceLayer.scroll,
              width: sourceLayer.scroll.horizontal
                ? Math.max(sourceLayer.scroll.width, preparedDoc.box.w)
                : preparedDoc.box.w,
              height: Math.max(preparedDoc.box.h, sourceLayer.scroll.height),
              vertical: sourceLayer.scroll.vertical && preparedDoc.box.h > viewportHeight,
            },
          };
          rootScrollWrapped = true;
        }
        const source = smart && !rootScrollWrapped ? prepareDocumentFlow(sourceLayer) : sourceLayer;
        entryPreparedLayers.set(entry, source);
        const pending = [source];
        while (pending.length) {
          const layer = pending.pop()!;
          if (layer.kind === "text") {
            await font(layer.text);
            for (const run of layer.text.runs ?? []) await font({ ...run, line: run.line ?? layer.text.line });
          }
          pending.push(...layer.children);
        }
        const builtRoot = await build(source, undefined, componentStates);
        builtRoot.name =
          entry.name === entry.layer.name ? semanticLayerName(entry.layer) : entry.name;
        measureTypography(activeMappings, source, smart);
        if (smart) {
          constructLayouts(activeMappings, warnings);
          applyResponsiveSizing(activeMappings, source);
          for (const repaired of repairReflow(activeMappings)) repairedLayouts.add(repaired);
        }
        applyVectorBackdrops(activeMappings, warnings);
        // Commit completed viewport nodes and mappings only after full viewport succeeds.
        for (const item of activeMade) survivingMade.push(item);
        for (const [k, v] of activeMappings) survivingMappings.set(k, v);
        viewportMappings.push(activeMappings);
        roots.push(builtRoot);
        entryRoots.set(entry, builtRoot);
        entryMappings.set(entry, activeMappings);
        succeededViewports.push(entry.vpTag);
      } catch (err) {
        const wasCancelled =
          options.cancel?.() ||
          (err instanceof Error && err.message === "Import cancelled.");
        for (let i = activeMade.length - 1; i >= 0; i--) {
          const item = activeMade[i];
          try {
            if (!item.removed) item.remove();
          } catch {
            /* ignore */
          }
        }
        if (wasCancelled) cancelledViewports.push(entry.vpTag);
        else failedViewports.push(entry.vpTag);
        for (let k = idx + 1; k < entries.length; k++) {
          skippedViewports.push(entries[k].vpTag);
        }
        if (roots.length === 0) throw err;
        warnings.add(
          `${entry.name} ${wasCancelled ? "cancelled" : "failed"} (${err instanceof Error ? err.message : String(err)}); kept ${roots.length} completed viewport(s)`,
        );
        break;
      }
    }

    const root = roots[0];
    // Aggregate cssTokenModes from all variants (including main capture) for multi-mode design system
    const allCssTokenModes: NonNullable<CaptureMeta["cssTokenModes"]> = [];
    if (data.meta?.cssTokenModes) {
      allCssTokenModes.push(...data.meta.cssTokenModes);
    }
    for (const variant of data.variants ?? []) {
      if (variant.meta?.cssTokenModes) {
        allCssTokenModes.push(...variant.meta.cssTokenModes);
      }
    }

    if (options.designSystem) {
      progress("Generating design system tokens & styles…");
      const ds = await applyDesignSystem(
        survivingMade.filter((n) => !n.removed),
        warnings,
        {
          tx,
          cancel: options.cancel,
          cssTokens: data.meta?.cssTokens,
          cssTokenModes: allCssTokenModes.length > 0 ? allCssTokenModes : undefined,
        },
      );
      stylesCreated = ds.stylesCreated;
      variablesCreated = ds.variablesCreated;
    }

    if (options.components && !componentStates) {
      progress("Extracting reusable components…");
      const frameRoots = roots.filter((r): r is FrameNode => !r.removed && r.type === "FRAME");
      if (frameRoots.length > 0) {
        // Build byNode from survivingMappings and keep it in sync with onReplace
        const byNode = new Map<SceneNode, Mapping>([...survivingMappings.values()].map(mapping => [mapping.node, mapping]));
        function replaceMapping(before: SceneNode, after: SceneNode) {
          const mapping = byNode.get(before);
          if (mapping) {
            mapping.node = after as Mapping["node"];
            byNode.set(after, mapping);
            // Also update survivingMappings to keep it in sync for subsequent uses
            survivingMappings.set(mapping.source, mapping);
          }
          if ("children" in before && "children" in after)
            before.children.forEach((child, index) => {
              if (after.children[index]) replaceMapping(child, after.children[index]);
            });
        }
        let comp = { componentsCreated: 0, instancesCreated: 0, variantsCreated: 0 };
        try {
          comp = await extractComponentsAcrossRoots(frameRoots, warnings, {
            tx,
            cancel: options.cancel,
            onReplace: replaceMapping,
          });
        } catch (error) {
          if (options.cancel?.()) throw error;
          warnings.add("Component extraction stopped early: " + String(error).slice(0, 160));
        }
        componentsCreated += comp.componentsCreated;
        instancesCreated += comp.instancesCreated;
        // variantsCreated available but not yet reported in summary
      }
    }

    if (smart && (options.designSystem || options.components)) {
      // Use survivingMappings (updated by onReplace) instead of stale viewportMappings
      try {
        for (const repaired of repairReflow(survivingMappings)) repairedLayouts.add(repaired);
      } catch (error) {
        warnings.add("Post-extraction layout pass stopped: " + String(error).slice(0, 160));
      }
    }
    if (smart) balanceLineRounding(survivingMappings);
    let componentStateSet: ComponentSetNode | undefined;
    let componentPreviewFrame: FrameNode | undefined;
    if (componentStates) {
      progress("Combining observed component states into native variants…");
      try {
        const seenStates = new Set<string>();
        const components: ComponentNode[] = [];
        for (const entry of entries) {
          const rootNode = entryRoots.get(entry);
          if (!rootNode || rootNode.removed || rootNode.type !== "COMPONENT") continue;
          const rawState =
            entry.kind === "viewport"
              ? "Default"
              : String(
                  data.variants?.[entry.variantIndex]?.state ||
                    data.variants?.[entry.variantIndex]?.label ||
                    "State",
                );
          let stateName = rawState.replace(/[=,\n]/g, " ").trim().slice(0, 48) || "State";
          if (seenStates.has(stateName)) {
            let suffix = 2;
            while (seenStates.has(`${stateName} ${suffix}`)) suffix++;
            stateName = `${stateName} ${suffix}`;
          }
          seenStates.add(stateName);
          rootNode.name = `State=${stateName}`;
          components.push(rootNode);
        }
        if (components.length > 1) {
          componentStateSet = figma.combineAsVariants(components, page);
          componentStateSet.name = `${data.root.name} · Component states (observed)`;
          warnings.add(
            `Component states · ${components.length} observed variant${components.length === 1 ? "" : "s"} combined into a native component set (observed states, not inferred)`,
          );
          componentStateSet.x = Math.round(figma.viewport.center.x - componentStateSet.width / 2);
          componentStateSet.y = Math.round(figma.viewport.center.y - componentStateSet.height / 2);
          try {
            if (typeof componentStateSet.setPluginData === "function") {
              componentStateSet.setPluginData(
                "to-figma:component-states",
                JSON.stringify({
                  v: 1,
                  source: "observed",
                  states: [...seenStates],
                }),
              );
            }
          } catch {
            /* metadata is best effort */
          }
          const defaultComponent = components[0];
          if (typeof defaultComponent.createInstance === "function") {
            componentPreviewFrame = figma.createFrame();
            componentPreviewFrame.name = `${data.root.name} · State preview (Present)`;
            componentPreviewFrame.resize(
              Math.max(1, defaultComponent.width),
              Math.max(1, defaultComponent.height),
            );
            componentPreviewFrame.fills = defaultComponent.fills;
            componentPreviewFrame.clipsContent = defaultComponent.clipsContent;
            const instance = defaultComponent.createInstance();
            componentPreviewFrame.appendChild(instance);
            instance.x = 0;
            instance.y = 0;
          }
          survivingMade.push(componentStateSet);
          if (componentPreviewFrame) survivingMade.push(componentPreviewFrame);
          roots.length = 0;
          roots.push(componentStateSet);
          if (componentPreviewFrame) roots.push(componentPreviewFrame);
        }
      } catch (error) {
        warnings.add(
          "Component state variants could not be combined; kept standalone state frames: " +
            String(error).slice(0, 140),
        );
        componentStateSet = undefined;
      }
    }
    const maps = entries.flatMap((entry) => collectMaps(entry.layer));
    for (const { node, source } of survivingMappings.values()) {
      if (source.map?.role !== "container") continue;
      const counts = collectMaps(source)[0];
      if (!counts) continue;
      try {
        node.setPluginData("to-figma:map", JSON.stringify({ v: 1, ...counts }));
      } catch {
        // Plugin data is best effort; the report still carries the summary.
      }
    }
    const reactionReport = {
      requested: data.interactions?.length ?? 0,
      created: 0,
      failed: 0,
    };
    let observedReactionsCreated = 0;
    let mapReactionsCreated = 0;
    if (data.interactions?.length && entries.length > 1 && options.generatePrototype !== false) {
      const byVariant = new Map(entries.map((entry) => [entry.variantIndex, entry]));
      const defaultEntry = byVariant.get(0);
      const defaultRoot = defaultEntry ? entryRoots.get(defaultEntry) : undefined;
      const returned = new Set<Output>();
      const setReactions = async (node: SceneNode, reactions: Reaction[]) => {
        const target = node as unknown as {
          setReactionsAsync?: (value: Reaction[]) => Promise<void>;
        };
        if (typeof target.setReactionsAsync !== "function")
          throw Error("setReactionsAsync is unavailable");
        await target.setReactionsAsync(reactions);
      };
      const triggerFor = (interaction: NonNullable<Capture["interactions"]>[number]): Reaction["trigger"] => {
        if (!interaction.observed) return { type: "ON_CLICK" };
        switch (interaction.trigger) {
          case "ON_HOVER":
          case "MOUSE_ENTER":
          case "ON_FOCUS":
            return { type: "ON_HOVER" };
          case "MOUSE_LEAVE":
            return { type: "MOUSE_LEAVE", delay: 0, deprecatedVersion: false };
          case "ON_PRESS":
            return { type: "ON_PRESS" };
          case "ON_DRAG":
          case "SCROLL":
            return { type: "ON_DRAG" };
          case "AFTER_TIMEOUT":
            return { type: "AFTER_TIMEOUT", timeout: Math.max(1, interaction.delayMs ?? 300) };
          default:
            return { type: "ON_CLICK" };
        }
      };
      for (const interaction of data.interactions) {
        if (interaction.trigger === "SCROLL" && interaction.observed) {
          // Scroll transitions are represented by native Figma overflow
          // scrolling on the reconstructed scroll frame rather than a click.
          warnings.add(
            `Prototype · ${interaction.label ?? "scroll state"} is handled by native scroll overflow; no click reaction added`,
          );
          continue;
        }
        const fromEntry = byVariant.get(interaction.fromVariant ?? 0) ?? defaultEntry;
        const fromRoot = fromEntry ? entryRoots.get(fromEntry) : undefined;
        const fromMappings = fromEntry ? entryMappings.get(fromEntry) : undefined;
        const destinationEntry = byVariant.get(interaction.variant);
        const destinationRoot = destinationEntry ? entryRoots.get(destinationEntry) : undefined;
        if (!fromEntry || !fromRoot || !fromMappings || !destinationRoot) {
          reactionReport.failed++;
          warnings.add(
            `Prototype reaction skipped for ${interaction.label ?? "captured state"}: its frame was not imported`,
          );
          continue;
        }
        try {
          const pathSource = (rootLayer: Layer | undefined, path: number[]) => {
            let current: Layer | undefined = rootLayer;
            for (const index of path) {
              current = current?.children[index];
              if (!current) break;
            }
            return current;
          };
          const originalSource = pathSource(fromEntry.layer, interaction.layerPath);
          let source = pathSource(entryPreparedLayers.get(fromEntry) ?? fromEntry.layer, interaction.layerPath);
          let mapping = source ? fromMappings.get(source) : undefined;
          if (!mapping && originalSource) {
            mapping = fromMappings.get(originalSource);
            if (!mapping) {
              for (const candidate of fromMappings.values()) {
                if (
                  candidate.source.kind === originalSource.kind &&
                  candidate.source.name === originalSource.name &&
                  Math.abs(candidate.source.box.x - originalSource.box.x) < 2 &&
                  Math.abs(candidate.source.box.y - originalSource.box.y) < 2 &&
                  Math.abs(candidate.source.box.w - originalSource.box.w) < 2 &&
                  Math.abs(candidate.source.box.h - originalSource.box.h) < 2
                ) {
                  mapping = candidate;
                  break;
                }
              }
            }
          }
          if (!mapping && source?.kind === "svg") {
            for (const candidate of fromMappings.values()) {
              if (
                candidate.source.kind === "svg" &&
                candidate.source.name === source.name &&
                Math.abs(candidate.source.box.x - source.box.x) < 1 &&
                Math.abs(candidate.source.box.y - source.box.y) < 1 &&
                Math.abs(candidate.source.box.w - source.box.w) < 1 &&
                Math.abs(candidate.source.box.h - source.box.h) < 1
              ) {
                mapping = candidate;
                break;
              }
            }
          }
          if (!mapping) {
            reactionReport.failed++;
            warnings.add(
              `Prototype reaction skipped for ${interaction.label ?? "captured state"}: its source layer was not found`,
            );
            continue;
          }
          let targetNode: SceneNode = mapping.node;
          if (interaction.svgPath?.length) {
            let current: SceneNode = mapping.node;
            let pathOk = true;
            for (const index of interaction.svgPath) {
              if (!("children" in current)) {
                pathOk = false;
                break;
              }
              const children: readonly SceneNode[] = (current as unknown as { children: readonly SceneNode[] }).children;
              const next: SceneNode | undefined = children[index];
              if (!next) {
                pathOk = false;
                break;
              }
              current = next;
            }
            if (pathOk) targetNode = current;
            else
              warnings.add(
                `Prototype reaction for ${interaction.label ?? "captured state"} attached to the map vector; the individual path was not addressable`,
              );
          }
          const navigation =
            componentStates && interaction.observed
              ? "CHANGE_TO"
              : interaction.action === "OPEN_OVERLAY"
                ? "OVERLAY"
                : interaction.action === "CHANGE_TO"
                  ? "CHANGE_TO"
                  : interaction.action === "SCROLL_TO"
                    ? "SCROLL_TO"
                    : "NAVIGATE";
          await setReactions(targetNode, [
            {
              trigger: triggerFor(interaction),
              actions: [
                {
                  type: "NODE",
                  destinationId: destinationRoot.id,
                  navigation,
                  transition: null,
                },
              ],
            },
          ]);
          if (!interaction.observed && !returned.has(destinationRoot)) {
            await setReactions(destinationRoot, [
              {
                trigger: { type: "ON_CLICK" },
                actions: [
                  {
                    type: "NODE",
                    destinationId: fromRoot.id,
                    navigation: "NAVIGATE",
                    transition: null,
                  },
                ],
              },
            ]);
            returned.add(destinationRoot);
          }
          reactionReport.created++;
          if (interaction.observed) observedReactionsCreated++;
          else mapReactionsCreated++;
        } catch (error) {
          reactionReport.failed++;
          warnings.add(
            `Prototype reaction not created for ${interaction.label ?? "captured state"}: ${String(error).slice(0, 120)}`,
          );
        }
      }
    }
    if (mapReactionsCreated > 0)
      warnings.add(
        `Prototype · ${mapReactionsCreated} map state reaction${mapReactionsCreated === 1 ? "" : "s"} created (click the map region to open the captured state; click the state frame to return)`,
      );
    if (observedReactionsCreated > 0)
      warnings.add(
        `Prototype · ${observedReactionsCreated} observed interaction reaction${observedReactionsCreated === 1 ? "" : "s"} created`,
      );
    let integrity;
    try {
      integrity = auditLayout(viewportMappings, warnings, smart);
    } catch (error) {
      warnings.add("Layout audit skipped after component extraction: " + String(error).slice(0, 160));
      integrity = {
        sourceTextSegments: 0, duplicateOwners: 0, overlaps: 0, overflow: 0,
        unexpectedClipping: 0, outOfOrder: 0, absolute: 0, measuredBlocks: 0,
        invalidSizing: 0, missingLayouts: 0, incomplete: true,
        textOverlappingImage: 0, textOverlappingText: 0, ancestorOverflow: 0,
        parentChildMismatch: 0, circularSizing: 0, destroyedNodes: 0,
      };
    }
    const expectedReflow = new Map<Layer, ReturnType<typeof drift>>();
    for (const [entry, source] of entryPreparedLayers) {
      if (entry.meta?.scope !== "visible" || entry.meta.status !== "complete") continue;
      for (const [layer, change] of visibleTextReflow(source, survivingMappings, repairedLayouts))
        expectedReflow.set(layer, change);
    }
    const advisoryDrift = new Set<string>();
    for (const { node, source } of survivingMappings.values()) {
      let delta = 0;
      let expected = false;
      try {
        if (node.removed) continue;
        const actual = drift(node, source);
        delta = Math.max(Math.abs(actual.x), Math.abs(actual.y), Math.abs(actual.w), Math.abs(actual.h));
        const reflow = expectedReflow.get(source);
        expected = delta > 2 && !!reflow && Math.max(
          Math.abs(actual.x - reflow.x), Math.abs(actual.y - reflow.y),
          Math.abs(actual.w - reflow.w), Math.abs(actual.h - reflow.h),
        ) <= 2;
      } catch {
        warnings.add(source.name + " · Native node was replaced during import; drift not measured");
        continue;
      }
      maxError = Math.max(maxError, delta);
      if (delta > 1) {
        const note = `${source.name} · ${delta.toFixed(1)} px after sizing. ${expected ? "Native text reflow" : "Inspect before reuse"}`;
        warnings.add(note);
        if (expected) advisoryDrift.add(note);
      }
    }

    const liveRoots = roots.filter((r) => !r.removed);
    const totalWidth =
      liveRoots.reduce((sum, r) => sum + r.width, 0) +
      Math.max(0, liveRoots.length - 1) * 72;
    let cursorX = Math.round(figma.viewport.center.x - totalWidth / 2);
    const groupHeight = Math.max(0, ...liveRoots.map((r) => r.height));
    const originY = Math.round(figma.viewport.center.y - groupHeight / 2);
    for (const box of occupied.sort((a, b) => a.x - b.x)) {
      if (box.y + box.height <= originY || box.y >= originY + groupHeight) continue;
      if (box.x < cursorX + totalWidth && box.x + box.width > cursorX)
        cursorX = Math.ceil(box.x + box.width + 72);
    }
    for (const r of liveRoots) {
      r.x = cursorX;
      r.y = originY;
      cursorX += r.width + 72;
    }

    const liveNodes = [...new Set([...survivingMade, ...[...survivingMappings.values()].map(m => m.node)])].filter(n => !n.removed);
    const liveTexts = liveNodes.filter((n) => n.type === "TEXT").length;

    // Non-destructive re-import sync check against prior frames on the current page
    const sourceUrl = data.meta?.sourceUrl;
    if (sourceUrl && liveRoots.length > 0 && typeof page.children !== "undefined") {
      const firstRoot = liveRoots[0];
      const priorMatch = (Array.isArray(page.children) ? page.children : []).find((node) => {
        if (liveRoots.includes(node as Output) || typeof node.getPluginData !== "function") return false;
        try {
          const syncRaw = node.getPluginData("to-figma:sourceSync");
          if (!syncRaw) return false;
          const sync = JSON.parse(syncRaw) as { sourceUrl?: string; width?: number };
          return sync.sourceUrl === sourceUrl && Math.abs((sync.width ?? 0) - firstRoot.width) < 4;
        } catch {
          return false;
        }
      });
      if (priorMatch) {
        try {
          const prev = JSON.parse(priorMatch.getPluginData("to-figma:sourceSync")) as {
            layers?: number;
            texts?: number;
          };
          const dLayers = liveNodes.length - (prev.layers ?? 0);
          const dTexts = liveTexts - (prev.texts ?? 0);
          const fmtDelta = (n: number, unit: string) =>
            n === 0 ? `0 ${unit}` : `${n > 0 ? "+" : ""}${n} ${unit}`;
          warnings.add(
            `Re-import sync · Found previous frame "${priorMatch.name}" (${fmtDelta(dLayers, "layers")}, ${fmtDelta(dTexts, "texts")}). Imported alongside to protect manual edits.`,
          );
        } catch {
          // Skip invalid metadata cleanly
        }
      }
      for (const r of liveRoots) {
        if (typeof r.setPluginData === "function") {
          try {
            r.setPluginData(
              "to-figma:sourceSync",
              JSON.stringify({
                v: 1,
                sourceUrl,
                width: Math.round(r.width),
                height: Math.round(r.height),
                layers: liveNodes.length,
                texts: liveTexts,
                importedAt: Date.now(),
              }),
            );
          } catch {
            // Optional metadata
          }
        }
      }
    }
    const frames = [...survivingMappings.values()].filter(({ source, node }) =>
      !node.removed && (node.type === "FRAME" || node.type === "COMPONENT") && !source.scroll && source.children.some(child => !child.floating));
    const layouts = frames.filter(({ node }) => (node.type === "FRAME" || node.type === "COMPONENT") && node.layoutMode !== "NONE").length;
    const containers = frames.length;
    const coverage = containers ? Math.round((100 * layouts) / containers) : 100;
    const captureStatuses = entries
      .map((entry) => entry.meta?.status)
      .filter((status): status is NonNullable<typeof status> => !!status);
    const capturePartial = captureStatuses.includes("partial");
    const captureStatus = captureStatuses.includes("truncated")
      ? "truncated"
      : capturePartial
        ? "partial"
        : "complete";
    const jobState: JobState =
      failedViewports.length === 0 && cancelledViewports.length === 0
        ? capturePartial
          ? "partial"
          : "completed"
        : liveRoots.length > 0
          ? "partial"
          : cancelledViewports.length > 0
            ? "cancelled"
            : "failed";

    // parentChildMismatch is reported but not structural: an inert Hug/Fill on a
    // child of a plain frame changes nothing Figma draws. It is listed in the
    // report and the warnings, and left out of this sum so a clean import is not
    // labelled a failure.
    const structural = integrity.overlaps + integrity.overflow + integrity.unexpectedClipping +
      integrity.duplicateOwners + integrity.outOfOrder + integrity.invalidSizing + integrity.missingLayouts +
      integrity.textOverlappingImage + integrity.textOverlappingText + integrity.ancestorOverflow +
      integrity.circularSizing + integrity.destroyedNodes +
      Number(integrity.incomplete);
    // Capture notes describe what CSS/browser features were approximated on the
    // way in (transforms, pseudo-elements, hidden carousel slides, font
    // substitution) and are listed in the report for transparency. Only
    // import-time warnings that change what Figma draws (missing/rejected
    // media, clamped dimensions, drift, layout repairs, component errors)
    // should downgrade a clean layout to "visual-warnings".
    const substitutionWarnings = new Set(substitutions);
    const advisoryPatterns: RegExp[] = [
      /^(?:Captured \d+ text layers|\d+ hidden|\d+ skipped|\d+ clipped|\d+ off-screen|\d+ text element)/,
      /::before omitted|::after omitted/,
      /Transform or filter approximated/,
      /Backdrop filter approximated/,
      /Mixed inline layout kept as measured fragments/,
      /Inline flow kept as individual rendered text fragments/,
      /Some CSS text shaping or baseline settings may differ in Figma/,
      /Non-pixel or elliptical corner approximated/,
      /Border color approximated across edges|Border style approximated as solid/,
      /Link query or fragment omitted from capture/,
      /Private or editable field omitted/,
      /^Visible viewport only(?:\.|$)/,
      /Offscreen scrollable content excluded by option/,
      /Scroll-pin spacer collapsed to its pinned section/,
      /Embedded map captured visually in a native image fill/,
      /Map frame extracted from accessible DOM/,
      /Graphical surface captured by staging the independent live frame on screen/,
      /Graphical surface partially captured; clipped or overlapping regions omitted/,
      /Independent live frame \d+ × \d+\. Unsaved page state may differ\./,
      /SVG background embedded as image pixels|SVG image embedded as pixels/,
      /Image fit approximated|Background approximated/,
      /Image captured visually from the browser compositor|Canvas bitmap captured|Canvas captured visually|Map tiles captured visually|Embedded media captured visually|Video frame captured/,
      /Image pixels require browser capture/,
      /Loading placeholders remained in the captured area/,
      /Page animations or loading indicators took longer/,
      /Scroll position did not settle\. Captured available content\./,
      /Page was still loading; some content may be missing/,
      /Frame load timed out\. Captured available content\./,
      /Auto Layout sizing on a child whose parent has no layout/,
      /Multiple backgrounds or gradient omitted/,
      /Shadow omitted/,
      /Grid kept measured: cell edges, padding, or track sizes do not map to a native grid/,
      /Flex wrap kept measured: captured tracks do not match native horizontal wrapping/,
      /Figma text height .*; source .* px/,
      /^Re-import sync ·/,
    ];
    const isMinorDrift = (message: string) => {
      const match = / · (\d+(?:\.\d+)?) px after sizing\. Inspect before reuse$/.exec(
        message,
      );
      // Sub-2 px text box differences are font-metric rounding; the value is
      // still reported in maxError and the warning list, but only larger drift
      // downgrades the import status.
      return !!match && Number(match[1]) <= 2;
    };
    const visualWarnings = [...warnings].filter(
      (message) =>
        !substitutionWarnings.has(message) &&
        !advisoryDrift.has(message) &&
        !isMinorDrift(message) &&
        !advisoryPatterns.some((pattern) => pattern.test(message)),
    );
    const layoutStatus = structural
      ? "structural-defects"
      : visualWarnings.length
        ? "visual-warnings"
        : "validated";
    const summary = [
      `${liveNodes.length} layers · ${liveTexts} text · ${layouts} Auto Layout` +
        (vectors ? ` · ${vectors} SVG` : "") +
        (stylesCreated ? ` · ${stylesCreated} styles` : "") +
        (componentsCreated ? ` · ${componentsCreated} components` : ""),
      `${imageByContent.size}/${data.assets.length} unique assets · ${maxError.toFixed(2)} px max local box error`,
      `Text integrity · ${integrity.sourceTextSegments} source segments · ${integrity.overlaps} unexpected overlaps · ${integrity.overflow} overflowing text boxes`,
      ...(maps.length
        ? [
            `Maps · ${maps
              .map(
                (m) =>
                  `${m.provider}: ${m.markers} markers, ${m.controls} controls, ${m.popups} popups, ${m.vectors} vectors native; ${m.surfaces + m.tiles} raster base`,
              )
              .join(" · ")}`,
          ]
        : []),
      ...warnings,
    ].join("\n");

    const report = {
      jobState,
      captureStatus,
      name: data.root.name,
      requestedViewports,
      viewports: succeededViewports,
      succeededViewports,
      failedViewports,
      cancelledViewports,
      skippedViewports,
      viewport: data.meta?.viewport ?? {
        width: Math.round(data.root.box.w),
        height: Math.round(data.root.box.h),
      },
      breakpoints: data.meta?.breakpoints ?? [],
      layers: liveNodes.length,
      texts: liveTexts,
      layouts,
      containers,
      coverage,
      vectors,
      stylesCreated,
      variablesCreated,
      componentsCreated,
      instancesCreated,
      assetsUsed: imageByContent.size,
      assetsTotal: data.assets.length,
      maxError: Number(maxError.toFixed(2)),
      scrolls,
      substitutions,
      integrity,
      layoutStatus,
      visualWarnings,
      repairedLayouts: repairedLayouts.size,
      maps,
      interactions: reactionReport,
      warnings: [...warnings],
    };
    return { root, roots: liveRoots, summary, report, jobState };
  } catch (error) {
    tx.rollback();
    throw error;
  }
}
