import { bounded, settleForCapture, type SettleOutcome } from "./wait";
import { routeKey } from "../shared/identity";
import {
  sanitizeSourceUrl,
  type Capture,
  type CaptureMeta,
  type Layer,
} from "../shared/schema";
import { sanitizeSvgText } from "../shared/svg";
import { parseMediaBreakpoints } from "../shared/viewports";
import { appearance, clear, color, px } from "./style";
import { captureFrameSurface, captureSurface, hasCanvasPixels, isMapFrame, tilePlane, tilesAreReadable, type ReadSurface, type SurfaceGeometry, type SurfaceImage } from "./surface";
import { mapInfoOf, type MapInfo } from "./map-model";
import { discoverHoverStates } from "./map-states";
import { combineCaptureVariants } from "../shared/bundle";
import { alignment as textAlignment, inlineText, localFontHints, measuredLine, resolveTextColor, textStyle } from "./inline-text";
import { applyPrivacyRedaction, type PrivacyFilterOptions } from "./toolkit/privacy";

export function discoverBreakpoints(doc: Document = document): number[] {
  const conditions: string[] = [];
  function walk(rules: CSSRuleList | undefined) {
    if (!rules) return;
    for (const rule of Array.from(rules)) {
      if ("conditionText" in rule && typeof rule.conditionText === "string") {
        conditions.push(rule.conditionText);
      } else if ("media" in rule && rule instanceof CSSMediaRule) {
        conditions.push(rule.media.mediaText);
      }
      if ("cssRules" in rule) {
        try {
          walk((rule as CSSGroupingRule).cssRules);
        } catch {
          /* ignore inaccessible nested rules */
        }
      }
    }
  }
  for (const sheet of Array.from(doc.styleSheets)) {
    try {
      walk(sheet.cssRules);
    } catch {
      /* cross-origin stylesheet without CORS */
    }
  }
  return parseMediaBreakpoints(conditions);
}

export function discoverContainerQueries(doc: Document = document): Array<{ name: string; condition: string }> {
  const queries: Array<{ name: string; condition: string }> = [];
  function walk(rules: CSSRuleList | undefined) {
    if (!rules) return;
    for (const rule of Array.from(rules)) {
      if (rule instanceof CSSContainerRule) {
        queries.push({
          name: rule.containerName || "unnamed",
          condition: rule.conditionText,
        });
      }
      if ("cssRules" in rule) {
        try {
          walk((rule as CSSGroupingRule).cssRules);
        } catch {
          /* ignore inaccessible nested rules */
        }
      }
    }
  }
  for (const sheet of Array.from(doc.styleSheets)) {
    try {
      walk(sheet.cssRules);
    } catch {
      /* cross-origin stylesheet without CORS */
    }
  }
  return queries;
}

function discoverCssTokens(
  doc: Document,
  win: Window,
): NonNullable<CaptureMeta["cssTokens"]> {
  const names = new Set<string>();
  function scanRules(rules: CSSRuleList | undefined) {
    if (!rules) return;
    for (const rule of Array.from(rules)) {
      if ("style" in rule && rule.style instanceof CSSStyleDeclaration) {
        for (let i = 0; i < rule.style.length; i++) {
          const prop = rule.style[i];
          if (prop.startsWith("--") && names.size < 120) names.add(prop);
        }
      }
      if ("cssRules" in rule) {
        try {
          scanRules((rule as CSSGroupingRule).cssRules);
        } catch {
          /* ignore */
        }
      }
    }
  }
  for (const sheet of Array.from(doc.styleSheets)) {
    try {
      scanRules(sheet.cssRules);
    } catch {
      /* cross-origin stylesheet */
    }
  }
  const rootStyle = win.getComputedStyle(doc.documentElement);
  for (let i = 0; i < rootStyle.length; i++) {
    const prop = rootStyle[i];
    if (prop.startsWith("--") && names.size < 120) names.add(prop);
  }
  const tokens: NonNullable<CaptureMeta["cssTokens"]> = [];
  for (const name of names) {
    const raw = rootStyle.getPropertyValue(name).trim();
    if (!raw || raw.length > 180) continue;
    const isColor = /^(#|rgba?\(|hsla?\(|oklch\(|oklab\(|color\()/i.test(raw);
    const isNumber = /^-?[\d.]+(?:px|rem|em|%)$/i.test(raw);
    if (
      (!isColor && !isNumber) ||
      /token|secret|password|auth|api[-_]?key/i.test(name) ||
      /url\s*\(|[?#].*\/|https?:/i.test(raw)
    )
      continue;
    tokens.push({
      name: name.slice(0, 120),
      value: raw,
      kind: isColor ? "color" : isNumber ? "number" : "other",
    });
  }
  return tokens;
}

function discoverCssTokensByMode(
  doc: Document,
  win: Window,
): NonNullable<CaptureMeta["cssTokenModes"]> {
  const tokens = discoverCssTokens(doc, win);
  if (!tokens.length) return [];
  const theme = detectTheme(doc, win);
  return [
    {
      mode: theme,
      tokens: tokens.map((t) => ({ ...t, mode: theme })),
      viewport: {
        width: win.innerWidth,
        height: win.innerHeight,
      },
    },
  ];
}

function detectTheme(doc: Document, win: Window): "light" | "dark" | "custom" {
  const root = doc.documentElement;
  const body = doc.body;
  const attr =
    root.getAttribute("data-theme") || body?.getAttribute("data-theme") || "";
  if (
    /dark/i.test(attr) ||
    root.classList.contains("dark") ||
    body?.classList.contains("dark")
  ) {
    return "dark";
  }
  if (/light/i.test(attr) || root.classList.contains("light")) {
    return "light";
  }
  const bg = body ? color(win.getComputedStyle(body).backgroundColor) : clear;
  if (bg.a > 0.2) {
    const lum = 0.2126 * bg.r + 0.7152 * bg.g + 0.0722 * bg.b;
    return lum < 0.35 ? "dark" : "light";
  }
  return win.matchMedia?.("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
}

function makeCaptureId(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }
  return (
    "cap-" +
    Date.now().toString(36) +
    "-" +
    Math.random().toString(36).slice(2, 10)
  );
}

function svgLength(value: string): string {
  return value.trim().replace(/px$/i, "");
}

/**
 * Copy the element's resolved presentation properties from the live document
 * so stylesheet rules (for example `.district-outline { fill: none }`) survive
 * into the serialized SVG. Without this Figma applies inherited defaults and a
 * border-only path can paint as a solid silhouette over the map.
 */
function applyComputedSvgStyle(node: Element, source: Element) {
  let style: CSSStyleDeclaration;
  try {
    style = getComputedStyle(source);
  } catch {
    return;
  }
  if (!style) return;
  if (style.display === "none" || style.visibility === "hidden") {
    node.remove();
    return;
  }
  node.removeAttribute("style");
  const fill = style.fill;
  if (fill) node.setAttribute("fill", fill);
  if (style.fillOpacity && style.fillOpacity !== "1")
    node.setAttribute("fill-opacity", style.fillOpacity);
  const fillRule = style.fillRule;
  if (fillRule && fillRule !== "nonzero")
    node.setAttribute("fill-rule", fillRule);
  if (style.clipRule && style.clipRule !== "nonzero")
    node.setAttribute("clip-rule", style.clipRule);
  const stroke = style.stroke;
  if (!stroke || stroke === "none") {
    node.setAttribute("stroke", "none");
  } else {
    node.setAttribute("stroke", stroke);
    if (style.strokeWidth)
      node.setAttribute("stroke-width", svgLength(style.strokeWidth));
    if (style.strokeOpacity && style.strokeOpacity !== "1")
      node.setAttribute("stroke-opacity", style.strokeOpacity);
    if (style.strokeLinecap && style.strokeLinecap !== "butt")
      node.setAttribute("stroke-linecap", style.strokeLinecap);
    if (style.strokeLinejoin && style.strokeLinejoin !== "miter")
      node.setAttribute("stroke-linejoin", style.strokeLinejoin);
    if (style.strokeDasharray && style.strokeDasharray !== "none")
      node.setAttribute("stroke-dasharray", style.strokeDasharray.replace(/px/g, ""));
    if (style.strokeDashoffset && style.strokeDashoffset !== "0px")
      node.setAttribute("stroke-dashoffset", svgLength(style.strokeDashoffset));
    if (style.strokeMiterlimit && style.strokeMiterlimit !== "4")
      node.setAttribute("stroke-miterlimit", style.strokeMiterlimit);
  }
  if (style.opacity && style.opacity !== "1")
    node.setAttribute("opacity", style.opacity);
}

function serializeSvg(
  el: SVGSVGElement,
  w: number,
  h: number,
  s: CSSStyleDeclaration,
  warn: (m: string) => void,
): string | null {
  if (el.querySelector("foreignObject")) {
    warn("SVG foreignObject omitted; kept placeholder frame");
    return null;
  }
  if (el.querySelectorAll("*").length > 250) {
    warn("Complex SVG (> 250 shapes) omitted; kept placeholder frame");
    return null;
  }
  const clone = el.cloneNode(true) as SVGSVGElement;
  const originals = [el, ...Array.from(el.querySelectorAll("*"))];
  const elements = [clone, ...Array.from(clone.querySelectorAll("*"))];
  const current = s.color || "rgb(0, 0, 0)";
  let omittedImage = false;
  for (let i = 0; i < elements.length; i++) {
    const node = elements[i];
    const source = originals[i];
    if (node.localName === "script") {
      node.remove();
      continue;
    }
    if (node !== clone && !clone.contains(node)) continue;
    let removed = false;
    for (const attr of Array.from(node.attributes)) {
      const name = attr.name.toLowerCase();
      const val = attr.value.trim();
      if (name.startsWith("on") || /^javascript:/i.test(val)) {
        node.removeAttribute(attr.name);
        continue;
      }
      if (
        (name === "href" || name === "xlink:href") &&
        val &&
        !val.startsWith("#") &&
        !/^data:image\/(?:png|jpeg|webp|gif|svg\+xml)/i.test(val)
      ) {
        // External image references cannot load in Figma's sandbox. Drop only
        // that paint layer so the surrounding vector geometry stays editable.
        if (node.localName === "image" && node.parentNode) {
          node.parentNode.removeChild(node);
          if (!omittedImage) {
            warn("SVG external image omitted; remaining vectors kept");
            omittedImage = true;
          }
          removed = true;
          break;
        }
        warn("SVG external reference omitted; kept placeholder frame");
        return null;
      }
      if (
        (name === "fill" || name === "stroke" || name === "stop-color") &&
        val.toLowerCase() === "currentcolor"
      ) {
        node.setAttribute(attr.name, current);
      }
    }
    if (removed) continue;
    applyComputedSvgStyle(node, source);
  }
  // Ensure xmlns and required attributes are present
  if (!clone.getAttribute("xmlns")) {
    clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  }
  return finishSvg(clone, w, h, s, warn, el.viewBox?.baseVal);
}

function finishSvg(
  clone: SVGSVGElement,
  w: number,
  h: number,
  s: CSSStyleDeclaration,
  warn: (m: string) => void,
  vb?: { x: number; y: number; width: number; height: number },
): string | null {
  clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  clone.setAttribute("width", String(Math.max(1, Math.round(w * 100) / 100)));
  clone.setAttribute("height", String(Math.max(1, Math.round(h * 100) / 100)));
  if (!clone.getAttribute("viewBox")) {
    clone.setAttribute(
      "viewBox",
      vb && vb.width > 0 && vb.height > 0
        ? `${vb.x} ${vb.y} ${vb.width} ${vb.height}`
        : `0 0 ${Math.max(1, w)} ${Math.max(1, h)}`,
    );
  }
  if (!clone.getAttribute("fill") && s.fill && s.fill !== "none") {
    clone.setAttribute("fill", s.fill);
  }
  try {
    const out = new XMLSerializer().serializeToString(clone);
    const checked = sanitizeSvgText(out);
    if (!checked.ok) {
      warn(checked.reason);
      return null;
    }
    return checked.svg;
  } catch {
    warn("SVG serialization failed; kept placeholder frame");
    return null;
  }
}

/**
 * An <img> pointing at an SVG can be imported as editable vectors instead of a
 * raster fill when the markup can be read: data URIs decode locally, and
 * same-origin or CORS-enabled files are fetched. Anything else keeps the pixel
 * fallback and says so.
 */
async function svgImageText(
  src: string,
  w: number,
  h: number,
  s: CSSStyleDeclaration,
  warn: (m: string) => void,
): Promise<string | null> {
  let text: string | null = null;
  try {
    if (/^data:image\/svg\+xml/i.test(src)) {
      const comma = src.indexOf(",");
      if (comma > 0) {
        const header = src.slice(0, comma);
        const body = src.slice(comma + 1);
        text = /;base64/i.test(header) ? atob(body) : decodeURIComponent(body);
      }
    } else {
      const response = await fetch(src, { credentials: "include" });
      if (response.ok) text = await response.text();
    }
  } catch {
    text = null;
  }
  if (!text || !/<svg[\s>]/i.test(text)) return null;
  let root: Element | null = null;
  try {
    const doc = new DOMParser().parseFromString(text, "image/svg+xml");
    if (doc.querySelector("parsererror")) return null;
    root = doc.documentElement;
  } catch {
    return null;
  }
  if (!root || root.localName !== "svg") return null;
  if (root.querySelector("foreignObject")) {
    warn("SVG foreignObject omitted; kept pixels");
    return null;
  }
  if (root.querySelectorAll("*").length > 250) {
    warn("Complex SVG (> 250 shapes) kept as pixels");
    return null;
  }
  for (const bad of Array.from(root.querySelectorAll("script"))) bad.remove();
  const current = s.color || "rgb(0, 0, 0)";
  for (const node of [root, ...Array.from(root.querySelectorAll("*"))]) {
    for (const attr of Array.from(node.attributes)) {
      const name = attr.name.toLowerCase();
      const val = attr.value.trim();
      if (name.startsWith("on") || /^javascript:/i.test(val)) {
        node.removeAttribute(attr.name);
        continue;
      }
      if (
        (name === "href" || name === "xlink:href") &&
        val &&
        !val.startsWith("#") &&
        !/^data:image\/(?:png|jpeg|webp|gif|svg\+xml)/i.test(val)
      ) {
        warn("SVG external reference omitted; kept pixels");
        return null;
      }
      if (
        (name === "fill" || name === "stroke" || name === "stop-color") &&
        val.toLowerCase() === "currentcolor"
      ) {
        node.setAttribute(attr.name, current);
      }
    }
  }
  // Ensure xmlns and required attributes are present
  if (!root.getAttribute("xmlns")) {
    root.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  }
  return finishSvg(root as SVGSVGElement, w, h, s, warn);
}

const excluded =
  "input,textarea,select,option,form [autocomplete],script,style,noscript,template,[contenteditable]:not([contenteditable=false]),[role=textbox],[data-private],[data-to-figma-overlay]";
const blank = () => ({
  paint: clear,
  opacity: 1,
  radii: [0, 0, 0, 0] as [number, number, number, number],
  padding: [0, 0, 0, 0] as [number, number, number, number],
  stroke: { width: 0, color: clear },
  shadows: [],
  clip: false,
  floating: false,
  grow: false,
  flow: "free" as const,
  children: [],
});

type ClipRect = { left: number; right: number; top: number; bottom: number };

/** Clamp every layer to a rectangle, marking what it clips. Fully outside layers drop. */
function clipToRect(
  layers: Layer[],
  rect: { x: number; y: number; w: number; h: number },
) {
  const right = rect.x + rect.w;
  const bottom = rect.y + rect.h;
  for (let i = layers.length - 1; i >= 0; i--) {
    const node = layers[i];
    if (node.box.x >= right - 0.5 || node.box.y >= bottom - 0.5) {
      layers.splice(i, 1);
      continue;
    }
    const w = Math.max(1, Math.min(node.box.w, right - node.box.x));
    const h = Math.max(1, Math.min(node.box.h, bottom - node.box.y));
    if (w < node.box.w - 0.01 || h < node.box.h - 0.01) {
      node.box = { ...node.box, w, h };
      node.clip = true;
    }
    if (node.children.length) clipToRect(node.children, rect);
  }
}

function outsideClip(
  rect: { left: number; right: number; top: number; bottom: number },
  clip: ClipRect | undefined,
): boolean {
  if (!clip) return false;
  return (
    rect.right <= clip.left + 0.5 ||
    rect.left >= clip.right - 0.5 ||
    rect.bottom <= clip.top + 0.5 ||
    rect.top >= clip.bottom - 0.5
  );
}

function intersectClip(a: ClipRect | undefined, b: ClipRect): ClipRect {
  if (!a) return b;
  return {
    left: Math.max(a.left, b.left),
    top: Math.max(a.top, b.top),
    right: Math.min(a.right, b.right),
    bottom: Math.min(a.bottom, b.bottom),
  };
}

function composedChildren(el: Element): Node[] {
  return Array.from((el.shadowRoot ?? el).childNodes).flatMap(child => {
    if (child.nodeType !== 1 || (child as Element).localName !== "slot") return [child];
    const assigned = (child as HTMLSlotElement).assignedNodes({ flatten: true });
    return assigned.length ? assigned : Array.from(child.childNodes);
  });
}

function lines(
  n: Text,
  s: CSSStyleDeclaration,
  doc: Document,
  left: number,
  top: number,
  warn: (msg: string) => void,
  clip?: ClipRect,
  fonts?: ReturnType<typeof localFontHints>,
  onSkip?: (reason: "visibilityHidden" | "textSecurity" | "emptyRect" | "clipped" | "transparentFill") => void,
): Layer[] {
  if (!n.data.trim()) return [];
  if (s.visibility !== "visible") {
    onSkip?.("visibilityHidden");
    return [];
  }
  if (s.getPropertyValue("-webkit-text-security") !== "none") {
    onSkip?.("textSecurity");
    return [];
  }
  const range = doc.createRange();
  range.selectNodeContents(n);
  const bounds = range.getBoundingClientRect();
  if (!bounds.width || !bounds.height) {
    onSkip?.("emptyRect");
    return [];
  }
  if (outsideClip(bounds, clip)) {
    onSkip?.("clipped");
    return [];
  }
  const rects = Array.from(range.getClientRects()).filter(r => r.width > 0 && r.height > 0);
  if (!rects.length) {
    onSkip?.("emptyRect");
    return [];
  }
  const resolvedColor = resolveTextColor(s, warn);
  if (resolvedColor.a <= 0.001) {
    onSkip?.("transparentFill");
    return [];
  }
  const line = measuredLine(s, rects);
  if (!["none", "uppercase", "lowercase"].includes(s.textTransform)) warn("CSS text case may differ");
  const fragments: { value: string; rect: DOMRect }[] = [];
  if (rects.length === 1) {
    fragments.push({ value: n.data, rect: rects[0] });
  } else {
    // A union box cannot represent a text segment starting mid-line. Locate
    // each rendered fragment with a bounded search over its UTF-16 offsets.
    let start = 0;
    const normalize = (i: number) => {
      const code = n.data.charCodeAt(i);
      return code >= 0xdc00 && code <= 0xdfff ? i + 1 : i;
    };
    for (let i = 0; i < rects.length && start < n.length; i++) {
      const rect = rects[i];
      let lo = start + 1, hi = n.length;
      if (i < rects.length - 1) {
        while (lo < hi) {
          const mid = Math.floor((lo + hi + 1) / 2);
          range.setStart(n, start);
          range.setEnd(n, normalize(mid));
          const spans = Array.from(range.getClientRects()).filter(r => r.width > 0 && r.height > 0).length > 1;
          if (spans) hi = mid - 1;
          else lo = mid;
        }
      } else lo = n.length;
      const end = normalize(lo);
      fragments.push({ value: n.data.slice(start, end), rect });
      start = end;
    }
    warn("Inline flow kept as individual rendered text fragments");
  }
  return fragments.flatMap(({ value, rect }) => {
    value = /^(pre|pre-wrap|break-spaces)$/.test(s.whiteSpace)
      ? value.replace(/[\r\n]+$/, "")
      : value.trim().replace(/[\t\n\f\r ]+/g, " ");
    if (!value) return [];
    if (outsideClip(rect, clip)) {
      onSkip?.("clipped");
      return [];
    }
    return [{
      ...blank(),
      kind: "text",
      name: value.slice(0, 50),
      box: {
        x: rect.left - left,
        y: rect.top - top + (rect.height - line) / 2,
        w: Math.ceil(rect.width * 100) / 100,
        h: line,
      },
      text: { ...textStyle(s, line, fonts, warn), color: resolvedColor, value, align: textAlignment(s) },
    }];
  });
}

export type CaptureOptions = {
  includeScrollable?: boolean;
  exploreScroll?: boolean;
  /** Full page: capture the complete accessible document including below-the-fold content. */
  fullPage?: boolean;
  /** Nested scrollables: capture accessible content beyond visible boundaries of scroll containers. */
  nestedScrollables?: boolean;
  /** Visible scope: only what intersects the viewport, clipped to viewport coordinates. */
  visible?: boolean;
  maxNodes?: number;
  maxScrollExtent?: number;
  maxImageDimension?: number;
  requestId?: string;
  suppliedFiles?: Map<string, File>;
  sourceUrlOverride?: string;
  readSurface?: ReadSurface;
  hideSurfaceOverlay?: () => () => void;
  surfaceNeedsCapture?: () => void;
  captureMapStates?: boolean;
  maxMapStates?: number;
  privacy?: Partial<PrivacyFilterOptions>;
  includeHiddenOpacity0?: boolean;
  settle?: boolean;
};

function applyPrivacyFilter(cap: Capture, privacy?: Partial<PrivacyFilterOptions>): Capture {
  if (!privacy?.redactEmails && !privacy?.redactTokens) return cap;
  let totalRedacted = 0;
  const redactNode = (node: Layer) => {
    if (node.kind === "text") {
      const res = applyPrivacyRedaction(node.text.value, privacy);
      if (res.redactedCount > 0) {
        totalRedacted += res.redactedCount;
        node.text.value = res.text;
        node.name = res.text.slice(0, 50);
      }
    }
    for (const child of node.children) redactNode(child);
  };
  redactNode(cap.root);
  for (const v of cap.variants ?? []) redactNode(v.root);
  if (totalRedacted > 0) {
    cap.warnings = [
      ...cap.warnings,
      `Privacy filter redacted ${totalRedacted} sensitive text pattern(s).`,
    ];
  }
  return cap;
}

export async function capture(
  root: Element,
  signal: AbortSignal,
  progress: (n: number) => void,
  requestPublicImages = false,
  options: CaptureOptions = {},
): Promise<Capture> {
  return captureSelection(
    [root],
    signal,
    progress,
    requestPublicImages,
    options,
  );
}

export async function captureSelection(
  roots: Element[],
  signal: AbortSignal,
  progress: (n: number) => void,
  requestPublicImages = false,
  options: CaptureOptions = {},
): Promise<Capture> {
  const fullPage = !options.visible && (options.fullPage ?? true);
  const nestedScrollables = !options.visible && (options.nestedScrollables ?? true);
  // Explicit includeScrollable option takes precedence; otherwise derived from fullPage && nestedScrollables
  const includeScrollable = options.includeScrollable !== undefined
    ? options.includeScrollable
    : (fullPage && nestedScrollables);
  const exploreScroll = fullPage && nestedScrollables && includeScrollable;
  const maxNodes = options.maxNodes ?? 2500;
  const maxScrollExtent = options.maxScrollExtent ?? 12000;
  const maxImageDimension = options.maxImageDimension ?? 4096;

  const targets = roots.filter(
    (el, i) =>
      roots.findIndex((other, j) => j < i && other.contains(el)) === -1 &&
      !roots.some((other) => other !== el && other.contains(el)),
  );
  if (!targets.length) throw Error("Select at least one element.");
  for (const r of targets) {
    if (!r.isConnected) throw Error("The selected element disappeared.");
    if (
      r.closest(excluded) ||
      (r.parentElement && r.parentElement.isContentEditable)
    ) {
      throw Error("Choose a non-private element.");
    }
  }

  const ownerDoc = targets[0].ownerDocument || document;
  const ownerWin = ownerDoc.defaultView || window;

  const warnings = new Set<string>();
  const truncationReasons = new Set<string>();
  const assets: string[] = [];
  const indexes = new Map<string, number>();
  let count = 0;
  let nodesOmitted = 0;
  let scrollClamped = false;
  let imagesDownscaled = 0;
  let inaccessibleFrames = 0;
  let surfaceAttempts = 0;
  let surfaceBytes = 0;
  let skeletonsDetected = 0;
  const textSkipped = {
    opacity0: 0,
    visibilityHidden: 0,
    displayNone: 0,
    contentVisibilityHidden: 0,
    clipped: 0,
    privateField: 0,
    textSecurity: 0,
    transparentFill: 0,
    emptyRect: 0,
    nodeLimit: 0,
  };
  let settleOutcome: SettleOutcome = {
    settled: true,
    settledTimedOut: false,
    scrolledThrough: false,
  };
  if (options.settle !== false) {
    settleOutcome = await settleForCapture(ownerWin, targets[0], signal, {
      fullPage: fullPage && !options.visible,
      scrollThrough:
        !options.visible &&
        (fullPage ||
          targets[0] === ownerDoc.body ||
          targets[0] === ownerDoc.documentElement),
      maxScrollExtent,
    });
    if (settleOutcome.settledTimedOut) {
      warnings.add("Page was still loading; some content may be missing");
    }
  }
  function countTextDescendants(rootNode: Node): number {
    let total = 0;
    try {
      const walker = ownerDoc.createTreeWalker(rootNode, NodeFilter.SHOW_TEXT);
      let node: Node | null;
      while ((node = walker.nextNode())) {
        if (!(node as Text).data.trim()) continue;
        const p = node.parentElement;
        if (p && p.closest("script,style,noscript,template,[data-to-figma-overlay]")) {
          continue;
        }
        total++;
      }
    } catch {
      /* ignore disconnected nodes */
    }
    return total;
  }
  const unreadableFrameSurfaces = new WeakSet<Document>();
  const svgLayerByElement = new WeakMap<Element, Layer>();
  const svgTextByElement = new WeakMap<Element, string>();

  function addAsset(data: string) {
    if (!indexes.has(data)) indexes.set(data, assets.push(data) - 1);
    return indexes.get(data)!;
  }

  function encode(
    source: HTMLImageElement | HTMLCanvasElement | ImageBitmap,
    w: number,
    h: number,
    warn?: (s: string) => void,
  ) {
    const scale = Math.min(1, maxImageDimension / Math.max(1, w, h));
    const tw = Math.max(1, Math.round(w * scale));
    const th = Math.max(1, Math.round(h * scale));
    if (scale < 1) {
      imagesDownscaled++;
      const msg = `Oversized image downscaled to ${tw}×${th} (${maxImageDimension} px limit)`;
      warn?.(msg);
      truncationReasons.add(msg);
    }
    const c = ownerDoc.createElement("canvas");
    c.width = tw;
    c.height = th;
    try {
      c.getContext("2d")!.drawImage(source, 0, 0, tw, th);
      const data = c.toDataURL("image/png").split(",")[1];
      if (!data) throw Error();
      return addAsset(data);
    } finally {
      c.width = 0;
      c.height = 0;
    }
  }

  async function readGraphicalSurface(el: Element, warn: (m: string) => void, geometry?: SurfaceGeometry) {
    const fail = (detail: string) => {
      const message = "Graphical surface capture failed: " + detail;
      warn(message);
      truncationReasons.add(message);
    };
    const nested = el.ownerDocument !== document;
    if (nested && el.ownerDocument === ownerDoc) {
      fail("the independent responsive frame is offscreen");
      return;
    }
    if (!options.readSurface) {
      options.surfaceNeedsCapture?.();
      fail("the visible surface requires browser capture");
      return;
    }
    if (++surfaceAttempts > 8 || surfaceBytes >= 8 * 1024 * 1024) {
      fail("surface budget reached");
      return;
    }
    const restoreOverlay = options.hideSurfaceOverlay?.();
    let result;
    try {
      result = nested
        ? await captureFrameSurface(el, options.readSurface, signal, maxImageDimension, exploreScroll)
        : await captureSurface(el, options.readSurface, signal, maxImageDimension, exploreScroll, geometry);
    } finally {
      restoreOverlay?.();
    }
    if (!result) {
      fail("visible pixels were blank, obscured, offscreen, or unavailable");
      return;
    }
    if (!indexes.has(result.data)) {
      const size = Math.ceil(result.data.length * 0.75);
      if (surfaceBytes + size > 8 * 1024 * 1024) {
        fail("surface budget reached");
        return;
      }
      surfaceBytes += size;
    }
    if (result.partial) {
      const message = "Graphical surface partially captured; clipped or overlapping regions omitted";
      warn(message);
      truncationReasons.add(message);
    }
    return result;
  }

  function surfaceLayer(surface: SurfaceImage, name: string, map?: MapInfo): Layer {
    return {
      ...blank(), kind: "image", name,
      box: surface.box, asset: addAsset(surface.data), fit: "cover", floating: true,
      ...(map ? { map } : {}),
    };
  }

  const fileImages = new Map<string, Promise<number | null>>();
  function readFileImage(rawUrl: string) {
    if (
      ownerWin.location.protocol !== "file:" ||
      typeof chrome === "undefined" ||
      typeof chrome.runtime?.sendMessage !== "function"
    ) {
      return Promise.resolve(null);
    }
    let url: URL;
    try {
      url = new URL(rawUrl, ownerDoc.baseURI);
    } catch {
      return Promise.resolve(null);
    }
    if (url.protocol !== "file:") return Promise.resolve(null);
    const pending = fileImages.get(url.href);
    if (pending) return pending;
    const task = (async () => {
      try {
        const supplied = options.suppliedFiles?.get(
          decodeURIComponent(url.pathname.split("/").pop() || ""),
        );
        if (supplied) {
          const src = URL.createObjectURL(supplied);
          try {
            const img = new ownerWin.Image();
            img.src = src;
            await bounded(img.decode(), signal);
            warnings.add(
              "Used manually supplied local artwork matched by filename. Check each image.",
            );
            return encode(img, img.naturalWidth, img.naturalHeight);
          } finally {
            URL.revokeObjectURL(src);
          }
        }
        const reply = (await chrome.runtime.sendMessage({
          type: "read-file-image",
          url: url.href,
        })) as { dataUrl?: string } | null;
        if (!reply?.dataUrl?.startsWith("data:image/")) return null;
        const local = new ownerWin.Image();
        local.src = reply.dataUrl;
        await bounded(local.decode(), signal);
        if (!local.naturalWidth || !local.naturalHeight) return null;
        return encode(local, local.naturalWidth, local.naturalHeight);
      } catch {
        return null;
      }
    })();
    fileImages.set(url.href, task);
    return task;
  }

  const retries = new Map<string, number>();
  async function image(img: HTMLImageElement, warn: (s: string) => void) {
    try {
      if (!img.complete || !img.naturalWidth) throw Error();
      return encode(img, img.naturalWidth, img.naturalHeight, warn);
    } catch {
      if (
        ownerWin.location.protocol === "file:" &&
        img.complete &&
        img.naturalWidth &&
        img.currentSrc
      ) {
        const id = await readFileImage(img.currentSrc);
        signal.throwIfAborted();
        if (id !== null) return id;
      }
      if (
        requestPublicImages &&
        img.complete &&
        img.naturalWidth &&
        img.currentSrc
      ) {
        try {
          const url = new URL(img.currentSrc);
          if (
            url.protocol !== "https:" ||
            url.origin === ownerWin.location.origin ||
            url.username ||
            url.password ||
            url.search
          ) {
            throw Error();
          }
          if (retries.has(url.href)) return retries.get(url.href)!;
          const result = await ownerWin.fetch(url, {
            signal,
            mode: "cors",
            credentials: "omit",
            referrerPolicy: "no-referrer",
            redirect: "error",
          });
          if (
            !result.ok ||
            !/^image\/(png|jpeg|webp|avif|gif)\b/i.test(
              result.headers.get("content-type") || "",
            )
          ) {
            throw Error();
          }
          const bitmap = await createImageBitmap(await result.blob());
          try {
            const id = encode(bitmap, bitmap.width, bitmap.height, warn);
            retries.set(url.href, id);
            return id;
          } finally {
            bitmap.close();
          }
        } catch {
          signal.throwIfAborted();
        }
      }
      warn("Unreadable or unloaded image. Empty rectangle retained");
      return null;
    }
  }

  const backgrounds = new Map<string, number>();
  async function background(
    s: CSSStyleDeclaration,
    hasLinearGradient: boolean,
    warn: (s: string) => void,
    boxWidth = 0,
    boxHeight = 0,
  ): Promise<Layer["background"]> {
    const value = s.backgroundImage;
    if (value === "none") return;
    if (hasLinearGradient) return;
    const match = /^url\("([^"]+)"\)$/.exec(value);
    if (!match) {
      warn("Multiple backgrounds or gradient omitted");
      return;
    }
    try {
      const url = new URL(match[1], ownerDoc.baseURI);
      const fit = s.backgroundSize === "contain" ? "contain" : "cover";
      if (isSvg(url.href) && boxWidth > 0 && boxHeight > 0) {
        const vector = await svgImageText(url.href, boxWidth, boxHeight, s, warn);
        if (vector) return { svg: vector, fit };
      }
      if (
        !["cover", "contain"].includes(s.backgroundSize) ||
        s.backgroundPosition !== "50% 50%" ||
        s.backgroundRepeat !== "no-repeat"
      ) {
        warn("Background approximated as a centered " + fit + " fill");
      }
      let id = backgrounds.get(url.href);
      if (id === undefined) {
        const existing = Array.from(ownerDoc.images).find(
          (i) =>
            i.currentSrc === url.href &&
            i.complete &&
            i.naturalWidth &&
            !i.closest(excluded),
        );
        if (existing) id = (await image(existing, warn)) ?? undefined;
        else if (url.protocol === "data:" || url.protocol === "blob:") {
          const local = new ownerWin.Image();
          local.src = url.href;
          await bounded(local.decode(), signal);
          id = encode(local, local.naturalWidth, local.naturalHeight, warn);
        } else if (
          url.origin === ownerWin.location.origin &&
          /^https?:$/.test(url.protocol) &&
          !url.username &&
          !url.password
        ) {
          const r = await ownerWin.fetch(url, {
            signal,
            mode: "same-origin",
            cache: "only-if-cached",
            redirect: "error",
            referrerPolicy: "no-referrer",
          });
          if (!r.ok) throw Error();
          const blob = await r.blob();
          if (!blob.type.startsWith("image/")) throw Error();
          const objectUrl = URL.createObjectURL(blob);
          try {
            const local = new ownerWin.Image();
            local.src = objectUrl;
            await bounded(local.decode(), signal);
            id = encode(local, local.naturalWidth, local.naturalHeight, warn);
          } finally {
            URL.revokeObjectURL(objectUrl);
          }
        } else if (
          ownerWin.location.protocol === "file:" &&
          url.protocol === "file:"
        ) {
          id = (await readFileImage(url.href)) ?? undefined;
          signal.throwIfAborted();
        }
        if (id === undefined) throw Error();
        backgrounds.set(url.href, id);
      }
      if (isSvg(url.href)) warn("SVG background embedded as image pixels");
      return { asset: id, fit };
    } catch {
      signal.throwIfAborted();
      warn("Background unavailable from loaded images or local cache");
    }
  }

  function isSvg(src: string) {
    return /^(data:image\/svg\+xml)|\.svg(?:[?#]|$)/i.test(src);
  }
  function labelFor(el: Element) {
    return (
      el.getAttribute("aria-label") ||
      el.getAttribute("role") ||
      el.localName
    ).slice(0, 80);
  }
  function warnFor(el: Element) {
    const label = labelFor(el);
    return (m: string) => warnings.add(label + " · " + m);
  }
  const fontHintCache = new WeakMap<Document, ReturnType<typeof localFontHints>>();
  function fontHints(doc: Document) {
    let fonts = fontHintCache.get(doc);
    if (!fonts) {
      fonts = localFontHints(doc);
      fontHintCache.set(doc, fonts);
    }
    return fonts;
  }

  async function revealLazyInScroller(el: Element) {
    const lazyImgs = Array.from(el.querySelectorAll("img")).filter(
      (img) =>
        !img.complete || img.naturalWidth === 0 || img.loading === "lazy",
    );
    if (!lazyImgs.length) return;
    const savedX = el.scrollLeft;
    const savedY = el.scrollTop;
    const maxW = Math.min(el.scrollWidth, maxScrollExtent);
    const maxH = Math.min(el.scrollHeight, maxScrollExtent);
    const stepY = Math.max(1, el.clientHeight || 400);
    const stepX = Math.max(1, el.clientWidth || 400);
    const started = performance.now();
    let steps = 0;
    try {
      scan: for (let y = 0; y < maxH; y += stepY) {
        for (let x = 0; x < maxW; x += stepX) {
          signal.throwIfAborted();
          if (++steps > 80 || performance.now() - started > 3500) {
            scrollClamped = true;
            truncationReasons.add(
              "Lazy scroll budget reached. Capture remaining content separately.",
            );
            warnings.add("Lazy scroll budget reached.");
            break scan;
          }
          el.scrollTo({ left: x, top: y, behavior: "instant" });
          await bounded(new Promise((r) => setTimeout(r, 40)), signal);
        }
      }
      await bounded(
        Promise.all(lazyImgs.map((img) => img.decode().catch(() => {}))),
        signal,
      ).catch(() => {
        signal.throwIfAborted();
        warnings.add("Some lazy images did not decode.");
      });
    } finally {
      el.scrollTo({ left: savedX, top: savedY, behavior: "instant" });
    }
  }

  async function visit(
    el: Element,
    left: number,
    top: number,
    isRoot = false,
    inScroll = false,
    clip?: ClipRect,
    parentDoc: Document = ownerDoc,
    parentWin: Window = ownerWin,
  ): Promise<Layer[]> {
    if (count >= maxNodes) {
      nodesOmitted++;
      textSkipped.nodeLimit += countTextDescendants(el);
      const msg = `Node limit (${maxNodes}) reached; remaining subtree omitted`;
      warnings.add(msg);
      truncationReasons.add(msg);
      return [];
    }
    const sourceIndex = ++count;
    if (sourceIndex % 100 === 0) {
      progress(count);
      await new Promise((r) => setTimeout(r, 0));
    }
    signal.throwIfAborted();
    if (el.matches(excluded)) {
      if (
        !el.matches("script,style,noscript,template,[data-to-figma-overlay]")
      ) {
        textSkipped.privateField += countTextDescendants(el);
        warnings.add("Private or editable field omitted");
      }
      return [];
    }
    const s = parentWin.getComputedStyle(el);
    if (s.display === "none") {
      textSkipped.displayNone += countTextDescendants(el);
      return [];
    }
    if (s.visibility !== "visible") {
      textSkipped.visibilityHidden += countTextDescendants(el);
      return [];
    }
    let forcedVisibleOpacity = false;
    if (+s.opacity === 0) {
      const hiddenTexts = countTextDescendants(el);
      if (!options.includeHiddenOpacity0) {
        textSkipped.opacity0 += hiddenTexts;
        return [];
      }
      forcedVisibleOpacity = true;
      if (hiddenTexts > 0) warnings.add("Included hidden text (opacity: 0)");
    }
    if (s.contentVisibility === "hidden") {
      textSkipped.contentVisibilityHidden += countTextDescendants(el);
      return [];
    }
    if (
      el.localName !== "summary" &&
      el.parentElement?.localName === "details" &&
      !el.parentElement.hasAttribute("open")
    ) {
      return [];
    }
    const b = el.getBoundingClientRect();
    if (el.localName === "div" && el.childElementCount >= 2) {
      const tiles = tilePlane(el, parentWin);
      if (tiles) {
        const warn = warnFor(el);
        // Probe native image access first and let the usual DOM walk preserve
        // each editable image layer when every loaded tile is readable.
        if (!tilesAreReadable(tiles.images)) {
          const bounds = tiles.geometry.bounds();
          const surface = await readGraphicalSurface(el, warn, tiles.geometry);
          if (surface) {
            warn("Map tiles captured visually from the browser compositor");
            const layer = surfaceLayer(surface, "Map tiles", mapInfoOf(el, parentWin, "tile"));
            layer.box.x += bounds.left - left;
            layer.box.y += bounds.top - top;
            return [layer];
          }
        } else {
          warn("Map image tiles extracted as independent image fills");
        }
      }
    }
    if (s.display === "contents" || !b.width || !b.height) {
      const hasBox = s.display !== "contents";
      // Floats can paint outside a zero-height list. A zero-size border box
      // does not imply zero visible descendants unless that axis clips.
      if (hasBox && (
        !b.width && s.overflowX !== "visible" ||
        !b.height && s.overflowY !== "visible" ||
        /\b(paint|strict|content)\b/.test(s.contain)
      )) return [];
      const children: Layer[] = [];
      for (const child of composedChildren(el)) {
        if (child.nodeType === 3) {
          children.push(
            ...lines(child as Text, parentWin.getComputedStyle((child as Text).parentElement ?? el),
              parentDoc, left, top, warnFor(el), clip, fontHints(parentDoc)),
          );
        } else if (child.nodeType === 1) {
          children.push(
            ...(await visit(
              child as Element,
              left,
              top,
              false,
              inScroll,
              clip,
              parentDoc,
              parentWin,
            )),
          );
        }
      }
      if (!hasBox || !children.length) return children;
      const x = Math.min(b.left - left, ...children.map(n => n.box.x));
      const y = Math.min(b.top - top, ...children.map(n => n.box.y));
      const w = Math.max(b.right - left, ...children.map(n => n.box.x + n.box.w)) - x;
      const h = Math.max(b.bottom - top, ...children.map(n => n.box.y + n.box.h)) - y;
      return [{
        ...blank(),
        kind: "frame",
        name: labelFor(el),
        box: { x, y, w, h },
        opacity: Number(s.opacity),
        floating: ["absolute", "fixed", "sticky"].includes(s.position),
        flow: "infer",
        children: children.map(child => ({
          ...child,
          box: { ...child.box, x: child.box.x - x, y: child.box.y - y },
        })),
      }];
    }
    if (!isRoot && outsideClip(b, clip)) {
      nodesOmitted++;
      textSkipped.clipped += countTextDescendants(el);
      return [];
    }
    const name = labelFor(el);
    const warn = (m: string) => warnings.add(name + " · " + m);
    const sizing = (axis: "width" | "height") => {
      try {
        const declared = String(el.computedStyleMap?.().get(axis));
        return /^(auto|fit-content|max-content|min-content)$/.test(declared)
          ? ("auto" as const)
          : declared.includes("%")
            ? ("relative" as const)
            : ("fixed" as const);
      } catch {
        return "fixed" as const;
      }
    };
    const clsStr = typeof el.className === "string" ? el.className : "";
    const isSkeleton =
      b.width >= 24 &&
      b.height >= 10 &&
      (el.getAttribute("aria-busy") === "true" ||
        el.hasAttribute("data-skeleton") ||
        el.getAttribute("data-loading") === "true" ||
        (/\b(?:skeleton|shimmer|placeholder|loading-placeholder)\b/i.test(clsStr) &&
          !(el as HTMLElement).innerText?.trim()));
    if (isSkeleton) {
      skeletonsDetected++;
      warn("Skeleton/loading placeholder detected");
    }
    const role = isSkeleton
      ? ("skeleton" as const)
      : el.matches("a,button,[role=button]")
        ? ("action" as const)
        : el.matches("h1,h2,h3,h4,h5,h6")
          ? ("heading" as const)
          : el.matches("p")
            ? ("paragraph" as const)
            : undefined;
    // Detect interactive state
    const interactiveState = (() => {
      if (el.matches(":hover")) return "hover";
      if (el.matches(":focus")) return "focus";
      if (el.matches(":active")) return "active";
      return "normal";
    })() as "normal" | "hover" | "focus" | "active";
    const appeared = appearance(s, warn);
    if (forcedVisibleOpacity) appeared.opacity = 1;
    const wrapperScore = (() => {
      let score = 0;
      if (el.localName === "div" || el.localName === "section" || el.localName === "span") score += 2;
      if (el.childElementCount === 1) score += 3;
      else if (el.childElementCount === 0) score += 1;
      if (!s.backgroundColor || s.backgroundColor === "rgba(0, 0, 0, 0)") score += 2;
      if (!s.border || s.border === "none") score += 1;
      if (!s.boxShadow || s.boxShadow === "none") score += 1;
      if (!s.borderRadius || s.borderRadius === "0px") score += 1;
      if (!s.padding || s.padding === "0px") score += 1;
      if (!s.margin || s.margin === "0px") score += 1;
      if (s.display === "flex" || s.display === "grid" || s.display === "block") score -= 3;
      if (el.classList.length > 0) score -= 2;
      if (el.id) score -= 3;
      if (el.getAttribute("role")) score -= 2;
      if (el.getAttribute("aria-label")) score -= 2;
      if (el.querySelector("[data-private], [role=button], a, button, input, textarea, select")) score -= 5;
      return score;
    })();
    const mapInfo = mapInfoOf(el, parentWin);
    const base = {
      widthPolicy: sizing("width"),
      heightPolicy: sizing("height"),
      role,
      interactiveState,
      ...(mapInfo ? { map: mapInfo } : {}),
      ...appeared,
      name,
      box: { x: b.left - left, y: b.top - top, w: b.width, h: b.height },
      wrapperScore,
    };
    // Read style and geometry before waiting for asset decoding.
    const backdrop = await background(s, !!appeared.gradient, warn, b.width, b.height);
    if (el instanceof HTMLCanvasElement || el.localName === "canvas") {
      let asset: number | null = null;
      try {
        const c = el as HTMLCanvasElement;
        if (hasCanvasPixels(c)) asset = encode(c, c.width, c.height, warn);
      } catch { /* The backing canvas can be origin-tainted. */ }
      if (asset === null) {
        const visual = await readGraphicalSurface(el, warn);
        if (visual) warn("Canvas captured visually from the browser compositor");
        return [{
          ...base, kind: "frame", flow: "free", clip: true, name: name === "canvas" ? "Canvas" : name,
          children: visual ? [surfaceLayer(visual, "Canvas surface", mapInfoOf(el, parentWin, "surface"))] : [],
        }];
      }
      warn("Canvas bitmap captured");
      return [
        {
          ...base,
          kind: "image",
          flow: "free",
          fit: "cover",
          asset,
          children: [],
        },
      ];
    }
    if (el instanceof HTMLImageElement || el.localName === "img") {
      const imgEl = el as HTMLImageElement;
      if (isSvg(imgEl.currentSrc)) {
        const vector = await svgImageText(imgEl.currentSrc, b.width, b.height, s, warn);
        if (vector) {
          return [
            {
              ...base,
              kind: "svg",
              flow: "free",
              svg: vector,
              children: [],
            },
          ];
        }
        warn("SVG image embedded as pixels in a native fill");
      }
      if (
        (!["cover", "contain"].includes(s.objectFit) &&
          !(
            s.objectFit === "fill" &&
            Math.abs(
              (b.width * imgEl.naturalHeight) /
                Math.max(1, imgEl.naturalWidth) -
                b.height,
            ) < 1
          )) ||
        s.objectPosition !== "50% 50%"
      ) {
        warn("Image fit approximated");
      }
      return [
        {
          ...base,
          kind: "image",
          flow: "free",
          asset: await image(imgEl, warn),
          fit: s.objectFit === "contain" ? "contain" : "cover",
          children: [],
        },
      ];
    }
    if (
      el instanceof SVGSVGElement ||
      (el.namespaceURI === "http://www.w3.org/2000/svg" &&
        el.localName === "svg")
    ) {
      const svg = serializeSvg(el as SVGSVGElement, b.width, b.height, s, warn);
      if (svg) {
        const svgLayer: Layer = {
          ...base,
          kind: "svg",
          flow: "free",
          svg,
          children: [],
        };
        svgLayerByElement.set(el, svgLayer);
        svgTextByElement.set(el, svg);
        return [svgLayer];
      }
      return [
        {
          ...base,
          background: backdrop,
          kind: "frame",
          flow: "free",
          children: [],
        },
      ];
    }

    const flex = s.display.includes("flex");
    const grid = s.display.includes("grid");
    const isTable = el.tagName === "TABLE";
    const flexWrap = s.flexWrap;
    const flexDirection = s.flexDirection;
    const gridAutoFlow = s.gridAutoFlow;
    const gridAutoRows = s.gridAutoRows;
    const gridAutoColumns = s.gridAutoColumns;
    const gridTemplateColumns = s.gridTemplateColumns;
    const gridTemplateRows = s.gridTemplateRows;
    const gridColumn = s.gridColumn;
    const gridRow = s.gridRow;
    const containerName = s.containerName;
    const containerType = s.containerType;
    const flow = flex
      ? (flexWrap === "nowrap" || el.childElementCount <= 1) &&
        !flexDirection.includes("reverse")
        ? flexDirection === "column"
          ? "column"
          : "row"
        : "free"
      : grid
      ? (gridAutoFlow === "row" || gridAutoFlow === "column")
        ? gridAutoFlow === "column"
          ? "column"
          : "row"
        : "free"
      : isTable
      ? "row"
      : "infer";
    const alignment = (value: string) =>
      value === "center"
        ? ("center" as const)
        : value.endsWith("end")
          ? ("end" as const)
          : ("start" as const);
    const node: Layer = {
      ...base,
      background: backdrop,
      kind: "frame",
      flow,
      documentFlow: !flex && !grid && !isTable && /^(block|flow-root|list-item)$/.test(s.display) &&
        s.writingMode === "horizontal-tb" ? true : undefined,
      children: [],
    };
    if (flex) {
      node.rowGap = px(s.rowGap);
      node.columnGap = px(s.columnGap);
      node.justify =
        s.justifyContent === "space-between"
          ? "between"
          : alignment(s.justifyContent);
      node.align = alignment(s.alignItems);
      node.flexWrap = (["nowrap", "wrap", "wrap-reverse"].includes(flexWrap) ? flexWrap : "nowrap") as "nowrap" | "wrap" | "wrap-reverse";
      node.flexDirection = (["row", "row-reverse", "column", "column-reverse"].includes(flexDirection) ? flexDirection : "row") as "row" | "row-reverse" | "column" | "column-reverse";
    }
    if (grid) {
      node.rowGap = px(s.rowGap);
      node.columnGap = px(s.columnGap);
      node.gridAutoFlow = (["row", "column", "dense", "row dense", "column dense"].includes(gridAutoFlow) ? gridAutoFlow : "row") as "row" | "column" | "dense" | "row dense" | "column dense";
      node.gridAutoRows = gridAutoRows || "auto";
      node.gridAutoColumns = gridAutoColumns || "auto";
      node.gridTemplateColumns = gridTemplateColumns || "none";
      node.gridTemplateRows = gridTemplateRows || "none";
      node.justify = alignment(s.justifyContent);
      node.align = alignment(s.alignItems);
    }
    if (grid) {
      const children = Array.from(el.children) as HTMLElement[];
      for (const child of children) {
        const cs = s;
        const gCol = cs.gridColumn;
        const gRow = cs.gridRow;
        if (gCol && gCol !== "auto") {
          // We'll need to capture this per-child; store in a map for later
        }
      }
    }
    if (isTable) {
      // Table-specific capture: treat as row flow with header/body/foot sections
      const rows = Array.from(el.querySelectorAll("tr")) as HTMLTableRowElement[];
      const thead = el.querySelector("thead");
      const tbody = el.querySelector("tbody");
      const tfoot = el.querySelector("tfoot");
      if (rows.length > 0) {
        node.flow = "column";
        node.isTable = true;
        node.tableRows = rows.length;
        node.tableColumns = Math.max(...rows.map(r => r.cells.length));
      }
    }
    if (containerName) node.containerName = containerName;
    if (containerType) node.containerType = containerType;

    if (el.matches("video,object,embed")) {
      warn("Embedded media host omitted");
      return [node];
    }

    if (el.localName === "iframe") {
      const frame = el as HTMLIFrameElement;
      const mapFrame = isMapFrame(frame);
      try {
        const subDoc = frame.contentDocument;
        const subWin = frame.contentWindow;
        if (subDoc?.body && subWin) {
          const padL = base.padding[3];
          const padT = base.padding[0];
          const bodyRect = subDoc.body.getBoundingClientRect();
          const subKids = await visit(
            subDoc.body,
            bodyRect.left - padL,
            bodyRect.top - padT,
            false,
            inScroll,
            undefined,
            subDoc,
            subWin,
          );
          if (unreadableFrameSurfaces.has(subDoc)) {
            if (mapFrame && frame.ownerDocument === document) {
              const visual = await readGraphicalSurface(frame, warn);
              if (visual) {
                node.clip = true;
                if (node.name === "iframe") node.name = "Map";
                node.children.push(surfaceLayer(visual, "Map surface", mapInfoOf(frame, parentWin, "surface")));
                warn("Embedded map captured visually in a native image fill");
                return [node];
              }
            } else {
              unreadableFrameSurfaces.add(parentDoc);
              const message = "Graphical surface capture failed inside a nested frame";
              warn(message);
              truncationReasons.add(message);
            }
          } else if (mapFrame && subKids.length) {
            warn("Map frame extracted from accessible DOM");
          }
          node.children.push(...subKids);
          return [node];
        }
      } catch (error) {
        if (signal.aborted) throw error;
      }
      if (mapFrame) {
        node.clip = true;
        if (node.name === "iframe") node.name = "Map";
        const surface = await readGraphicalSurface(frame, warn);
        if (surface) {
          node.children.push(surfaceLayer(surface, "Map surface", mapInfoOf(frame, parentWin, "surface")));
          warn("Embedded map captured visually in a native image fill");
          return [node];
        }
      } else {
        warn("Inaccessible iframe contents omitted");
      }
      inaccessibleFrames++;
      return [node];
    }

    for (const pseudo of ["::before", "::after"]) {
      if (
        !["none", "normal"].includes(
          parentWin.getComputedStyle(el, pseudo).content,
        )
      ) {
        warn(pseudo + " omitted");
      }
    }

    const scrollingEl =
      el === parentDoc.body || el === parentDoc.documentElement
        ? parentDoc.scrollingElement || el
        : el;
    const isDocRoot = scrollingEl !== el;
    const viewW = isDocRoot ? parentWin.innerWidth : el.clientWidth;
    const viewH = isDocRoot ? parentWin.innerHeight : el.clientHeight;
    const rawScrollW = scrollingEl.scrollWidth;
    const rawScrollH = scrollingEl.scrollHeight;
    const horizontal =
      rawScrollW > viewW + 1 &&
      (isDocRoot ? s.overflowX !== "hidden" : /auto|scroll/.test(s.overflowX));
    const vertical =
      rawScrollH > viewH + 1 &&
      (isDocRoot ? s.overflowY !== "hidden" : /auto|scroll/.test(s.overflowY));

    let nextClip = clip;
    if (includeScrollable && (horizontal || vertical)) {
      if (exploreScroll) {
        await revealLazyInScroller(scrollingEl);
      }
      const sw = Math.min(rawScrollW, maxScrollExtent);
      const sh = Math.min(rawScrollH, maxScrollExtent);
      if (sw < rawScrollW || sh < rawScrollH) {
        scrollClamped = true;
        const msg = `Scrollable extent clamped at ${maxScrollExtent} px`;
        warn(msg);
        truncationReasons.add(msg);
      }
      if (!isDocRoot) {
        // Detect virtualized lists: scrollable containers with many similar children
        const isVirtualized = horizontal || vertical;
        let virtualized = false;
        let mountedRange: { x: number; y: number; width: number; height: number } | undefined;

        if (isVirtualized) {
          const children = Array.from(el.children).filter((c) => c.nodeType === 1);
          if (children.length > 20) {
            // Many children suggests virtualization
            const first = children[0].getBoundingClientRect();
            const last = children[children.length - 1].getBoundingClientRect();
            virtualized = true;
            mountedRange = {
              x: first.left - b.left,
              y: first.top - b.top,
              width: last.right - first.left,
              height: last.bottom - first.top,
            };
          }
        }

        node.scroll = {
          horizontal,
          vertical,
          width: sw,
          height: sh,
          x: scrollingEl.scrollLeft,
          y: scrollingEl.scrollTop,
          totalWidth: rawScrollW,
          totalHeight: rawScrollH,
          virtualized,
          mountedRange,
        };
        warn("Mounted content only. Initial scroll resets to origin");
        if (virtualized) {
          warn("Virtualized list detected — only mounted range captured");
        }
      }
    } else if (
      !includeScrollable &&
      (horizontal || vertical || s.overflow === "hidden")
    ) {
      node.clip = true;
      nextClip = intersectClip(clip, {
        left: b.left,
        top: b.top,
        right: b.right,
        bottom: b.bottom,
      });
      if (horizontal || vertical) {
        warn("Offscreen scrollable content excluded by option");
        truncationReasons.add(
          "Offscreen scrollable content excluded by includeScrollable=false",
        );
      }
    }

    const x = b.left - (node.scroll?.x ?? 0);
    const y = b.top - (node.scroll?.y ?? 0);
    const closedDetails =
      el.localName === "details" && !el.hasAttribute("open");

    const ownedText = !closedDetails && !node.scroll
      ? inlineText(el, b, s, node.padding, parentWin, excluded, warn, fontHints(parentDoc), (reason) => {
          textSkipped[reason]++;
        })
      : undefined;
    if (ownedText) {
      ownedText.text.metrics!.owner = el.localName + "[" + sourceIndex + "]";
      node.children.push({
        ...blank(),
        kind: "text",
        name: ownedText.text.value.slice(0, 50),
        // The element's box becomes this text layer, so its margin has to
        // travel with it or the parent sees an unexplained offset.
        ...(node.margin ? { margin: node.margin } : {}),
        ...ownedText,
      });
    }

    // A shadow root owns the rendered children; light DOM is visited through its slots.
    for (const child of ownedText ? [] : composedChildren(el)) {
      if (
        closedDetails &&
        (child.nodeType !== 1 || (child as Element).localName !== "summary")
      ) {
        continue;
      }
      if (child.nodeType === 3) {
        node.children.push(
          ...lines(
            child as Text,
            parentWin.getComputedStyle((child as Text).parentElement ?? el),
            parentDoc,
            x,
            y,
            warn,
            nextClip,
            fontHints(parentDoc),
            (reason) => {
              textSkipped[reason]++;
            },
          ),
        );
      } else if (child.nodeType === 1) {
        const childEl = child as Element;
        const childStyle = parentWin.getComputedStyle(childEl);
        const childGridColumn = childStyle.gridColumn;
        const childGridRow = childStyle.gridRow;
        const childResult = await visit(
          childEl,
          x,
          y,
          false,
          !!node.scroll || inScroll,
          nextClip,
          parentDoc,
          parentWin,
        );
        for (const childNode of childResult) {
          if (childGridColumn && childGridColumn !== "auto") {
            childNode.gridColumn = childGridColumn;
          }
          if (childGridRow && childGridRow !== "auto") {
            childNode.gridRow = childGridRow;
          }
          // Mark if element is in shadow DOM
          const rootNode = childEl.getRootNode();
          const isShadow = rootNode instanceof ShadowRoot;
          childNode.inShadowDom = isShadow;
          if (isShadow) {
            childNode.shadowHostTag = rootNode.host?.tagName?.toLowerCase() || "";
          }
        }
        node.children.push(...childResult);
      }
    }

    // Order floating siblings deterministically by CSS z-index where specified.
    if (node.children.some((c) => c.floating && c.zIndex)) {
      const flowKids = node.children.filter((c) => !c.floating);
      const floatKids = node.children
        .filter((c) => c.floating)
        .sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0));
      node.children = [...flowKids, ...floatKids];
    }

    if (
      node.kind === "frame" &&
      name === "div" &&
      node.children.some((c) => c.role === "action")
    ) {
      node.name = "Actions";
    }
    if (
      node.kind === "frame" &&
      name === "div" &&
      node.children.some((c) => c.role === "heading")
    ) {
      node.name = "Card content";
    }
    if (
      name === "div" &&
      node.children.some((c) => c.name === "Card content")
    ) {
      node.name = "Product card";
    }

    const only = node.children[0];
    if (
      node.children.length === 1 &&
      only.kind === "text" &&
      (role !== "action" || (el.matches("a") && !!ownedText)) &&
      !node.paint.a &&
      !node.gradient &&
      !node.background &&
      !node.stroke.width &&
      !node.shadows.length &&
      !node.clip &&
      !node.padding.some(Boolean) &&
      Math.abs(only.box.h - b.height) < 1 &&
      Math.abs(only.box.y) < 1
    ) {
      return [
        {
          ...only,
          role: role ?? "label",
          widthPolicy: base.widthPolicy,
          heightPolicy: base.heightPolicy,
          box: node.box,
          opacity: node.opacity,
          grow: node.grow,
          floating: node.floating,
        },
      ];
    }
    if (
      !isRoot &&
      !inScroll &&
      node.children.length === 1 &&
      only.kind !== "text" &&
      !only.floating &&
      node.name === "div" &&
      !node.paint.a &&
      !node.gradient &&
      !node.background &&
      !node.stroke.width &&
      !node.shadows.length &&
      !node.clip &&
      !node.scroll &&
      !node.radii.some(Boolean) &&
      !node.padding.some(Boolean) &&
      node.opacity === 1
    ) {
      return [
        {
          ...only,
          box: {
            ...only.box,
            x: only.box.x + node.box.x,
            y: only.box.y + node.box.y,
          },
          grow: only.grow || node.grow,
          floating: node.floating,
        },
      ];
    }
    return [node];
  }

  const breakpoints = discoverBreakpoints(ownerDoc);
  const cssTokens = discoverCssTokens(ownerDoc, ownerWin);
  const cssTokenModes = discoverCssTokensByMode(ownerDoc, ownerWin);
  const containerQueries = discoverContainerQueries(ownerDoc);
  const initialUrl = ownerWin.location.href;
  const key = /^(https?|file):/.test(initialUrl)
    ? await routeKey(initialUrl)
    : undefined;
  const viewport = {
    width: ownerWin.innerWidth,
    height: ownerWin.innerHeight,
  };
  const sourceUrl = sanitizeSourceUrl(
    options.sourceUrlOverride ?? ownerWin.location.href,
  );
  const theme = detectTheme(ownerDoc, ownerWin);
  const capturedAt = new Date().toISOString();
  const captureId = makeCaptureId();

  const domNonEmptyTextNodes = targets.reduce(
    (sum, t) => sum + countTextDescendants(t),
    0,
  );

  const summarizeTextIntegrity = (rootLayer: Layer) => {
    // Skip counters are filled during visit(), so compute the visible count here
    // rather than before the walk.
    const domVisibleTextNodes = Math.max(
      0,
      domNonEmptyTextNodes -
        textSkipped.displayNone -
        textSkipped.visibilityHidden -
        (options.includeHiddenOpacity0 ? 0 : textSkipped.opacity0) -
        textSkipped.contentVisibilityHidden,
    );
    let capturedTextLayers = 0;
    const fonts = new Set<string>();
    (function walk(layerNode: Layer) {
      if (layerNode.kind === "text") {
        capturedTextLayers++;
        const f = layerNode.text.family.split(",")[0].replace(/['"]/g, "").trim();
        if (f) fonts.add(f);
        for (const run of layerNode.text.runs ?? []) {
          const rf = run.family.split(",")[0].replace(/['"]/g, "").trim();
          if (rf) fonts.add(rf);
        }
      }
      for (const c of layerNode.children) walk(c);
    })(rootLayer);
    if (textSkipped.opacity0 > 0) {
      warnings.add(`${textSkipped.opacity0} text element(s) skipped (hidden at opacity: 0)`);
    }
    return {
      domNonEmptyTextNodes,
      domVisibleTextNodes,
      capturedTextLayers,
      skipped: { ...textSkipped },
      settled: settleOutcome.settled,
      settledTimedOut: settleOutcome.settledTimedOut,
      requestedFonts: [...fonts].slice(0, 64),
      skeletonsDetected,
    };
  };

  const buildMeta = (
    scope: "selection" | "multi" | "full" | "visible",
    mode: "quick" | "multi" | "full",
    selectionCount: number,
    finalRoot?: Layer,
  ): CaptureMeta => {
    const truncated =
      nodesOmitted > 0 ||
      scrollClamped ||
      imagesDownscaled > 0 ||
      inaccessibleFrames > 0 ||
      truncationReasons.size > 0;
    if (ownerWin.location.href !== initialUrl)
      throw Error("Page changed during capture");
    return {
      captureId,
      routeKey: key,
      devicePixelRatio: ownerWin.devicePixelRatio,
      captureType: "live-tab",
      ...(options.requestId ? { requestId: options.requestId } : {}),
      ...(sourceUrl ? { sourceUrl } : {}),
      viewport,
      capturedAt,
      scope,
      options: {
        fullPage,
        nestedScrollables,
        includeScrollable,
        maxNodes,
        maxScrollExtent,
        maxImageDimension,
      },
      theme,
      status: truncated ? "truncated" : "complete",
      ...(finalRoot ? { textIntegrity: summarizeTextIntegrity(finalRoot) } : {}),
      ...(truncated
        ? {
            truncation: {
              ...(nodesOmitted ? { nodesOmitted } : {}),
              ...(scrollClamped ? { scrollClamped } : {}),
              ...(imagesDownscaled ? { imagesDownscaled } : {}),
              ...(inaccessibleFrames ? { inaccessibleFrames } : {}),
              ...(truncationReasons.size
                ? { reasons: [...truncationReasons].slice(0, 16) }
                : {}),
            },
          }
        : {}),
      breakpoints,
      selectionCount,
      mode,
      ...(cssTokens.length ? { cssTokens } : {}),
      ...(cssTokenModes.length ? { cssTokenModes } : {}),
      ...(containerQueries.length ? { containerQueries } : {}),
    };
  };

  if (targets.length === 1) {
    const [root] = targets;
    const b = root.getBoundingClientRect();
    const viewportClip = options.visible
      ? {
          left: 0,
          top: 0,
          right: ownerWin.innerWidth,
          bottom: ownerWin.innerHeight,
        }
      : undefined;
    const layers = await visit(
      root,
      b.left,
      b.top,
      true,
      false,
      viewportClip,
      ownerDoc,
      ownerWin,
    );
    signal.throwIfAborted();
    if (layers.length !== 1 || !root.isConnected) {
      throw Error("Select a visible, stable element.");
    }
    const [layer] = layers;
    layer.box.x = layer.box.y = 0;
    const isFull = root === ownerDoc.body || root === ownerDoc.documentElement;
    if (viewportClip) {
      // Visible scope: the frame is the viewport, and anything extending past it
      // is clamped and clipped instead of being captured offscreen.
      /* Preserve native geometry under a viewport clipping frame. */
      const content = layer;
      content.box.x = b.left;
      content.box.y = b.top;
      const visibleRoot: Layer = {
        ...blank(),
        kind: "frame",
        name: "Visible viewport",
        box: { x: 0, y: 0, w: ownerWin.innerWidth, h: ownerWin.innerHeight },
        clip: true,
        children: [content],
      };
      const visibleMeta = buildMeta("visible", "full", 1, visibleRoot);
      return applyPrivacyFilter({
        version: 1,
        root: visibleRoot,
        assets,
        warnings: [...warnings, "Visible viewport only"],
        meta: visibleMeta,
      }, options.privacy);
    }
    const baseMeta = buildMeta(
      isFull ? "full" : "selection",
      isFull ? "full" : "quick",
      1,
      layer,
    );
    const baseCapture: Capture = applyPrivacyFilter({
      version: 1,
      root: layer,
      assets,
      warnings: [...warnings],
      meta: baseMeta,
    }, options.privacy);
    if (!options.captureMapStates) return baseCapture;
    const states = await discoverHoverStates(
      ownerDoc,
      root,
      Math.max(1, Math.min(4, options.maxMapStates ?? 4)),
      signal,
    );
    if (!states.length) return baseCapture;
    const layerPaths = new Map<Layer, number[]>();
    const svgLayerByText = new Map<string, Layer>();
    const walkLayer = (node: Layer, path: number[]) => {
      layerPaths.set(node, path);
      if (node.kind === "svg" && node.svg)
        svgLayerByText.set(node.svg, node);
      node.children.forEach((child, index) =>
        walkLayer(child, [...path, index]),
      );
    };
    walkLayer(layer, []);
    const variantCaptures: Array<{ label?: string; capture: Capture }> = [
      { label: "Default", capture: baseCapture },
    ];
    const interactions: NonNullable<Capture["interactions"]> = [];
    for (const state of states) {
      signal.throwIfAborted();
      await state.apply();
      let variant: Capture | undefined;
      try {
        variant = await captureSelection(
          roots,
          signal,
          progress,
          requestPublicImages,
          { ...options, captureMapStates: false },
        );
      } finally {
        await state.release();
      }
      if (!variant) continue;
      const svgLayer = svgLayerByElement.get(state.svg);
      let layerPath = svgLayer ? layerPaths.get(svgLayer) : undefined;
      if (!layerPath) {
        // Layer flattening clones single-child wrappers, so identity can move;
        // the serialized SVG text identifies the same node after cloning.
        const svgText = svgTextByElement.get(state.svg);
        const match = svgText ? svgLayerByText.get(svgText) : undefined;
        layerPath = match ? layerPaths.get(match) : undefined;
      }
      if (!layerPath) continue;
      const variantIndex = variantCaptures.length;
      variantCaptures.push({ label: state.label, capture: variant });
      interactions.push({
        variant: variantIndex,
        layerPath,
        ...(state.svgPath ? { svgPath: state.svgPath } : {}),
        trigger: "ON_HOVER",
        label: state.label,
      });
    }
    if (variantCaptures.length === 1) return baseCapture;
    const combined = combineCaptureVariants(
      variantCaptures,
      options.requestId,
      "first",
    );
    if (interactions.length) combined.interactions = interactions;
    combined.warnings = [...new Set(combined.warnings)];
    return combined;
  }

  const rects = targets.map((r) => r.getBoundingClientRect());
  const minX = Math.min(...rects.map((r) => r.left));
  const minY = Math.min(...rects.map((r) => r.top));
  const maxX = Math.max(...rects.map((r) => r.right));
  const maxY = Math.max(...rects.map((r) => r.bottom));
  const items: Layer[] = [];
  const multiClip = options.visible
    ? {
        left: 0,
        top: 0,
        right: ownerWin.innerWidth,
        bottom: ownerWin.innerHeight,
      }
    : undefined;
  for (const r of targets) {
    items.push(
      ...(await visit(
        r,
        minX,
        minY,
        true,
        false,
        multiClip,
        ownerDoc,
        ownerWin,
      )),
    );
    signal.throwIfAborted();
  }
  if (!items.length) throw Error("Select visible, stable elements.");
  const visible = options.visible
    ? Math.max(1, Math.min(maxY - minY, ownerWin.innerHeight))
    : Math.max(1, maxY - minY);
  if (options.visible) {
    clipToRect(items, {
      x: multiClip!.left - minX,
      y: multiClip!.top - minY,
      w: ownerWin.innerWidth,
      h: ownerWin.innerHeight,
    });
    warnings.add(
      "Visible viewport only. Content outside the current viewport is clipped",
    );
  }
  const multiRoot: Layer = {
    ...blank(),
    kind: "frame",
    name: `Selection (${items.length})`,
    box: {
      x: 0,
      y: 0,
      w: Math.max(1, maxX - minX),
      h: visible,
    },
    ...(options.visible ? { clip: true } : {}),
    children: items,
  };
  const multiMeta = buildMeta("multi", "multi", targets.length, multiRoot);
  return applyPrivacyFilter({
    version: 1,
    root: multiRoot,
    assets,
    warnings: [...warnings],
    meta: multiMeta,
  }, options.privacy);
}
