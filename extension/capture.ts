import { prepareVisibleViewport } from "../shared/visible-viewport";
import {
  normalizePinSpacers,
  reconcileScrollTree,
} from "../shared/scroll-geometry";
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
import { isSkeletonClassString } from "./skeleton";
import {
  captureFrameSurface,
  captureSurface,
  hasCanvasPixels,
  isMapFrame,
  tilePlane,
  tilesAreReadable,
  type ReadSurface,
  type SurfaceGeometry,
  type SurfaceImage,
} from "./surface";
import { mapInfoOf, type MapInfo } from "./map-model";
import { discoverHoverStates } from "./map-states";
import { combineCaptureVariants } from "../shared/bundle";
import {
  alignment as textAlignment,
  inlineText,
  localFontHints,
  measuredLine,
  resolveTextColor,
  textStyle,
} from "./inline-text";
import {
  applyPrivacyRedaction,
  type PrivacyFilterOptions,
} from "./toolkit/privacy";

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

export function discoverContainerQueries(
  doc: Document = document,
): Array<{ name: string; condition: string }> {
  const queries: Array<{ name: string; condition: string }> = [];
  const seen = new Set<string>();
  function walk(rules: CSSRuleList | undefined) {
    if (!rules || queries.length >= 32) return;
    for (const rule of Array.from(rules)) {
      if (rule instanceof CSSContainerRule) {
        const name = (rule.containerName || "unnamed").slice(0, 120);
        const condition = rule.conditionText.slice(0, 500);
        const key = name + "\0" + condition;
        if (!seen.has(key)) {
          seen.add(key);
          queries.push({ name, condition });
        }
      }
      if ("cssRules" in rule) {
        try {
          walk((rule as CSSGroupingRule).cssRules);
        } catch {
          /* ignore inaccessible nested rules */
        }
      }
      if (queries.length >= 32) break;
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
      node.setAttribute(
        "stroke-dasharray",
        style.strokeDasharray.replace(/px/g, ""),
      );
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
        let resolved = current;
        if (source) {
          try {
            const win = source.ownerDocument?.defaultView;
            resolved =
              (win ? win.getComputedStyle(source) : getComputedStyle(source))
                .color || current;
          } catch {
            resolved = current;
          }
        }
        node.setAttribute(attr.name, resolved);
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
        let resolved = current;
        if (name === "stop-color") {
          for (let cur: Element | null = node; cur; cur = cur.parentElement) {
            const inlineStyle = cur.getAttribute("style");
            if (inlineStyle) {
              const match = inlineStyle.match(/(?:^|;)\s*color\s*:\s*([^;!]+)/i);
              if (match && match[1].trim().toLowerCase() !== "currentcolor") {
                resolved = match[1].trim();
                break;
              }
            }
            const attrColor = cur.getAttribute("color")?.trim();
            if (attrColor && attrColor.toLowerCase() !== "currentcolor") {
              resolved = attrColor;
              break;
            }
          }
        }
        node.setAttribute(attr.name, resolved);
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
  return Array.from((el.shadowRoot ?? el).childNodes).flatMap((child) => {
    if (child.nodeType !== 1 || (child as Element).localName !== "slot")
      return [child];
    const assigned = (child as HTMLSlotElement).assignedNodes({
      flatten: true,
    });
    return assigned.length ? assigned : Array.from(child.childNodes);
  });
}

function stableHash(value: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(36);
}

/** Stable identity for an element across scroll positions and virtualized re-mounts. */
function elementIdentity(el: Element): string {
  const strong = [
    "id",
    "data-testid",
    "data-test",
    "data-key",
    "data-id",
    "data-slide",
    "data-index",
    "aria-label",
    "name",
  ];
  const parts: string[] = [el.localName];
  for (const attr of strong) {
    const value = el.getAttribute(attr);
    if (value) parts.push(attr + "=" + value.trim().slice(0, 80));
  }
  const role = el.getAttribute("role");
  if (role) parts.push("role=" + role.slice(0, 40));
  const text = (el.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
  if (text) parts.push("text=" + stableHash(text));
  const label = parts.join("|");
  return label.length > 150
    ? label.slice(0, 141) + "#" + stableHash(label)
    : label;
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
  onSkip?: (
    reason:
      | "visibilityHidden"
      | "textSecurity"
      | "emptyRect"
      | "clipped"
      | "transparentFill",
  ) => void,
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
  const rects = Array.from(range.getClientRects()).filter(
    (r) => r.width > 0 && r.height > 0,
  );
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
  if (!["none", "uppercase", "lowercase"].includes(s.textTransform))
    warn("CSS text case may differ");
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
      let lo = start + 1,
        hi = n.length;
      if (i < rects.length - 1) {
        while (lo < hi) {
          const mid = Math.floor((lo + hi + 1) / 2);
          range.setStart(n, start);
          range.setEnd(n, normalize(mid));
          const spans =
            Array.from(range.getClientRects()).filter(
              (r) => r.width > 0 && r.height > 0,
            ).length > 1;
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
    return [
      {
        ...blank(),
        kind: "text",
        name: value.slice(0, 50),
        box: {
          x: rect.left - left,
          y: rect.top - top + (rect.height - line) / 2,
          w: Math.ceil(rect.width * 100) / 100,
          h: line,
        },
        text: {
          ...textStyle(s, line, fonts, warn),
          color: resolvedColor,
          value,
          align: textAlignment(s),
        },
      },
    ];
  });
}

export type CaptureOptions = {
  includeScrollable?: boolean;
  exploreScroll?: boolean;
  /** Capture depth: quick = current rendered state only; deep = structural + interactive states. */
  depth?: "quick" | "deep";
  deepCapture?: boolean;
  includeHorizontalScrollables?: boolean;
  includeVerticalScrollables?: boolean;
  loadLazyContent?: boolean;
  generatePrototype?: boolean;
  preserveScroll?: boolean;
  maxScrollSteps?: number;
  maxScrollDurationMs?: number;
  maxScrollItems?: number;
  elementLayers?: Map<Element, Layer>;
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
  /** Temporarily reveal an independent responsive frame so its compositor pixels can be sampled. */
  stageSurface?: (surface: Element) => Promise<(() => void) | undefined>;
  surfaceNeedsCapture?: () => void;
  captureMapStates?: boolean;
  maxMapStates?: number;
  privacy?: Partial<PrivacyFilterOptions>;
  includeHiddenOpacity0?: boolean;
  settle?: boolean;
};

function applyPrivacyFilter(
  cap: Capture,
  privacy?: Partial<PrivacyFilterOptions>,
): Capture {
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

// Empty-content pseudo-elements can still paint a decorative box. Warn only
// when the generated box is actually visible; clearfix pseudos stay quiet.
function pseudoElementPaints(style: CSSStyleDeclaration): boolean {
  if (style.display === "none" || style.visibility === "hidden") return false;
  const opacity = Number.parseFloat(style.opacity);
  if (!Number.isFinite(opacity) || opacity <= 0.01) return false;
  const width = Number.parseFloat(style.width) || 0;
  const height = Number.parseFloat(style.height) || 0;
  if (width <= 0 || height <= 0) return false;
  const backgroundColor = style.backgroundColor;
  const hasBackground =
    !!backgroundColor &&
    backgroundColor !== "transparent" &&
    backgroundColor !== "rgba(0, 0, 0, 0)";
  const hasBackgroundImage =
    !!style.backgroundImage && style.backgroundImage !== "none";
  const hasBorder = [
    [style.borderTopWidth, style.borderTopStyle],
    [style.borderRightWidth, style.borderRightStyle],
    [style.borderBottomWidth, style.borderBottomStyle],
    [style.borderLeftWidth, style.borderLeftStyle],
  ].some(
    ([borderWidth, borderStyle]) =>
      (Number.parseFloat(borderWidth) || 0) > 0 && borderStyle !== "none",
  );
  const hasShadow = !!style.boxShadow && style.boxShadow !== "none";
  return hasBackground || hasBackgroundImage || hasBorder || hasShadow;
}

function viewportPaint(root: Element, win: Window) {
  const doc = root.ownerDocument;
  const html = win.getComputedStyle(doc.documentElement);
  const rootInk = color(html.backgroundColor);
  // HTML propagates an unpainted document root's body background to the canvas.
  const fromBody = root === doc.body && rootInk.a === 0 && html.backgroundImage === "none";
  const ink = fromBody ? color(win.getComputedStyle(root).backgroundColor) : rootInk;
  if (ink.a === 1) return { paint: ink, fromBody };

  const probe = doc.createElement("span");
  probe.style.setProperty("display", "none", "important");
  probe.style.setProperty("color", "Canvas", "important");
  doc.documentElement.append(probe);
  try {
    const canvas = color(win.getComputedStyle(probe).color);
    const mix = (axis: "r" | "g" | "b") => ink[axis] * ink.a + canvas[axis] * (1 - ink.a);
    return { paint: { r: mix("r"), g: mix("g"), b: mix("b"), a: 1 }, fromBody };
  } finally {
    probe.remove();
  }
}

type PseudoTextEntry = {
  pseudo: "::before" | "::after";
  text: string;
  style: ReturnType<typeof textStyle>;
  computed: CSSStyleDeclaration;
  line: number;
  handled?: boolean;
};

function parseGeneratedContent(raw: string): string | undefined {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === "none" || trimmed === "normal") return undefined;
  if (!/^["']/.test(trimmed)) return undefined;
  let out = "";
  let i = 0;
  while (i < trimmed.length) {
    const quote = trimmed[i];
    // The optional alternative text follows a slash outside quotes.
    if (quote === "/") break;
    if (quote !== '"' && quote !== "'") {
      i++;
      continue;
    }
    i++;
    while (i < trimmed.length && trimmed[i] !== quote) {
      if (trimmed[i] === "\\") {
        i++;
        if (i >= trimmed.length) break;
        const hex = /^[0-9a-fA-F]{1,6}/.exec(trimmed.slice(i));
        if (hex) {
          let code = Number.parseInt(hex[0], 16);
          i += hex[0].length;
          if (/\s/.test(trimmed[i] ?? "")) {
            if (trimmed[i] === "\r" && trimmed[i + 1] === "\n") i += 2;
            else i++;
          }
          if (code === 0 || code > 0x10ffff) code = 0xfffd;
          out += String.fromCodePoint(code);
        } else if (trimmed[i] !== "\n") {
          out += trimmed[i++];
        } else {
          i++;
        }
      } else {
        out += trimmed[i++];
      }
    }
    if (trimmed[i] === quote) i++;
  }
  return out;
}

function containsPlaceholderField(root: Element) {
  return !!root.querySelector("input[placeholder], textarea[placeholder]");
}

function iframeHasPendingSource(frame: HTMLIFrameElement) {
  const src = frame.src || frame.getAttribute("src") || "";
  if (!src || /^about:/i.test(src)) return false;
  try {
    // Before navigation commits, contentDocument is the initial about:blank
    // document. Even for a cross-origin source it is accessible and empty, so
    // walking it would drop the frame surface and misclassify the layer.
    return frame.contentDocument?.URL === "about:blank";
  } catch {
    return false;
  }
}

function waitForIframeSource(
  frame: HTMLIFrameElement,
  signal: AbortSignal,
  ms = 1400,
) {
  if (!iframeHasPendingSource(frame)) return Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let poll: ReturnType<typeof setInterval> | undefined;
    const cleanup = () => {
      if (timer !== undefined) clearTimeout(timer);
      if (poll !== undefined) clearInterval(poll);
      frame.removeEventListener("load", check);
      signal.removeEventListener("abort", abort);
    };
    const finish = () => {
      cleanup();
      resolve();
    };
    const abort = () => {
      cleanup();
      reject(signal.reason);
    };
    const check = () => {
      if (!iframeHasPendingSource(frame)) finish();
    };
    frame.addEventListener("load", check);
    signal.addEventListener("abort", abort, { once: true });
    poll = setInterval(check, 50);
    timer = setTimeout(finish, ms);
  });
}

export async function captureSelection(
  roots: Element[],
  signal: AbortSignal,
  progress: (n: number) => void,
  requestPublicImages = false,
  options: CaptureOptions = {},
): Promise<Capture> {
  const fullPage =
    !options.visible &&
    roots.length === 1 &&
    (roots[0] === roots[0].ownerDocument.body ||
      roots[0] === roots[0].ownerDocument.documentElement);
  const nestedScrollables =
    !options.visible && (options.nestedScrollables ?? true);
  const depth =
    options.depth ?? (options.deepCapture === false ? "quick" : "deep");
  const deepCapture = depth !== "quick";
  // Quick Copy never traverses or expands scroll containers: it captures the
  // currently rendered visual state. Deep capture honors the explicit options.
  const configuredScrollable =
    options.includeScrollable !== undefined
      ? options.includeScrollable
      : nestedScrollables;
  const includeScrollable =
    deepCapture && nestedScrollables && configuredScrollable;
  const includeHorizontal =
    includeScrollable && (options.includeHorizontalScrollables ?? true);
  const includeVertical =
    includeScrollable && (options.includeVerticalScrollables ?? true);
  const loadLazyContent = deepCapture && (options.loadLazyContent ?? true);
  const exploreScroll = includeScrollable;
  const maxNodes = options.maxNodes ?? 2500;
  const maxScrollExtent = options.maxScrollExtent ?? 12000;
  const maxImageDimension = options.maxImageDimension ?? 4096;
  const maxScrollSteps = Math.max(1, options.maxScrollSteps ?? 64);
  const maxScrollDurationMs = Math.max(
    100,
    options.maxScrollDurationMs ?? 45000,
  );
  // Reveal libraries stack a 1.5 s transition delay on a 1 s transition; leave
  // margin for the scroll listener to attach the reveal class before capping
  // the per-step settle wait so those entrances finish instead of forcing a
  // partial capture.
  const scrollSettleCapMs = Math.min(4500, maxScrollDurationMs);
  const maxScrollItems = Math.max(1, options.maxScrollItems ?? 500);
  const deepScrollStats = {
    containers: 0,
    steps: 0,
    discovered: 0,
    lazyLoaded: 0,
    truncated: false,
  };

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
  // A traversal can replace a loading iframe with a successful re-snapshot.
  // Associate errors with the sampled layer until the final tree is known.
  const frameFailure = Symbol("frameFailure");
  type SampledFrame = Layer & { [frameFailure]?: string };
  let surfaceAttempts = 0;
  let surfaceBytes = 0;
  let documentCaptureLimit: number | undefined;
  // A re-snapshot can get an obscured frame after an earlier viewport exposed
  // usable pixels. Keep that earlier sample until a better one is available.
  const surfaceCache = new WeakMap<
    Element,
    { width: number; height: number; result: SurfaceImage }
  >();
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
    for (const target of targets) {
      const result = await settleForCapture(ownerWin, target, signal, {
        viewportOnly: fullPage || !!options.visible,
        capMs: options.includeHiddenOpacity0 ? 2400 : 1400,
      });
      if (!result.settled) settleOutcome = result;
    }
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
        if (
          p &&
          p.closest("script,style,noscript,template,[data-to-figma-overlay]")
        ) {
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

  function isJpegSource(...candidates: Array<string | undefined | null>) {
    for (const raw of candidates) {
      if (!raw) continue;
      if (/^data:image\/jpe?g[;,]/i.test(raw)) return true;
      try {
        const url = new URL(raw, ownerDoc.baseURI);
        if (/\.jpe?g$/i.test(url.pathname)) return true;
      } catch {
        /* ignore malformed URLs */
      }
    }
    return false;
  }

  function encode(
    source:
      | HTMLImageElement
      | HTMLCanvasElement
      | ImageBitmap
      | HTMLVideoElement,
    w: number,
    h: number,
    warn?: (s: string) => void,
    mime: "image/png" | "image/jpeg" = "image/png",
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
      const ctx = c.getContext("2d")!;
      if (mime === "image/jpeg") {
        // JPEG has no alpha channel; opaque photo sources need a solid base so
        // antialiased edges do not turn black.
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, tw, th);
      }
      ctx.drawImage(source, 0, 0, tw, th);
      const data = (
        mime === "image/jpeg"
          ? c.toDataURL("image/jpeg", 0.9)
          : c.toDataURL("image/png")
      ).split(",")[1];
      if (!data) throw Error();
      return addAsset(data);
    } finally {
      c.width = 0;
      c.height = 0;
    }
  }

  async function readGraphicalSurface(
    el: Element,
    warn: (m: string) => void,
    geometry?: SurfaceGeometry,
    iframeLayer?: SampledFrame,
  ) {
    const surfaceGeometry = geometry ?? {
      bounds: () => el.getBoundingClientRect(),
      reveal: el,
      ...(el.localName === "iframe" ? { settleMs: 1400 } : {}),
    };
    const bounds = surfaceGeometry.bounds();
    const width = bounds.right - bounds.left;
    const height = bounds.bottom - bounds.top;
    const cachedSurface = surfaceCache.get(el);
    const previous =
      cachedSurface &&
      Math.abs(width - cachedSurface.width) <= 1 &&
      Math.abs(height - cachedSurface.height) <= 1
        ? cachedSurface.result
        : undefined;
    const report = (sample: SurfaceImage) => {
      if (sample.partial) {
        warn("Graphical surface partially captured; clipped or overlapping regions omitted");
      }
      return sample;
    };
    const fail = (detail: string) => {
      if (previous) {
        if (iframeLayer) delete iframeLayer[frameFailure];
        return report(previous);
      }
      const message = "Graphical surface capture failed: " + detail;
      if (iframeLayer) iframeLayer[frameFailure] = message;
      else {
        warn(message);
        truncationReasons.add(message);
      }
    };
    const nested = el.ownerDocument !== document;
    const independentFrame = nested && el.ownerDocument === ownerDoc;
    if (independentFrame && !options.stageSurface)
      return fail("the independent responsive frame is offscreen");
    const readSurface = options.readSurface;
    if (!readSurface) {
      options.surfaceNeedsCapture?.();
      return fail("the visible surface requires browser capture");
    }
    if (previous && !previous.partial) return previous;
    if (++surfaceAttempts > 24 || surfaceBytes >= 16 * 1024 * 1024)
      return fail("surface budget reached");
    const restoreOverlay = options.hideSurfaceOverlay?.();
    let releaseStage: (() => void) | undefined;
    let result;
    try {
      if (independentFrame) releaseStage = await options.stageSurface?.(el);
      const reveal =
        exploreScroll ||
        (fullPage &&
          !options.visible &&
          ["iframe", "video", "object", "embed", "canvas", "img"].includes(
            el.localName,
          ) &&
          !hasNestedScrollport(el));
      const sample = (settleMs: number) => nested
        ? captureFrameSurface(
            el,
            readSurface,
            signal,
            maxImageDimension,
            reveal,
            settleMs,
          )
        : captureSurface(
            el,
            readSurface,
            signal,
            maxImageDimension,
            reveal,
            { ...surfaceGeometry, settleMs },
          );
      result = await sample(surfaceGeometry.settleMs ?? 0);
      // A freshly staged child frame can still be painting on the first read.
      // Retry once while the same frame is visible, within the surface budget.
      if (!result && iframeLayer && !previous && el.isConnected && surfaceAttempts < 24) {
        signal.throwIfAborted();
        surfaceAttempts++;
        result = await sample(650);
      }
    } finally {
      releaseStage?.();
      restoreOverlay?.();
    }
    if (!result)
      return fail("visible pixels were blank, obscured, offscreen, or unavailable");
    if (previous && result.partial &&
        result.box.w * result.box.h < previous.box.w * previous.box.h)
      return report(previous);
    if (!indexes.has(result.data)) {
      const size = Math.ceil(result.data.length * 0.75);
      if (surfaceBytes + size > 16 * 1024 * 1024)
        return fail("surface budget reached");
      surfaceBytes += size;
    }
    if (iframeLayer) delete iframeLayer[frameFailure];
    if (width > 0 && height > 0) surfaceCache.set(el, { width, height, result });
    return report(result);
  }

  function hasNestedScrollport(el: Element) {
    for (
      let p = el.parentElement;
      p && p !== el.ownerDocument.body;
      p = p.parentElement
    ) {
      const s = p.ownerDocument.defaultView!.getComputedStyle(p);
      if (
        (s.overflowY !== "visible" && p.scrollHeight > p.clientHeight) ||
        (s.overflowX !== "visible" && p.scrollWidth > p.clientWidth)
      )
        return true;
    }
    return false;
  }

  function surfaceLayer(
    surface: SurfaceImage,
    name: string,
    map?: MapInfo,
  ): Layer {
    return {
      ...blank(),
      kind: "image",
      name,
      box: surface.box,
      asset: addAsset(surface.data),
      fit: "cover",
      floating: true,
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

  async function videoFrameAsset(
    video: HTMLVideoElement,
    warn: (s: string) => void,
  ): Promise<number | null> {
    try {
      if (
        video.readyState >= 2 &&
        video.videoWidth > 0 &&
        video.videoHeight > 0
      ) {
        return encode(
          video,
          video.videoWidth,
          video.videoHeight,
          warn,
          "image/jpeg",
        );
      }
    } catch {
      // A cross-origin video without CORS denies direct canvas reads.
    }
    try {
      const poster = video.poster;
      if (!poster) return null;
      const url = new URL(poster, ownerDoc.baseURI);
      if (
        url.protocol === "data:" ||
        url.protocol === "blob:" ||
        (url.origin === ownerWin.location.origin &&
          /^https?:$/.test(url.protocol) &&
          !url.username &&
          !url.password)
      ) {
        const local = new ownerWin.Image();
        local.src = url.href;
        await bounded(local.decode(), signal);
        if (local.naturalWidth > 0 && local.naturalHeight > 0)
          return encode(
            local,
            local.naturalWidth,
            local.naturalHeight,
            warn,
            isJpegSource(url.href) ? "image/jpeg" : "image/png",
          );
      }
    } catch {
      signal.throwIfAborted();
    }
    return null;
  }

  const retries = new Map<string, number>();
  async function image(img: HTMLImageElement, warn: (s: string) => void) {
    try {
      if (!img.complete || !img.naturalWidth) throw Error();
      return encode(
        img,
        img.naturalWidth,
        img.naturalHeight,
        warn,
        isJpegSource(img.currentSrc, img.src) ? "image/jpeg" : "image/png",
      );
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
      // Lazy or still-loading images (loading="lazy", parallax decorations,
      // images outside an intersection observer's trigger) can have a layout
      // box before the browser has fetched them. Read the bytes directly so
      // their real pixels replace an empty rectangle.
      try {
        const rawSrc = img.currentSrc || img.src;
        if (rawSrc) {
          const url = new URL(rawSrc, ownerDoc.baseURI);
          if (url.protocol === "data:" || url.protocol === "blob:") {
            const local = new ownerWin.Image();
            local.src = url.href;
            await bounded(local.decode(), signal);
            if (local.naturalWidth > 0 && local.naturalHeight > 0)
              return encode(
                local,
                local.naturalWidth,
                local.naturalHeight,
                warn,
                isJpegSource(url.href, rawSrc, img.currentSrc, img.src)
                  ? "image/jpeg"
                  : "image/png",
              );
          } else if (
            url.origin === ownerWin.location.origin &&
            /^https?:$/.test(url.protocol) &&
            !url.username &&
            !url.password
          ) {
            const response = await fetch(url, {
              signal,
              mode: "same-origin",
              cache: "force-cache",
              redirect: "error",
              referrerPolicy: "no-referrer",
            });
            if (response.ok) {
              const blob = await response.blob();
              if (blob.size && blob.size <= 24 * 1024 * 1024) {
                const objectUrl = URL.createObjectURL(blob);
                try {
                  const local = new ownerWin.Image();
                  local.src = objectUrl;
                  await bounded(local.decode(), signal);
                  if (local.naturalWidth > 0 && local.naturalHeight > 0)
                    return encode(
                      local,
                      local.naturalWidth,
                      local.naturalHeight,
                      warn,
                      /^image\/jpe?g/i.test(blob.type) ||
                        isJpegSource(url.href, img.currentSrc, img.src)
                        ? "image/jpeg"
                        : "image/png",
                    );
                } finally {
                  URL.revokeObjectURL(objectUrl);
                }
              }
            }
          }
        }
      } catch {
        signal.throwIfAborted();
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
          const result = await fetch(url, {
            signal,
            mode: "cors",
            credentials: "omit",
            referrerPolicy: "no-referrer",
            redirect: "error",
          });
          if (!result.ok) throw Error();
          const blob = await result.blob();
          // Image CDNs often serve public assets as application/octet-stream
          // or without a Content-Type; decoding the bytes is the real check.
          if (!blob.size || blob.size > 24 * 1024 * 1024) throw Error();
          const bitmap = await createImageBitmap(blob);
          try {
            const id = encode(
              bitmap,
              bitmap.width,
              bitmap.height,
              warn,
              /^image\/jpe?g/i.test(blob.type) || isJpegSource(url.href)
                ? "image/jpeg"
                : "image/png",
            );
            retries.set(url.href, id);
            return id;
          } finally {
            bitmap.close();
          }
        } catch {
          signal.throwIfAborted();
        }
      }
      // A rendered image whose pixels are CORS-tainted or served from a URL
      // the public retry must not touch (query strings, credentials, HTTP) is
      // still visible in the browser compositor. Capture that region instead
      // of leaving an empty rectangle.
      const rect = img.getBoundingClientRect();
      if (
        requestPublicImages &&
        img.complete &&
        img.naturalWidth > 0 &&
        img.currentSrc &&
        rect.width >= 8 &&
        rect.height >= 8
      ) {
        if (options.readSurface) {
          const surface = await readGraphicalSurface(img, warn);
          if (surface) {
            warn("Image captured visually from the browser compositor");
            return addAsset(surface.data);
          }
        } else if (options.surfaceNeedsCapture) {
          options.surfaceNeedsCapture();
          warn("Image pixels require browser capture");
          return null;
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
        const vector = await svgImageText(
          url.href,
          boxWidth,
          boxHeight,
          s,
          warn,
        );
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
          id = encode(
            local,
            local.naturalWidth,
            local.naturalHeight,
            warn,
            isJpegSource(url.href) ? "image/jpeg" : "image/png",
          );
        } else if (
          url.origin === ownerWin.location.origin &&
          /^https?:$/.test(url.protocol) &&
          !url.username &&
          !url.password
        ) {
          // A rendered CSS background is already in the page's cache, but the
          // isolated capture world's `only-if-cached` lookup can miss (a
          // cross-world AbortSignal and cache partitioning both fail it), so
          // fall back to a normal same-origin fetch of the same asset.
          const load = async (cache: RequestCache) => {
            const r = await fetch(url, {
              signal,
              mode: "same-origin",
              cache,
              redirect: "error",
              referrerPolicy: "no-referrer",
            });
            if (!r.ok) throw Error("HTTP " + r.status);
            const blob = await r.blob();
            // Servers often send images as application/octet-stream or with no
            // Content-Type; decoding the blob is the authoritative image check.
            if (!blob.size) throw Error("Empty response");
            const objectUrl = URL.createObjectURL(blob);
            try {
              const local = new ownerWin.Image();
              local.src = objectUrl;
              await bounded(local.decode(), signal);
              return encode(
                local,
                local.naturalWidth,
                local.naturalHeight,
                warn,
                /^image\/jpe?g/i.test(blob.type) || isJpegSource(url.href)
                  ? "image/jpeg"
                  : "image/png",
              );
            } finally {
              URL.revokeObjectURL(objectUrl);
            }
          };
          try {
            id = await load("only-if-cached");
          } catch (cacheError) {
            signal.throwIfAborted();
            id = await load("force-cache");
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
  const fontHintCache = new WeakMap<
    Document,
    ReturnType<typeof localFontHints>
  >();
  function fontHints(doc: Document) {
    let fonts = fontHintCache.get(doc);
    if (!fonts) {
      fonts = localFontHints(doc);
      fontHintCache.set(doc, fonts);
    }
    return fonts;
  }

  type ScrollTraversal = {
    steps: number;
    discovered: number;
    durationMs: number;
    truncated: boolean;
    restored: boolean;
    lazyLoaded: number;
    retained: number;
    itemIdentities: string[];
  };

  function scrollOffset(el: Element, isDocRoot: boolean, win: Window) {
    return isDocRoot
      ? {
          x: win.scrollX || win.pageXOffset || 0,
          y: win.scrollY || win.pageYOffset || 0,
        }
      : { x: el.scrollLeft, y: el.scrollTop };
  }

  function setScrollOffset(
    el: Element,
    isDocRoot: boolean,
    win: Window,
    x: number,
    y: number,
  ) {
    try {
      if (isDocRoot) {
        win.scrollTo({
          left: x,
          top: y,
          behavior: "instant" as ScrollBehavior,
        });
      } else if (typeof (el as HTMLElement).scrollTo === "function") {
        (el as HTMLElement).scrollTo({
          left: x,
          top: y,
          behavior: "instant" as ScrollBehavior,
        });
      } else {
        el.scrollLeft = x;
        el.scrollTop = y;
      }
    } catch {
      try {
        el.scrollLeft = x;
        el.scrollTop = y;
      } catch {
        /* Scroll restoration is best effort. */
      }
    }
  }

  function scrollItemElements(el: Element): Element[] {
    const items = Array.from(
      el.querySelectorAll(
        ':scope > [role="listitem"], :scope > li, :scope > article, :scope > [data-index], :scope > [data-testid]',
      ),
    );
    if (items.length > 1) return items;
    const direct = Array.from(el.children);
    if (direct.length === 1 && direct[0].children.length > 1) {
      return Array.from(direct[0].children);
    }
    return direct;
  }

  // Snapshot while mounted. The parent owns its records, including rows recycled
  // before the final walk. Key by logical index or content-space slot, never text alone.
  type Snapshot = {
    source: Element;
    layers: Layer[];
    key: string;
    signature: string;
    documentSource: boolean;
    /** Snapshot was taken while a scroll reveal in this subtree was still pending. */
    pending?: boolean;
  };
  const retained = new WeakMap<Element, Map<string, Snapshot>>();
  const snapshotParents = new WeakSet<Element>();
  const logicalIndex = (child: Element) =>
    child.getAttribute("data-index") ??
    child.getAttribute("aria-rowindex") ??
    child.getAttribute("aria-posinset") ??
    child.getAttribute("data-key");
  const slotKey = (child: Element, x: number, y: number) => {
    const index = logicalIndex(child);
    return index != null
      ? child.localName + "#" + index
      : child.localName + "@" + Math.round(x) + "," + Math.round(y);
  };
  let traversalStart = 0;
  let retainedCount = 0;

  async function traverseScrollable(
    el: Element,
    isDocRoot: boolean,
    win: Window,
    horizontal: boolean,
    vertical: boolean,
    container: Element,
  ): Promise<ScrollTraversal> {
    const started = performance.now();
    traversalStart ||= started;
    const saved = scrollOffset(el, isDocRoot, win);
    const identityOrder: string[] = [];
    const lazy = new Set<HTMLImageElement>();
    let truncated = false,
      steps = 0,
      kept = 0;
    const viewport = () => ({
      w: isDocRoot ? win.innerWidth : el.clientWidth,
      h: isDocRoot ? win.innerHeight : el.clientHeight,
    });
    const limit = (message: string) => {
      truncated = scrollClamped = true;
      warnings.add(message);
      truncationReasons.add(message);
    };
    const expired = () =>
      performance.now() - traversalStart >= maxScrollDurationMs;
    /**
     * Entrance libraries such as AOS add their visible class from a scroll
     * listener and animate over a delayed transition. A section can therefore
     * be in view while its text is still `opacity: 0`. Flag those subtrees so
     * the traversal re-snapshots them once the reveal has actually finished
     * instead of freezing an empty section into the final tree.
     */
    const pendingReveal = (root: Element) => {
      const stack: Element[] = [root];
      let seen = 0;
      while (stack.length && seen++ < 600) {
        const node = stack.pop()!;
        if (node.matches(excluded) || node.matches("svg,script,style")) continue;
        const cs = win.getComputedStyle(node);
        if (cs.display === "none" || cs.visibility === "hidden") continue;
        const r = node.getBoundingClientRect();
        if (r.width && r.height) {
          const opacity = Number(cs.opacity);
          if (opacity < 0.99) {
            // Only count elements that an entrance library is expected to
            // reveal. Permanently hidden children (collapsed menus, inactive
            // slides with visibility:hidden) are already excluded above.
            const animated =
              node.matches(
                "[data-aos]:not(.aos-animate),.aos-init:not(.aos-animate),[data-animate],[data-scroll],[data-reveal],.reveal,[class*=reveal i],[class*=fade i],[class*=slide-in i],[class*=zoom-in i],[data-settle='armed'] [data-settle-item]",
              ) ||
              (cs.animationName && cs.animationName !== "none") ||
              node.getAnimations().length > 0;
            const text = (node as HTMLElement).innerText?.trim();
            if (
              animated &&
              ((text && text.length > 0) ||
                node.querySelector("img,picture,svg,iframe,canvas,video,object,embed"))
            )
              return true;
          }
        }
        for (const child of Array.from(node.children)) stack.push(child);
      }
      return false;
    };
    const collect = async (parent: Element, depth = 0) => {
      const { w, h } = viewport();
      const bounds = el.getBoundingClientRect();
      const l = isDocRoot ? 0 : bounds.left,
        t = isDocRoot ? 0 : bounds.top;
      const slots = new Map<string, number>();
      for (const child of Array.from(parent.children)) {
        signal.throwIfAborted();
        if (
          child.matches(excluded) ||
          child.matches("dialog:not([open]),[hidden]")
        )
          continue;
        const b = child.getBoundingClientRect();
        if (
          !b.width ||
          !b.height ||
          b.bottom <= t ||
          b.top >= t + h ||
          b.right <= l ||
          b.left >= l + w
        )
          continue;
        const style = win.getComputedStyle(child);
        if (
          style.position === "fixed" ||
          style.position === "sticky" ||
          style.display === "none" ||
          style.visibility !== "visible" ||
          !Number(style.opacity) ||
          style.contentVisibility === "hidden"
        )
          continue;
        const scrollable = /auto|scroll/.test(
          style.overflowX + " " + style.overflowY,
        );
        // Descend through tall virtual spacers and document wrappers. Leave
        // nested scrollports to visit(), which runs their own traversal.
        if (
          !scrollable &&
          depth < 16 &&
          child.children.length &&
          (b.height > h * 1.1 || b.width > w * 1.1) &&
          !child.matches("svg,iframe,.pin-spacer") &&
          !child.closest("svg") &&
          !Array.from(child.childNodes).some(
            (n) => n.nodeType === 3 && n.textContent?.trim(),
          )
        ) {
          await collect(child, depth + 1);
          continue;
        }
        // The next step overlaps by 20%. Let entrance observers see a section
        // before freezing the first few pixels of it at the viewport edge.
        if (
          isDocRoot &&
          vertical &&
          b.top > t + h * 0.81 &&
          win.scrollY + h < el.scrollHeight - 1
        )
          continue;
        const p = parent.getBoundingClientRect();
        const ox =
          p.left - (parent === container && !isDocRoot ? el.scrollLeft : 0);
        const oy =
          p.top - (parent === container && !isDocRoot ? el.scrollTop : 0);
        const slot = slotKey(child, b.left - ox, b.top - oy);
        const ord = slots.get(slot) ?? 0;
        slots.set(slot, ord + 1);
        const key = slot + ":" + ord;
        const records = retained.get(parent) ?? new Map<string, Snapshot>();
        const signature = elementIdentity(child);
        const previous = records.get(key);
        const pendingNow = pendingReveal(child);
        const documentSource = isDocRoot && logicalIndex(child) == null;
        if (previous?.signature === signature) {
          // Re-take a snapshot that was frozen mid-reveal once the reveal has
          // finished; otherwise keep the first one.
          if (!(previous.pending && !pendingNow)) continue;
        }
        // A moving animation on a persistent node is still one source. The
        // signature includes class names, and entrance libraries add their
        // visible class mid-traversal, so a document section is matched by its
        // live element reference instead of its mutable signature.
        const priorEntry = [...records.entries()].find(
          ([, r]) =>
            r.source === child &&
            (r.key === key || (r.documentSource && documentSource)),
        );
        if (priorEntry) {
          if (!(priorEntry[1].pending && !pendingNow)) continue;
        }
        const addsRecord = !priorEntry && !previous;
        if ((addsRecord && retainedCount >= maxScrollItems) || count >= maxNodes || expired()) {
          const reason =
            addsRecord && retainedCount >= maxScrollItems
              ? "Scroll item budget (" + maxScrollItems + ")"
              : count >= maxNodes
                ? "Node limit (" + maxNodes + ")"
                : "Scroll duration limit (" + maxScrollDurationMs + " ms)";
          limit(reason + " reached. Capture remaining sections separately.");
          return;
        }
        const layers = await visit(
          child,
          ox,
          oy,
          false,
          true,
          undefined,
          parent.ownerDocument,
          win,
        );
        if (!layers.length) continue;
        // Replace a reveal snapshot only after its new layers are available.
        if (priorEntry && priorEntry[0] !== key) {
          records.delete(priorEntry[0]);
          if (previous) retainedCount--;
        }
        if (addsRecord) {
          retainedCount++;
          kept++;
          identityOrder.push(signature);
        }
        records.set(key, {
          source: child,
          layers,
          key,
          signature,
          documentSource,
          pending: pendingNow,
        });
        retained.set(parent, records);
        for (
          let ancestor: Element | null = parent;
          ancestor && ancestor !== container;
          ancestor = ancestor.parentElement
        )
          snapshotParents.add(ancestor);
      }
    };
    // Entrance libraries cache element offsets when they initialise. Inside a
    // freshly loaded frame (multi-size capture) those caches can lag the real
    // layout by a full viewport, so sections only reveal one step after they
    // are already passing out of view. Ask the common libraries to recompute
    // their positions before scanning.
    try {
      const revealWin = win as unknown as {
        AOS?: { refresh?: () => void };
        ScrollTrigger?: { refresh?: () => void };
      };
      if (typeof revealWin.AOS?.refresh === "function") revealWin.AOS.refresh();
      if (typeof revealWin.ScrollTrigger?.refresh === "function")
        revealWin.ScrollTrigger.refresh();
    } catch {
      /* a library refresh must never abort the capture */
    }
    try {
      let y = 0;
      scan: while (true) {
        let x = 0;
        while (true) {
          signal.throwIfAborted();
          if (
            steps >= maxScrollSteps ||
            deepScrollStats.steps >= maxScrollSteps * 8 ||
            expired()
          ) {
            limit(
              "Lazy scroll budget reached. Capture remaining content separately.",
            );
            break scan;
          }
          steps++;
          deepScrollStats.steps++;
          setScrollOffset(el, isDocRoot, win, x, y);
          // Wait for entrance reveals (AOS-style transitions commonly delay
          // 300–1500 ms and run for 1000 ms) before snapshotting this scroll
          // position. Capturing mid-transition froze sections at partial
          // opacity and dropped the still-transparent ones as empty gaps.
          const outcome = await settleForCapture(win, container, signal, {
            scrolling: true,
            capMs: Math.max(
              1,
              Math.min(
                scrollSettleCapMs,
                maxScrollDurationMs - (performance.now() - traversalStart),
              ),
            ),
          });
          if (!outcome.settled) {
            settleOutcome.settledTimedOut = true;
            settleOutcome.settled = false;
            warnings.add(
              "Scroll position did not settle. Captured available content.",
            );
          }
          for (const img of container.querySelectorAll<HTMLImageElement>(
            "img[loading=lazy]",
          ))
            if (img.complete && img.naturalWidth)
              lazy.add(img as HTMLImageElement);
          await collect(container);
          if (truncated) break scan;
          const { w, h } = viewport();
          const maxX = horizontal
            ? Math.max(0, Math.min(el.scrollWidth, maxScrollExtent) - w)
            : 0;
          const maxY = vertical
            ? Math.max(0, Math.min(el.scrollHeight, maxScrollExtent) - h)
            : 0;
          if (x < maxX) {
            x = Math.min(maxX, x + Math.max(1, Math.floor(w * 0.8)));
            continue;
          }
          if (y >= maxY) break scan;
          y = Math.min(maxY, y + Math.max(1, Math.floor(h * 0.8)));
          break;
        }
      }
      // Dedicated pass for direct children that were never snapshotted or that
      // were captured while an entrance reveal was still pending (AOS position
      // caches can lag one scroll step, especially in a freshly loaded frame).
      if (!truncated) {
        const vh = viewport().h;
        const records = retained.get(container) ?? new Map<string, Snapshot>();
        const cleanupSlots = new Map<string, number>();
        for (const child of Array.from(container.children)) {
          if (signal.aborted || truncated || expired() || count >= maxNodes) break;
          if (child.matches(excluded) || child.matches("dialog:not([open]),[hidden]"))
            continue;
          const style = win.getComputedStyle(child);
          if (style.display === "none" || style.visibility !== "visible") continue;
          // A tall wrapper whose rows were already snapshotted by the recursive
          // collect pass owns those records; it is not a missing snapshot.
          if (snapshotParents.has(child)) continue;
          let b = child.getBoundingClientRect();
          if (!b.width || !b.height) continue;
          const currentP = container.getBoundingClientRect();
          const curOx = currentP.left - (!isDocRoot ? el.scrollLeft : 0);
          const curOy = currentP.top - (!isDocRoot ? el.scrollTop : 0);
          const slot = slotKey(child, b.left - curOx, b.top - curOy);
          const ord = cleanupSlots.get(slot) ?? 0;
          cleanupSlots.set(slot, ord + 1);
          const key = slot + ":" + ord;
          const signature = elementIdentity(child);
          const previous = records.get(key);
          const documentSource = isDocRoot && logicalIndex(child) == null;
          const sameSource = [...records.entries()].find(
            ([, r]) => r.source === child && (r.key === key || (r.documentSource && documentSource)),
          );
          if (sameSource && !sameSource[1].pending) continue;
          if (previous && previous.signature !== signature) continue;
          if (!sameSource && !previous && retainedCount >= maxScrollItems) continue;
          const offset = scrollOffset(el, isDocRoot, win);
          const docTop = b.top + offset.y;
          // Do not resurrect sections below the traversal cap in the cleanup
          // pass: they were never scrolled through, and keeping them would
          // enlarge the root frame past the captured range.
          if (
            isDocRoot &&
            vertical &&
            el.scrollHeight > maxScrollExtent &&
            docTop >= maxScrollExtent
          )
            continue;
          const maxY = vertical
            ? Math.max(0, Math.min(el.scrollHeight, maxScrollExtent) - vh)
            : offset.y;
          const sectionStep = Math.max(1, Math.floor(vh * 0.8));
          const steps = Math.max(1, Math.ceil(b.height / sectionStep));
          for (let step = 0; step < steps; step++) {
            if (expired()) break;
            const target = Math.max(0, Math.min(maxY, docTop + step * sectionStep - (step === steps - 1 ? Math.max(0, vh - b.height) : 0)));
            setScrollOffset(el, isDocRoot, win, horizontal ? offset.x : 0, target);
            const outcome = await settleForCapture(win, container, signal, {
              scrolling: true,
              capMs: Math.max(
                1,
                Math.min(
                  scrollSettleCapMs,
                  maxScrollDurationMs - (performance.now() - traversalStart),
                ),
              ),
            });
            if (!outcome.settled) {
              settleOutcome.settledTimedOut = true;
              settleOutcome.settled = false;
            }
          }
          const p2 = container.getBoundingClientRect();
          const ox = p2.left - (!isDocRoot ? el.scrollLeft : 0);
          const oy = p2.top - (!isDocRoot ? el.scrollTop : 0);
          b = child.getBoundingClientRect();
          const layers = await visit(
            child,
            ox,
            oy,
            false,
            true,
            undefined,
            container.ownerDocument,
            win,
          );
          if (!layers.length) continue;
          if (sameSource && sameSource[0] !== key) {
            records.delete(sameSource[0]);
            if (previous) retainedCount--;
          }
          if (!previous && !sameSource) {
            retainedCount++;
            kept++;
            identityOrder.push(signature);
          }
          records.set(key, {
            source: child,
            layers,
            key,
            signature,
            documentSource,
            pending: pendingReveal(child),
          });
          retained.set(container, records);
        }
      }
    } finally {
      setScrollOffset(el, isDocRoot, win, saved.x, saved.y);
      await new Promise((resolve) => setTimeout(resolve, 32));
    }
    const offset = scrollOffset(el, isDocRoot, win);
    const restored =
      Math.abs(offset.x - saved.x) <= 1 && Math.abs(offset.y - saved.y) <= 1;
    if (!restored)
      warnings.add("Original scroll position could not be restored exactly.");
    return {
      steps,
      discovered: identityOrder.length,
      retained: kept,
      durationMs: Math.round(performance.now() - started),
      truncated,
      restored,
      lazyLoaded: lazy.size,
      itemIdentities: identityOrder,
    };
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
    if (count >= maxNodes && !snapshotParents.has(el)) {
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
    if (el.matches("dialog:not([open]),[hidden]")) {
      textSkipped.displayNone += countTextDescendants(el);
      return [];
    }
    if (el.localName === "input" || el.localName === "textarea") {
      const field = el as HTMLInputElement | HTMLTextAreaElement;
      const inputType =
        el.localName === "input" ? (field as HTMLInputElement).type : "textarea";
      const placeholder = el.getAttribute("placeholder") ?? "";
      const supportsPlaceholder =
        el.localName === "textarea" ||
        ["text", "search", "email", "url", "tel", "password", "number"].includes(
          inputType,
        );
      if (
        supportsPlaceholder &&
        placeholder.trim() &&
        !field.value &&
        !el.matches(
          "[data-private], form [autocomplete], [data-to-figma-overlay]",
        )
      ) {
        const fieldStyle = parentWin.getComputedStyle(el);
        const fieldBox = el.getBoundingClientRect();
        if (
          fieldStyle.display !== "none" &&
          fieldStyle.visibility === "visible" &&
          +fieldStyle.opacity > 0 &&
          fieldBox.width > 0 &&
          fieldBox.height > 0 &&
          !outsideClip(fieldBox, clip)
        ) {
          const name = labelFor(el);
          const warn = (m: string) => warnings.add(name + " · " + m);
          const appeared = appearance(fieldStyle, warn, fieldBox);
          const backdrop = await background(
            fieldStyle,
            !!appeared.gradient,
            warn,
            fieldBox.width,
            fieldBox.height,
          );
          const placeholderStyle = parentWin.getComputedStyle(
            el,
            "::placeholder",
          );
          const text =
            el.localName === "input"
              ? placeholder.replace(/\s+/g, " ").trim()
              : placeholder
                  .replace(/\r\n?/g, "\n")
                  .replace(/[ \t]+/g, " ")
                  .trim();
          const line =
            px(placeholderStyle.height) ||
            px(placeholderStyle.lineHeight) ||
            px(placeholderStyle.fontSize) * 1.2;
          const placeholderStyleText = textStyle(
            placeholderStyle,
            line,
            fontHints(parentDoc),
            warn,
          );
          const placeholderColor = resolveTextColor(placeholderStyle, warn);
          if (
            text &&
            placeholderStyleText.size > 0 &&
            line > 0 &&
            placeholderColor.a > 0.001
          ) {
            const fieldBorder = [
              fieldStyle.borderTopWidth,
              fieldStyle.borderRightWidth,
              fieldStyle.borderBottomWidth,
              fieldStyle.borderLeftWidth,
            ].map(px);
            const fieldPad = [
              fieldStyle.paddingTop,
              fieldStyle.paddingRight,
              fieldStyle.paddingBottom,
              fieldStyle.paddingLeft,
            ].map(px);
            const contentW = Math.max(
              1,
              fieldBox.width -
                fieldBorder[1] -
                fieldBorder[3] -
                fieldPad[1] -
                fieldPad[3],
            );
            const contentH = Math.max(
              1,
              fieldBox.height -
                fieldBorder[0] -
                fieldBorder[2] -
                fieldPad[0] -
                fieldPad[2],
            );
            const innerX = fieldBorder[3] + fieldPad[3];
            const innerY =
              el.localName === "input"
                ? fieldBorder[0] +
                  fieldPad[0] +
                  Math.max(0, (contentH - line) / 2)
                : fieldBorder[0] + fieldPad[0];
            const placeholderLines = Math.max(1, text.split("\n").length);
            const textH =
              el.localName === "input"
                ? line
                : Math.min(contentH, line * placeholderLines);
            const placeholderLayer: Layer = {
              ...blank(),
              kind: "text",
              name: text.slice(0, 50),
              box: { x: innerX, y: innerY, w: contentW, h: textH },
              opacity:
                +placeholderStyle.opacity > 0
                  ? Math.min(1, +placeholderStyle.opacity)
                  : 1,
              text: {
                ...placeholderStyleText,
                color: placeholderColor,
                value: text,
                align: textAlignment(placeholderStyle),
              },
            };
            return [
              {
                ...blank(),
                ...appeared,
                ...(backdrop ? { background: backdrop } : {}),
                kind: "frame",
                name,
                box: {
                  x: fieldBox.left - left,
                  y: fieldBox.top - top,
                  w: fieldBox.width,
                  h: fieldBox.height,
                },
                opacity: +fieldStyle.opacity,
                clip: true,
                flow: "free",
                children: [placeholderLayer],
              },
            ];
          }
        }
      }
    }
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
    if (+s.opacity === 0) {
      textSkipped.opacity0 += countTextDescendants(el);
      return [];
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
    let b = el.getBoundingClientRect();
    // Some document roots (for example YouTube's <body>) have a zero-height
    // border box and delegate the scrollport to the html element while their
    // fixed/absolute app shell still paints the whole page. Use the real
    // scrollport as the minimum root box so the root is not treated as a
    // clipped zero-size element.
    const documentRoot =
      el === parentDoc.body || el === parentDoc.documentElement;
    if (documentRoot) {
      const scrollEl = parentDoc.scrollingElement || parentDoc.documentElement;
      const minW = scrollEl.clientWidth || parentWin.innerWidth;
      const minH = scrollEl.clientHeight || parentWin.innerHeight;
      const htmlStyle =
        el === parentDoc.body
          ? parentWin.getComputedStyle(parentDoc.documentElement)
          : null;
      const htmlHasPaint =
        !!htmlStyle &&
        (color(htmlStyle.backgroundColor).a > 0 ||
          (!!htmlStyle.backgroundImage && htmlStyle.backgroundImage !== "none"));
      const styledInsetBody =
        el === parentDoc.body &&
        htmlHasPaint &&
        b.width > 0.5 &&
        b.height > 0.5 &&
        (b.left + parentWin.scrollX > 0.75 ||
          b.top + parentWin.scrollY > 0.75 ||
          b.left + parentWin.scrollX < -0.75 ||
          b.top + parentWin.scrollY < -0.75);
      if (!styledInsetBody && (b.width < minW || b.height < minH))
        b = new DOMRect(
          b.left,
          b.top,
          Math.max(b.width, minW),
          Math.max(b.height, minH - Math.max(0, b.top + parentWin.scrollY)),
        );
    }
    // GSAP/ScrollTrigger reserves scroll distance with a synthetic pin-spacer
    // wrapper (for example padding-bottom: 800px). That range is animation
    // space, not visual layout: in a static capture it becomes an empty band
    // when the pinned section returns to its resting transform. Collapse the
    // spacer to its content box so following sections flow without a fake gap.
    let pinSpacerRemoved = 0;
    if (
      /(?:^|\s)pin-spacer(?:\s|$)/.test(
        typeof el.className === "string" ? el.className : "",
      ) &&
      el.childElementCount === 1
    ) {
      const padTop = parseFloat(s.paddingTop) || 0;
      const padBottom = parseFloat(s.paddingBottom) || 0;
      const contentHeight = b.height - padTop - padBottom;
      if ((padTop > 0.5 || padBottom > 0.5) && contentHeight > 0) {
        pinSpacerRemoved = b.height - contentHeight;
        b = new DOMRect(b.left, b.top + padTop, b.width, contentHeight);
        warnFor(el)("Scroll-pin spacer collapsed to its pinned section");
      }
    }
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
            const layer = surfaceLayer(
              surface,
              "Map tiles",
              mapInfoOf(el, parentWin, "tile"),
            );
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
      if (
        hasBox &&
        !documentRoot &&
        ((!b.width && s.overflowX !== "visible") ||
          (!b.height && s.overflowY !== "visible") ||
          /\b(paint|strict|content)\b/.test(s.contain))
      )
        return [];
      const children: Layer[] = [];
      for (const child of composedChildren(el)) {
        if (child.nodeType === 3) {
          children.push(
            ...lines(
              child as Text,
              parentWin.getComputedStyle((child as Text).parentElement ?? el),
              parentDoc,
              left,
              top,
              warnFor(el),
              clip,
              fontHints(parentDoc),
            ),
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
      const boxLeft = b.left - left;
      const boxTop = b.top - top;
      const boxRight = b.right - left;
      const boxBottom = b.bottom - top;
      const childLeft = Math.min(...children.map((n) => n.box.x));
      const childTop = Math.min(...children.map((n) => n.box.y));
      const childRight = Math.max(
        ...children.map((n) => n.box.x + n.box.w),
      );
      const childBottom = Math.max(
        ...children.map((n) => n.box.y + n.box.h),
      );
      // A zero-size axis has no painted extent. Do not let its distant flow
      // anchor stretch a wrapper around fixed/floating descendants.
      const x = b.width ? Math.min(boxLeft, childLeft) : childLeft;
      const y = b.height ? Math.min(boxTop, childTop) : childTop;
      const w =
        Math.max(b.width ? boxRight : childRight, childRight) - x;
      const h =
        Math.max(b.height ? boxBottom : childBottom, childBottom) - y;
      return [
        {
          ...blank(),
          kind: "frame",
          name: labelFor(el),
          positioning: ([
            "static",
            "relative",
            "absolute",
            "fixed",
            "sticky",
          ].includes(s.position)
            ? s.position
            : "static") as
            | "static"
            | "relative"
            | "absolute"
            | "fixed"
            | "sticky",
          identity: elementIdentity(el),
          box: { x, y, w, h },
          opacity: Number(s.opacity),
          floating: ["absolute", "fixed", "sticky"].includes(s.position) ||
            ((!b.width || !b.height) && children.every(child => child.floating)),
          flow: "infer",
          children: children.map((child) => ({
            ...child,
            box: { ...child.box, x: child.box.x - x, y: child.box.y - y },
          })),
        },
      ];
    }
    if (!isRoot && outsideClip(b, clip)) {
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
        (isSkeletonClassString(clsStr) &&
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
    const appeared = appearance(s, warn, b);

    const wrapperScore = (() => {
      let score = 0;
      if (
        el.localName === "div" ||
        el.localName === "section" ||
        el.localName === "span"
      )
        score += 2;
      if (el.childElementCount === 1) score += 3;
      else if (el.childElementCount === 0) score += 1;
      if (!s.backgroundColor || s.backgroundColor === "rgba(0, 0, 0, 0)")
        score += 2;
      if (!s.border || s.border === "none") score += 1;
      if (!s.boxShadow || s.boxShadow === "none") score += 1;
      if (!s.borderRadius || s.borderRadius === "0px") score += 1;
      if (!s.padding || s.padding === "0px") score += 1;
      if (!s.margin || s.margin === "0px") score += 1;
      if (s.display === "flex" || s.display === "grid" || s.display === "block")
        score -= 3;
      if (el.classList.length > 0) score -= 2;
      if (el.id) score -= 3;
      if (el.getAttribute("role")) score -= 2;
      if (el.getAttribute("aria-label")) score -= 2;
      if (
        el.querySelector(
          "[data-private], [role=button], a, button, input, textarea, select",
        )
      )
        score -= 5;
      return score;
    })();
    const mapInfo = mapInfoOf(el, parentWin);
    const base = {
      widthPolicy: sizing("width"),
      heightPolicy: sizing("height"),
      role,
      positioning: ([
        "static",
        "relative",
        "absolute",
        "fixed",
        "sticky",
      ].includes(s.position)
        ? s.position
        : "static") as "static" | "relative" | "absolute" | "fixed" | "sticky",
      identity: elementIdentity(el),
      interactiveState,
      ...(mapInfo ? { map: mapInfo } : {}),
      ...appeared,
      ...(pinSpacerRemoved ? { pinSpacerRemoved } : {}),
      name,
      box: { x: b.left - left, y: b.top - top, w: b.width, h: b.height },
      wrapperScore,
    };
    // Read style and geometry before waiting for asset decoding.
    const backdrop = await background(
      s,
      !!appeared.gradient,
      warn,
      b.width,
      b.height,
    );
    if (el instanceof HTMLCanvasElement || el.localName === "canvas") {
      let asset: number | null = null;
      try {
        const c = el as HTMLCanvasElement;
        if (hasCanvasPixels(c)) asset = encode(c, c.width, c.height, warn);
      } catch {
        /* The backing canvas can be origin-tainted. */
      }
      if (asset === null) {
        const visual = await readGraphicalSurface(el, warn);
        if (visual)
          warn("Canvas captured visually from the browser compositor");
        return [
          {
            ...base,
            kind: "frame",
            flow: "free",
            clip: true,
            name: name === "canvas" ? "Canvas" : name,
            children: visual
              ? [
                  surfaceLayer(
                    visual,
                    "Canvas surface",
                    mapInfoOf(el, parentWin, "surface"),
                  ),
                ]
              : [],
          },
        ];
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
        const vector = await svgImageText(
          imgEl.currentSrc,
          b.width,
          b.height,
          s,
          warn,
        );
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
        ? gridAutoFlow === "row" || gridAutoFlow === "column"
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
      documentFlow:
        !flex &&
        !grid &&
        !isTable &&
        /^(block|flow-root|list-item)$/.test(s.display) &&
        s.writingMode === "horizontal-tb"
          ? true
          : undefined,
      children: [],
    };
    options.elementLayers?.set(el, node);
    if (flex) {
      node.rowGap = px(s.rowGap);
      node.columnGap = px(s.columnGap);
      node.justify =
        s.justifyContent === "space-between"
          ? "between"
          : alignment(s.justifyContent);
      node.align = alignment(s.alignItems);
      node.flexWrap = (
        ["nowrap", "wrap", "wrap-reverse"].includes(flexWrap)
          ? flexWrap
          : "nowrap"
      ) as "nowrap" | "wrap" | "wrap-reverse";
      node.flexDirection = (
        ["row", "row-reverse", "column", "column-reverse"].includes(
          flexDirection,
        )
          ? flexDirection
          : "row"
      ) as "row" | "row-reverse" | "column" | "column-reverse";
    }
    if (grid) {
      node.rowGap = px(s.rowGap);
      node.columnGap = px(s.columnGap);
      node.gridAutoFlow = (
        ["row", "column", "dense", "row dense", "column dense"].includes(
          gridAutoFlow,
        )
          ? gridAutoFlow
          : "row"
      ) as "row" | "column" | "dense" | "row dense" | "column dense";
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
      const rows = Array.from(
        el.querySelectorAll("tr"),
      ) as HTMLTableRowElement[];
      const thead = el.querySelector("thead");
      const tbody = el.querySelector("tbody");
      const tfoot = el.querySelector("tfoot");
      if (rows.length > 0) {
        node.flow = "column";
        node.isTable = true;
        node.tableRows = rows.length;
        node.tableColumns = Math.max(...rows.map((r) => r.cells.length));
      }
    }
    if (containerName) node.containerName = containerName;
    if (containerType) node.containerType = containerType;

    if (el.matches("video,object,embed")) {
      const tag = el.localName;
      const label = tag === "video" ? "Video" : tag === "object" ? "Object" : "Embed";
      if (node.name === tag) node.name = label;
      node.clip = true;
      if (b.width >= 8 && b.height >= 8) {
        if (options.readSurface) {
          const surface = await readGraphicalSurface(el, warn);
          if (surface) {
            node.children.push(
              surfaceLayer(
                surface,
                label + " surface",
                mapInfoOf(el, parentWin, "surface"),
              ),
            );
            warn(
              tag === "video"
                ? "Video frame captured visually in a native image fill"
                : "Embedded media captured visually in a native image fill",
            );
            return [node];
          }
        }
        if (tag === "video") {
          const asset = await videoFrameAsset(el as HTMLVideoElement, warn);
          if (asset !== null) {
            node.children.push({
              ...blank(),
              kind: "image",
              name: "Video frame",
              box: { x: 0, y: 0, w: b.width, h: b.height },
              asset,
              fit: "cover",
              children: [],
            });
            warn("Video frame captured as a native image fill");
            return [node];
          }
        }
        if (!options.readSurface && options.surfaceNeedsCapture) {
          options.surfaceNeedsCapture();
          warn("Embedded media pixels require browser capture");
          return [node];
        }
        warn("Embedded media host omitted");
      }
      return [node];
    }

    if (el.localName === "iframe") {
      const frame = el as HTMLIFrameElement;
      const mapFrame = isMapFrame(frame);
      if (iframeHasPendingSource(frame)) {
        await waitForIframeSource(frame, signal);
        signal.throwIfAborted();
      }
      try {
        if (iframeHasPendingSource(frame))
          throw Error("Iframe source is still loading");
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
                node.children.push(
                  surfaceLayer(
                    visual,
                    "Map surface",
                    mapInfoOf(frame, parentWin, "surface"),
                  ),
                );
                warn("Embedded map captured visually in a native image fill");
                return [node];
              }
            } else {
              unreadableFrameSurfaces.add(parentDoc);
              const message =
                "Graphical surface capture failed inside a nested frame";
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
      node.clip = true;
      const src = frame.src || frame.getAttribute("src") || "";
      const videoEmbed =
        /(?:youtube\.com|youtu\.be|vimeo\.com|wistia\.(?:com|net)|loom\.com|brightcove|jwplayer|videojs|player\.)/i.test(
          src,
        );
      if (mapFrame) {
        if (node.name === "iframe") node.name = "Map";
      } else if (videoEmbed) {
        if (node.name === "iframe") node.name = "Video embed";
      } else if (node.name === "iframe") {
        node.name = "Embedded frame";
      }
      if (b.width >= 8 && b.height >= 8) {
        const surface = await readGraphicalSurface(frame, warn, undefined, node);
        if (surface) {
          node.children.push(
            surfaceLayer(
              surface,
              mapFrame
                ? "Map surface"
                : videoEmbed
                  ? "Video embed surface"
                  : "Embedded frame surface",
              mapInfoOf(frame, parentWin, "surface"),
            ),
          );
          warn(
            mapFrame
              ? "Embedded map captured visually in a native image fill"
              : "Inaccessible iframe captured visually in a native image fill",
          );
          return [node];
        }

      }
      return [node];
    }

    const pseudoTexts: PseudoTextEntry[] = [];
    for (const pseudo of ["::before", "::after"] as const) {
      const pseudoStyle = parentWin.getComputedStyle(el, pseudo);
      const pseudoContent = pseudoStyle.content;
      if (!pseudoContent || pseudoContent === "none" || pseudoContent === "normal")
        continue;
      const parsed = parseGeneratedContent(pseudoContent);
      const text = parsed ?? "";
      const visible =
        pseudoStyle.display !== "none" &&
        pseudoStyle.visibility === "visible" &&
        +pseudoStyle.opacity > 0;
      if (visible && text.trim() !== "") {
        const line =
          px(pseudoStyle.height) ||
          px(pseudoStyle.lineHeight) ||
          px(pseudoStyle.fontSize) * 1.2;
        const style = textStyle(
          pseudoStyle,
          line,
          fontHints(parentDoc),
          warn,
        );
        if (style.size > 0 && style.line > 0 && style.color.a > 0.001) {
          pseudoTexts.push({
            pseudo,
            text,
            style,
            computed: pseudoStyle,
            line,
          });
          continue;
        }
      }
      const hasUnsupportedText =
        parsed === undefined
          ? pseudoContent.replace(/^["']|["']$/g, "").trim() !== ""
          : parsed.trim() !== "";
      if (
        (visible && hasUnsupportedText) ||
        pseudoElementPaints(pseudoStyle)
      ) {
        warn(pseudo + " omitted");
      }
    }
    const scrollingEl =
      el === parentDoc.body || el === parentDoc.documentElement
        ? parentDoc.scrollingElement || el
        : el;
    const isDocRoot = el === parentDoc.body || el === parentDoc.documentElement;
    const viewW = isDocRoot ? parentWin.innerWidth : el.clientWidth;
    const viewH = isDocRoot ? parentWin.innerHeight : el.clientHeight;
    const pageFlow = isDocRoot && fullPage && parentDoc === ownerDoc;
    const hasHorizontal =
      scrollingEl.scrollWidth > viewW + 1 &&
      (isDocRoot ? s.overflowX !== "hidden" : /auto|scroll/.test(s.overflowX));
    const hasVertical =
      scrollingEl.scrollHeight > viewH + 1 &&
      (isDocRoot ? s.overflowY !== "hidden" : /auto|scroll/.test(s.overflowY));
    const horizontal = hasHorizontal && includeHorizontal;
    const vertical = hasVertical && includeVertical;
    const originalScroll = scrollOffset(scrollingEl, isDocRoot, parentWin);
    let nextClip = clip;
    const scanPage =
      pageFlow &&
      options.settle !== false &&
      (deepCapture ? loadLazyContent : true);
    const scanNested = !isDocRoot && exploreScroll && loadLazyContent;
    const traversal =
      (scanPage && (hasVertical || hasHorizontal)) ||
      (scanNested && (horizontal || vertical))
        ? await traverseScrollable(
            scrollingEl,
            isDocRoot,
            parentWin,
            scanPage ? hasHorizontal : horizontal,
            scanPage ? hasVertical : vertical,
            el,
          )
        : undefined;
    if (traversal) {
      b = el.getBoundingClientRect();
      node.box.w = b.width;
      node.box.h = b.height;
    }
    const rawScrollW = scrollingEl.scrollWidth,
      rawScrollH = scrollingEl.scrollHeight;
    if (
      pageFlow &&
      !el.classList.contains("pin-spacer") &&
      (traversal || options.depth)
    ) {
      const fullHeight = Math.max(
        b.height,
        rawScrollH - b.top - parentWin.scrollY,
      );
      // Keep the frame height equal to the traversed range: a page taller than
      // the traversal cap must not paste as a full-height frame with a large
      // empty tail below the captured content.
      node.box.h =
        rawScrollH > maxScrollExtent
          ? Math.min(
              fullHeight,
              Math.max(
                maxScrollExtent,
                isDocRoot ? parentWin.innerHeight : b.height,
              ),
            )
          : fullHeight;
      if (rawScrollH > maxScrollExtent && isDocRoot)
        documentCaptureLimit = Math.max(maxScrollExtent, parentWin.innerHeight);
      if (rawScrollH > maxScrollExtent || rawScrollW > maxScrollExtent) {
        const reason =
          "Document traversal limited to " +
          maxScrollExtent +
          " px. Capture remaining sections separately.";
        warnings.add(reason);
        truncationReasons.add(reason);
      }
    }
    if (
      (horizontal || vertical) &&
      (!isDocRoot || (pageFlow && options.depth === "deep"))
    ) {
      const clamped =
        (horizontal && rawScrollW > maxScrollExtent) ||
        (vertical && rawScrollH > maxScrollExtent);
      if (clamped) {
        scrollClamped = true;
        const msg =
          "Scrollable extent clamped at " +
          maxScrollExtent +
          " px. Capture remaining sections separately.";
        warn(msg);
        truncationReasons.add(msg);
      }
      const ids =
        traversal?.itemIdentities ??
        scrollItemElements(el).slice(0, maxScrollItems).map(elementIdentity);
      node.scroll = {
        horizontal,
        vertical,
        width: horizontal ? Math.min(rawScrollW, maxScrollExtent) : viewW,
        height: vertical ? Math.min(rawScrollH, maxScrollExtent) : viewH,
        x: originalScroll.x,
        y: originalScroll.y,
        totalWidth: rawScrollW,
        totalHeight: rawScrollH,
        overflowX: s.overflowX,
        overflowY: s.overflowY,
        snapType:
          s.scrollSnapType && s.scrollSnapType !== "none"
            ? s.scrollSnapType
            : undefined,
        position: base.positioning,
        itemIdentities: ids.slice(0, 512),
        virtualized:
          !!traversal &&
          !isDocRoot &&
          traversal.retained > scrollItemElements(el).length,
        ...(traversal
          ? {
              traversal: {
                steps: traversal.steps,
                discovered: traversal.discovered,
                retained: traversal.retained,
                durationMs: traversal.durationMs,
                truncated: traversal.truncated || clamped,
                restored: traversal.restored,
                lazyLoaded: traversal.lazyLoaded,
              },
            }
          : {}),
      };
    }
    if (!isDocRoot) {
      const clipX =
        (hasHorizontal && !horizontal) ||
        ["hidden", "clip"].includes(s.overflowX);
      const clipY =
        (hasVertical && !vertical) || ["hidden", "clip"].includes(s.overflowY);
      if (clipX || clipY) {
        node.clip = true;
        nextClip = intersectClip(clip, {
          left: clipX ? b.left : -1e9,
          right: clipX ? b.right : 1e9,
          top: clipY ? b.top : -1e9,
          bottom: clipY ? b.bottom : 1e9,
        });
      }
      if ((hasHorizontal && !horizontal) || (hasVertical && !vertical)) {
        warn("Offscreen scrollable content excluded by option");
        if (deepCapture && !options.visible && !includeScrollable)
          truncationReasons.add(
            "Offscreen scrollable content excluded by includeScrollable=false",
          );
      }
    }

    // The document rect already moves with window scroll.
    const x = b.left - (isDocRoot ? 0 : (node.scroll?.x ?? 0));
    const y = b.top - (isDocRoot ? 0 : (node.scroll?.y ?? 0));
    const closedDetails =
      el.localName === "details" && !el.hasAttribute("open");

    const snapshots = retained.get(el);
    const used = new Set<Snapshot>();
    const ownedText =
      !snapshots &&
      !snapshotParents.has(el) &&
      !closedDetails &&
      !node.scroll &&
      !containsPlaceholderField(el)
        ? inlineText(
            el,
            b,
            s,
            node.padding,
            parentWin,
            excluded,
            warn,
            fontHints(parentDoc),
            (reason) => {
              textSkipped[reason]++;
            },
          )
        : undefined;
    if (ownedText) {
      ownedText.text.metrics!.owner = el.localName + "[" + sourceIndex + "]";
      if (pseudoTexts.length) {
        const before = pseudoTexts.filter((entry) => entry.pseudo === "::before");
        const after = pseudoTexts.filter((entry) => entry.pseudo === "::after");
        const beforeText = before.map((entry) => entry.text).join("");
        const afterText = after.map((entry) => entry.text).join("");
        const oldValue = ownedText.text.value;
        const baseRun: ReturnType<typeof textStyle> = {
          family: ownedText.text.family,
          weight: ownedText.text.weight,
          italic: ownedText.text.italic,
          size: ownedText.text.size,
          line: ownedText.text.line,
          tracking: ownedText.text.tracking,
          color: ownedText.text.color,
          ...(ownedText.text.localFonts
            ? { localFonts: ownedText.text.localFonts }
            : {}),
          ...(ownedText.text.decoration
            ? { decoration: ownedText.text.decoration }
            : {}),
          ...(ownedText.text.textCase
            ? { textCase: ownedText.text.textCase }
            : {}),
          ...(ownedText.text.href ? { href: ownedText.text.href } : {}),
        };
        const oldRuns: NonNullable<typeof ownedText.text.runs> =
          ownedText.text.runs && ownedText.text.runs.length
            ? ownedText.text.runs
            : [{ ...baseRun, start: 0, end: oldValue.length }];
        const runs: NonNullable<typeof ownedText.text.runs> = [];
        let cursor = 0;
        for (const entry of before) {
          runs.push({
            ...entry.style,
            start: cursor,
            end: cursor + entry.text.length,
          });
          cursor += entry.text.length;
        }
        for (const run of oldRuns) {
          runs.push({
            ...run,
            start: run.start + cursor,
            end: run.end + cursor,
          });
        }
        cursor += oldValue.length;
        for (const entry of after) {
          runs.push({
            ...entry.style,
            start: cursor,
            end: cursor + entry.text.length,
          });
          cursor += entry.text.length;
        }
        ownedText.text.value = beforeText + oldValue + afterText;
        ownedText.text.runs = runs;
        for (const entry of pseudoTexts) entry.handled = true;
      }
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
        const rect = childEl.getBoundingClientRect();
        const key = slotKey(childEl, rect.left - x, rect.top - y);
        // Controls and slides often share a rectangle. Prefer the source
        // node, and require the same content before matching a remounted row.
        const candidates =
          snapshots &&
          [...snapshots.values()].filter((item) => !used.has(item));
        const signature = candidates?.length ? elementIdentity(childEl) : "";
        const hiddenChild =
          childEl.matches("dialog:not([open]),[hidden]") ||
          childStyle.display === "none" ||
          childStyle.visibility !== "visible" ||
          Number(childStyle.opacity) === 0;
        const snapshot = hiddenChild
          ? undefined
          : (candidates?.find(
              (item) =>
                item.source === childEl &&
                item.signature === signature &&
                item.key.startsWith(key + ":"),
            ) ??
            candidates?.find(
              (item) => item.source === childEl && item.signature === signature,
            ) ??
            // A reveal adds/removes classes after the snapshot; the very same
            // live element is still the authoritative source for this child.
            candidates?.find(
              (item) => item.documentSource && item.source === childEl,
            ) ??
            candidates?.find(
              (item) =>
                item.signature === signature &&
                item.key.startsWith(key + ":"),
            ));
        if (snapshot) used.add(snapshot);
        let childResult: Layer[];
        if (snapshot) childResult = snapshot.layers;
        else if (
          documentCaptureLimit !== undefined &&
          parentDoc === ownerDoc &&
          parentWin === ownerWin &&
          !inScroll &&
          !node.scroll &&
          childEl.getBoundingClientRect().top + parentWin.scrollY >=
            documentCaptureLimit
        )
          continue;
        else
          childResult = await visit(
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
            childNode.shadowHostTag =
              rootNode.host?.tagName?.toLowerCase() || "";
          }
        }
        node.children.push(...childResult);
      }
    }

    if (pseudoTexts.some((entry) => !entry.handled)) {
      const measureText = (text: string, style: CSSStyleDeclaration) => {
        try {
          const ctx = parentDoc.createElement("canvas").getContext("2d");
          if (!ctx) return 0;
          ctx.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
          const spacing = px(style.letterSpacing);
          return (
            ctx.measureText(text).width +
            Math.max(0, text.length - 1) * spacing
          );
        } catch {
          return 0;
        }
      };
      const elementBorder = [
        s.borderTopWidth,
        s.borderRightWidth,
        s.borderBottomWidth,
        s.borderLeftWidth,
      ].map(px);
      const elementPad = [
        s.paddingTop,
        s.paddingRight,
        s.paddingBottom,
        s.paddingLeft,
      ].map(px);
      for (const entry of pseudoTexts) {
        if (entry.handled) continue;
        const ps = entry.computed;
        const text = entry.text;
        const line = entry.line;
        const pseudoBorder = [
          ps.borderTopWidth,
          ps.borderRightWidth,
          ps.borderBottomWidth,
          ps.borderLeftWidth,
        ].map(px);
        const pseudoPad = [
          ps.paddingTop,
          ps.paddingRight,
          ps.paddingBottom,
          ps.paddingLeft,
        ].map(px);
        const pseudoMargin = [
          ps.marginTop,
          ps.marginRight,
          ps.marginBottom,
          ps.marginLeft,
        ].map(px);
        const measured = measureText(text, ps);
        const computedWidth = px(ps.width);
        const computedHeight = px(ps.height);
        const boxWidth = Math.max(
          1,
          computedWidth > 0
            ? computedWidth
            : measured || px(ps.fontSize) * text.length * 0.6 || 8,
        );
        const boxHeight = computedHeight > 0 ? computedHeight : line;
        let left =
          b.left +
          elementBorder[3] +
          elementPad[3] +
          pseudoMargin[3] +
          pseudoBorder[3] +
          pseudoPad[3];
        let top =
          b.top +
          elementBorder[0] +
          elementPad[0] +
          pseudoMargin[0] +
          pseudoBorder[0] +
          pseudoPad[0];
        const position = ps.position;
        if (position === "absolute" || position === "fixed") {
          let cb: Element | null = position === "fixed" ? null : el;
          while (cb && cb !== parentDoc.documentElement) {
            const cs = parentWin.getComputedStyle(cb);
            if (
              cs.position !== "static" ||
              cs.transform !== "none" ||
              cs.filter !== "none" ||
              cs.perspective !== "none" ||
              /\b(paint|layout|strict|content)\b/.test(cs.contain)
            )
              break;
            cb = cb.parentElement;
          }
          let cbLeft = 0;
          let cbTop = 0;
          let cbRight = parentWin.innerWidth;
          let cbBottom = parentWin.innerHeight;
          if (cb && cb !== parentDoc.documentElement) {
            const cbRect = cb.getBoundingClientRect();
            const cbStyle = parentWin.getComputedStyle(cb);
            const cbBorder = [
              cbStyle.borderTopWidth,
              cbStyle.borderRightWidth,
              cbStyle.borderBottomWidth,
              cbStyle.borderLeftWidth,
            ].map(px);
            cbLeft = cbRect.left + cbBorder[3];
            cbTop = cbRect.top + cbBorder[0];
            cbRight = cbRect.right - cbBorder[1];
            cbBottom = cbRect.bottom - cbBorder[2];
          } else if (position === "absolute") {
            cbRight = parentDoc.documentElement?.clientWidth ?? cbRight;
            cbBottom =
              parentDoc.documentElement?.scrollHeight ?? cbBottom;
          }
          if (ps.left !== "auto") left = cbLeft + px(ps.left);
          else if (ps.right !== "auto")
            left = cbRight - px(ps.right) - boxWidth;
          else left = b.left + elementBorder[3] + elementPad[3];
          left += pseudoMargin[3] + pseudoBorder[3] + pseudoPad[3];
          if (ps.top !== "auto") top = cbTop + px(ps.top);
          else if (ps.bottom !== "auto")
            top = cbBottom - px(ps.bottom) - boxHeight;
          else top = b.top + elementBorder[0] + elementPad[0];
          top += pseudoMargin[0] + pseudoBorder[0] + pseudoPad[0];
        } else {
          if (ps.display.startsWith("inline")) {
            if (entry.pseudo === "::after") {
              try {
                const range = parentDoc.createRange();
                range.selectNodeContents(el);
                const rect = range.getBoundingClientRect();
                if (rect.width > 0 && rect.height > 0) {
                  left =
                    rect.right +
                    pseudoMargin[3] +
                    pseudoBorder[3] +
                    pseudoPad[3];
                  top =
                    rect.top +
                    (rect.height - line) / 2 +
                    pseudoMargin[0] +
                    pseudoBorder[0] +
                    pseudoPad[0];
                }
              } catch {
                /* fall back to the element content box */
              }
            }
          } else if (entry.pseudo === "::after") {
            left =
              b.left +
              elementBorder[3] +
              elementPad[3] +
              pseudoMargin[3] +
              pseudoBorder[3] +
              pseudoPad[3];
            top =
              b.bottom -
              elementBorder[2] -
              elementPad[2] -
              pseudoMargin[2] -
              boxHeight -
              pseudoBorder[2] -
              pseudoPad[2];
          }
          if (position === "relative") {
            left +=
              (ps.left !== "auto" ? px(ps.left) : 0) -
              (ps.right !== "auto" ? px(ps.right) : 0);
            top +=
              (ps.top !== "auto" ? px(ps.top) : 0) -
              (ps.bottom !== "auto" ? px(ps.bottom) : 0);
          }
        }
        if (
          outsideClip(
            { left, top, right: left + boxWidth, bottom: top + line },
            clip,
          )
        )
          continue;
        const layer: Layer = {
          ...blank(),
          kind: "text",
          name: text.slice(0, 50),
          box: { x: left - x, y: top - y, w: boxWidth, h: line },
          opacity: Math.max(0, Math.min(1, +ps.opacity || 1)),
          text: {
            ...entry.style,
            value: text,
            align: textAlignment(ps),
          },
        };
        if (entry.pseudo === "::before") node.children.unshift(layer);
        else node.children.push(layer);
      }
    }

    if (snapshots && used.size < snapshots.size) {
      for (const item of snapshots.values())
        if (!used.has(item)) node.children.push(...item.layers);
      node.children.sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x);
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

    if (
      !isRoot &&
      documentCaptureLimit !== undefined &&
      parentDoc === ownerDoc &&
      parentWin === ownerWin &&
      !inScroll &&
      !node.scroll &&
      !node.floating
    ) {
      // Ancestor frames in the document flow must not keep their full CSS
      // height below the traversal cap; clip them to the captured range.
      const docTop = b.top + parentWin.scrollY;
      const remaining = documentCaptureLimit - docTop;
      if (remaining > 0 && node.box.h > remaining) {
        node.box.h = remaining;
        node.clip = true;
      }
    }

    const only = node.children[0];
    if (
      !isRoot &&
      !isDocRoot &&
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
      const flattened: Layer = {
        ...only,
        role: role ?? "label",
        widthPolicy: base.widthPolicy,
        heightPolicy: base.heightPolicy,
        box: node.box,
        opacity: node.opacity,
        grow: node.grow,
        floating: node.floating,
      };
      if (options.elementLayers?.get(el) === node)
        options.elementLayers.set(el, flattened);
      return [flattened];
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
      const flattened: Layer = {
        ...only,
        box: {
          ...only.box,
          x: only.box.x + node.box.x,
          y: only.box.y + node.box.y,
        },
        grow: only.grow || node.grow,
        floating: node.floating,
      };
      if (options.elementLayers?.get(el) === node)
        options.elementLayers.set(el, flattened);
      return [flattened];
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
        textSkipped.opacity0 -
        textSkipped.contentVisibilityHidden,
    );
    let capturedTextLayers = 0;
    const fonts = new Set<string>();
    (function walk(layerNode: Layer) {
      if (layerNode.kind === "text") {
        capturedTextLayers++;
        const f = layerNode.text.family
          .split(",")[0]
          .replace(/['"]/g, "")
          .trim();
        if (f) fonts.add(f);
        for (const run of layerNode.text.runs ?? []) {
          const rf = run.family.split(",")[0].replace(/['"]/g, "").trim();
          if (rf) fonts.add(rf);
        }
      }
      for (const c of layerNode.children) walk(c);
    })(rootLayer);
    if (textSkipped.opacity0 > 0) {
      warnings.add(
        `${textSkipped.opacity0} text element(s) skipped (hidden at opacity: 0)`,
      );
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
    let inaccessibleFrames = 0;
    const inspectFrames = (layer: SampledFrame) => {
      const error = layer[frameFailure];
      if (error) {
        inaccessibleFrames++;
        truncationReasons.add(error);
        warnings.add(layer.name + " · " + error);
        warnings.add(layer.name + " · Inaccessible iframe contents omitted");
        delete layer[frameFailure];
      }
      for (const child of layer.children) inspectFrames(child);
    };
    if (finalRoot) inspectFrames(finalRoot);
    const truncated =
      nodesOmitted > 0 ||
      scrollClamped ||
      imagesDownscaled > 0 ||
      inaccessibleFrames > 0 ||
      truncationReasons.size > 0;
    const partialReasons = [...warnings].filter((w) =>
      /unreadable|unloaded|failed|not restored|could not|missing|did not settle|SVG .+omitted/i.test(
        w,
      ),
    );
    if (skeletonsDetected)
      partialReasons.push(
        "Loading placeholders remained in the captured area.",
      );
    const partial = settleOutcome.settledTimedOut || partialReasons.length > 0;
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
        includeHiddenOpacity0: !!options.includeHiddenOpacity0,
        nestedScrollables,
        includeScrollable,
        includeHorizontalScrollables: includeHorizontal,
        includeVerticalScrollables: includeVertical,
        loadLazyContent,
        ...(typeof options.generatePrototype === "boolean"
          ? { generatePrototype: options.generatePrototype }
          : {}),
        ...(typeof options.preserveScroll === "boolean"
          ? { preserveScroll: options.preserveScroll }
          : {}),
        depth,
        deepCapture,
        maxNodes,
        maxScrollExtent,
        maxImageDimension,
        maxScrollSteps,
        maxScrollDurationMs,
        maxScrollItems,
      },
      theme,
      status: truncated ? "truncated" : partial ? "partial" : "complete",
      captureCompleteness: {
        complete: !truncated && !partial,
        ...(truncated ? { truncated: true } : {}),
        ...(truncated || partial
          ? { reasons: [...truncationReasons, ...partialReasons].slice(0, 16) }
          : {}),
      },
      ...(finalRoot
        ? { textIntegrity: summarizeTextIntegrity(finalRoot) }
        : {}),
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
    let [layer] = layers;
    if (!viewportClip) normalizePinSpacers(layer, fullPage);
    reconcileScrollTree(layer, fullPage);
    layer.box.x = layer.box.y = 0;
    options.elementLayers?.set(root, layer);
    const isFull = root === ownerDoc.body || root === ownerDoc.documentElement;
    const readHtmlBackdrop = async (fullW: number, fullH: number) => {
      if (root !== ownerDoc.body) return null;
      const htmlStyle = ownerWin.getComputedStyle(ownerDoc.documentElement);
      if (!htmlStyle.backgroundImage || htmlStyle.backgroundImage === "none") return null;
      const htmlWarn = (m: string) => warnings.add("html · " + m);
      const parsed = appearance(htmlStyle, htmlWarn, { width: fullW, height: fullH });
      const bg = await background(htmlStyle, !!parsed.gradient, htmlWarn, fullW, fullH);
      return {
        gradient: parsed.gradient,
        gradientUnderlays: parsed.gradientUnderlays,
        background: bg,
      };
    };
    const applyHtmlBackdrop = (
      target: Layer,
      backdropData: Awaited<ReturnType<typeof readHtmlBackdrop>>,
    ) => {
      if (!backdropData) return;
      if (!target.gradient && !target.gradientUnderlays?.length && !target.background) {
        if (backdropData.gradient) target.gradient = backdropData.gradient;
        if (backdropData.gradientUnderlays?.length)
          target.gradientUnderlays = backdropData.gradientUnderlays;
        if (backdropData.background) target.background = backdropData.background;
      }
    };
    if (viewportClip) {
      // Visible scope: the frame is the viewport, and anything extending past it
      // is cropped and clipped instead of captured offscreen. Cropping the
      // tree (not only wrapping it) avoids a full-document-height child frame
      // with empty space below the fold inside a viewport-sized root.
      const content = layer;
      content.box.x = b.left;
      content.box.y = b.top;
      const aspectW = Math.max(1, ownerWin.innerWidth);
      const aspectH = Math.max(1, ownerWin.innerHeight);
      const { paint, fromBody } = viewportPaint(root, ownerWin);
      const htmlBackdrop = !fromBody ? await readHtmlBackdrop(aspectW, aspectH) : null;
      const visibleRoot: Layer = {
        ...blank(),
        kind: "frame",
        name: "Visible viewport",
        box: { x: 0, y: 0, w: aspectW, h: aspectH },
        paint,
        clip: true,
        children: [fromBody || root === ownerDoc.documentElement ? { ...content, paint: clear } : content],
      };
      applyHtmlBackdrop(visibleRoot, htmlBackdrop);
      const croppedRoot = prepareVisibleViewport(visibleRoot, { scope: "visible" });
      const visibleMeta = buildMeta("visible", "full", 1, croppedRoot);
      return applyPrivacyFilter(
        {
          version: 1,
          root: croppedRoot,
          assets,
          warnings: [...warnings, "Visible viewport only"],
          meta: visibleMeta,
        },
        options.privacy,
      );
    }
    if (isFull && layer.kind === "frame") {
      // Child boxes are relative to the body, not to the window. A max-width
      // body may be centered inside a much wider viewport. Keep both origins.
      const rect = root.getBoundingClientRect();
      const x = rect.left + ownerWin.scrollX;
      const y = rect.top + ownerWin.scrollY;
      const w = viewport.width;
      const inset = x > 0.75 || y > 0.75;
      const contentWidth = rect.width > 0 ? rect.width : layer.box.w;
      const canvasBg = viewportPaint(root, ownerWin);
      const htmlBackdrop = await readHtmlBackdrop(
        Math.max(w, layer.box.w),
        Math.max(viewport.height, layer.box.h),
      );
      const compositeOverCanvas = (fg: Layer["paint"], bg: Layer["paint"]): Layer["paint"] => {
        if (fg.a >= 1) return fg;
        if (fg.a <= 0) return bg;
        const mix = (c: "r" | "g" | "b") => fg[c] * fg.a + bg[c] * (1 - fg.a);
        return { r: mix("r"), g: mix("g"), b: mix("b"), a: 1 };
      };
      const negativeOffset = x < -0.75 || y < -0.75;
      const bodyTintOverBackdrop =
        !!htmlBackdrop &&
        !canvasBg.fromBody &&
        layer.paint.a > 0 &&
        layer.paint.a < 1;
      if (inset && x >= 0 && y >= 0) {
        const fitsWidth = x + contentWidth <= w + 0.75;
        const { paint, fromBody } = canvasBg;
        const maxChildBottom = layer.children.reduce(
          (max, child) =>
            child.floating ? max : Math.max(max, child.box.y + child.box.h),
          0,
        );
        const bodyHeight =
          !fromBody && rect.height > 0
            ? Math.max(rect.height, maxChildBottom + layer.padding[2])
            : layer.box.h;
        const h = Math.max(viewport.height, y + bodyHeight);
        const centered = fitsWidth && Math.abs(w - contentWidth - 2 * x) <= 0.75;
        layer.box = {
          x,
          y,
          w: contentWidth,
          h: Math.max(1, fromBody ? h - y : bodyHeight),
        };
        if (fromBody) layer.paint = clear;
        const scroll = layer.scroll;
        delete layer.scroll;
        layer = {
          ...(scroll ? { scroll: { ...scroll, width: Math.max(w, scroll.width) } } : {}),
          ...blank(), kind: "frame", name: "Page",
          box: { x: 0, y: 0, w, h }, paint,
          ...(fitsWidth
            ? {
                flow: "column",
                align: centered ? "center" : "start",
                justify: "start",
                padding: [y, 0, 0, centered ? 0 : x],
              }
            : { flow: "free" }),
          children: [layer],
        };
        if (!fromBody) applyHtmlBackdrop(layer, htmlBackdrop);
      } else if (negativeOffset) {
        const { paint, fromBody } = canvasBg;
        const h = Math.max(viewport.height, y + layer.box.h);
        layer.box = { x, y, w: contentWidth, h: layer.box.h };
        if (fromBody) layer.paint = clear;
        const scroll = layer.scroll;
        delete layer.scroll;
        layer = {
          ...(scroll ? { scroll: { ...scroll, width: Math.max(w, scroll.width) } } : {}),
          ...blank(),
          kind: "frame",
          name: "Page",
          box: { x: 0, y: 0, w, h },
          paint,
          clip: true,
          flow: "free",
          children: [layer],
        };
        if (!fromBody) applyHtmlBackdrop(layer, htmlBackdrop);
      } else if (bodyTintOverBackdrop) {
        const h = Math.max(viewport.height, y + layer.box.h);
        const scroll = layer.scroll;
        delete layer.scroll;
        if (Math.abs(x) <= 0.75 && layer.box.w <= w + 0.75) {
          const gutter = Math.max(0, w - contentWidth);
          if (gutter > 0.75) layer.padding[1] += gutter;
          layer.box.w = w;
        }
        const ox = Math.abs(x) <= 0.75 ? 0 : x;
        const oy = Math.abs(y) <= 0.75 ? 0 : y;
        layer.box = { x: ox, y: oy, w: layer.box.w, h: layer.box.h };
        const fits = ox === 0 && oy === 0 && layer.box.w <= w + 0.75;
        layer = {
          ...(scroll ? { scroll: { ...scroll, width: Math.max(w, scroll.width) } } : {}),
          ...blank(),
          kind: "frame",
          name: "Page",
          box: { x: 0, y: 0, w, h },
          paint: canvasBg.paint,
          flow: fits ? "column" : "free",
          ...(fits ? { align: "start", justify: "start" } : {}),
          children: [layer],
        };
        applyHtmlBackdrop(layer, htmlBackdrop);
      } else {
        // Browser scrollbars consume clientWidth. Preserve the gutter without
        // stretching the content or exporting fractional zoom rounding.
        // Without a separate Page frame the root must carry the browser
        // canvas colour, including an opaque html background behind a clear body
        // or overflowing mobile layouts whose content exceeds the viewport width.
        if (canvasBg.fromBody) {
          layer.paint = canvasBg.paint;
        } else if (layer.paint.a < 1) {
          layer.paint = compositeOverCanvas(layer.paint, canvasBg.paint);
        }
        applyHtmlBackdrop(layer, htmlBackdrop);
        if (Math.abs(x) <= 0.75 && layer.box.w <= w + 0.75) {
          const gutter = Math.max(0, w - contentWidth);
          if (gutter > 0.75) layer.padding[1] += gutter;
          layer.box.w = w;
          if (layer.scroll && !layer.scroll.horizontal) layer.scroll.width = w;
        }
      }
    }
    const baseMeta = buildMeta(
      isFull ? "full" : "selection",
      isFull ? "full" : "quick",
      1,
      layer,
    );
    const baseCapture: Capture = applyPrivacyFilter(
      {
        version: 1,
        root: layer,
        assets,
        warnings: [...warnings],
        meta: baseMeta,
      },
      options.privacy,
    );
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
      if (node.kind === "svg" && node.svg) svgLayerByText.set(node.svg, node);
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
    for (const item of await visit(
      r,
      minX,
      minY,
      true,
      false,
      multiClip,
      ownerDoc,
      ownerWin,
    )) {
      normalizePinSpacers(item);
      reconcileScrollTree(item);
      items.push(item);
    }
    signal.throwIfAborted();
  }
  if (!items.length) throw Error("Select visible, stable elements.");
  targets.forEach((target, index) => {
    if (items[index] && options.elementLayers)
      options.elementLayers.set(target, items[index]);
  });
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
  return applyPrivacyFilter(
    {
      version: 1,
      root: multiRoot,
      assets,
      warnings: [...warnings],
      meta: multiMeta,
    },
    options.privacy,
  );
}
