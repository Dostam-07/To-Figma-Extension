export type LengthUnit = "px" | "rem" | "em";

export interface AuthoredRule {
  selector: string;
  declarations: Array<{ prop: string; value: string }>;
}

export interface ElementInspection {
  name: string;
  tag: string;
  role: string;
  id: string;
  classes: string[];
  width: number;
  height: number;
  x: number;
  y: number;
  position: string;
  display: string;
  overflow: string;
  padding: [number, number, number, number];
  margin: [number, number, number, number];
  borderWidth: [number, number, number, number];
  borderColor: string;
  borderRadius: string;
  background: string;
  backgroundImage: string;
  opacity: number;
  boxShadow: string;
  flexDirection: string;
  justifyContent: string;
  alignItems: string;
  gap: string;
  gridTemplateColumns: string;
  fontFamily: string;
  fontSize: number;
  fontWeight: string;
  lineHeight: string;
  letterSpacing: string;
  color: string;
  rootFontSize: number;
  authoredRules: AuthoredRule[];
}

export interface PageInspection {
  title: string;
  url: string;
  viewport: { width: number; height: number };
  scrollHeight: number;
  fontFamilies: string[];
  elementCount: number;
  svgCount: number;
  imageCount: number;
}

const INSPECT_PROPS = new Set([
  "display",
  "position",
  "width",
  "height",
  "padding",
  "margin",
  "gap",
  "flex-direction",
  "justify-content",
  "align-items",
  "grid-template-columns",
  "font-family",
  "font-size",
  "font-weight",
  "line-height",
  "letter-spacing",
  "color",
  "background",
  "background-color",
  "border",
  "border-radius",
  "box-shadow",
  "opacity",
]);

function numPx(v: string): number {
  const n = parseFloat(v);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

export function formatLength(pxValue: number, unit: LengthUnit, rootFs = 16, elFs = 16): string {
  const clean = Math.round(pxValue * 100) / 100;
  if (unit === "rem") {
    const base = rootFs > 0 ? rootFs : 16;
    return `${Math.round((clean / base) * 1000) / 1000}rem`;
  }
  if (unit === "em") {
    const base = elFs > 0 ? elFs : 16;
    return `${Math.round((clean / base) * 1000) / 1000}em`;
  }
  return `${clean}px`;
}

export function rgbStringToHex(raw: string): string {
  const m = raw.match(/rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?/i);
  if (!m) return raw;
  const r = Math.max(0, Math.min(255, Math.round(Number(m[1]))));
  const g = Math.max(0, Math.min(255, Math.round(Number(m[2]))));
  const b = Math.max(0, Math.min(255, Math.round(Number(m[3]))));
  const aRaw = m[4];
  const a = aRaw
    ? aRaw.endsWith("%")
      ? parseFloat(aRaw) / 100
      : parseFloat(aRaw)
    : 1;
  const hex = `#${[r, g, b].map((c) => c.toString(16).padStart(2, "0")).join("")}`.toUpperCase();
  if (a < 0.999) {
    return `${hex} (${Math.round(a * 100)}%)`;
  }
  return hex;
}

function readAuthoredRules(el: Element): AuthoredRule[] {
  const out: AuthoredRule[] = [];
  const visitRules = (list: CSSRuleList | undefined) => {
    if (!list) return;
    for (const rule of Array.from(list)) {
      if (rule instanceof CSSStyleRule) {
        try {
          if (!el.matches(rule.selectorText)) continue;
          const declarations: Array<{ prop: string; value: string }> = [];
          for (let i = 0; i < rule.style.length; i++) {
            const prop = rule.style.item(i);
            if (INSPECT_PROPS.has(prop) || prop.startsWith("--")) {
              const value = rule.style.getPropertyValue(prop).trim();
              if (value) declarations.push({ prop, value });
            }
          }
          if (declarations.length > 0) {
            out.push({ selector: rule.selectorText, declarations: declarations.slice(0, 12) });
          }
        } catch {
          // Ignore invalid selector matching in vendor rules
        }
      } else if ("cssRules" in rule) {
        try {
          visitRules((rule as CSSGroupingRule).cssRules);
        } catch {
          // Ignore restricted grouping rules
        }
      }
      if (out.length >= 6) return;
    }
  };

  for (const sheet of Array.from(document.styleSheets)) {
    try {
      visitRules(sheet.cssRules);
    } catch {
      // Cross-origin stylesheet blocked by browser CORS policy
    }
    if (out.length >= 6) break;
  }
  return out;
}

export function inspectElement(el: Element): ElementInspection {
  const rect = el.getBoundingClientRect();
  const cs = getComputedStyle(el);
  const rootCs = getComputedStyle(document.documentElement);
  const aria = el.getAttribute("aria-label")?.trim();
  const alt = el.getAttribute("alt")?.trim();
  const tag = el.tagName.toLowerCase();
  const classes =
    typeof el.className === "string"
      ? el.className.trim().split(/\s+/).filter(Boolean).slice(0, 4)
      : [];

  return {
    name: aria || alt || (el.id ? `#${el.id}` : classes[0] ? `${tag}.${classes[0]}` : tag),
    tag,
    role: el.getAttribute("role") || cs.display,
    id: el.id || "",
    classes,
    width: Math.round(rect.width * 100) / 100,
    height: Math.round(rect.height * 100) / 100,
    x: Math.round((rect.left + window.scrollX) * 100) / 100,
    y: Math.round((rect.top + window.scrollY) * 100) / 100,
    position: cs.position,
    display: cs.display,
    overflow: `${cs.overflowX}/${cs.overflowY}`,
    padding: [numPx(cs.paddingTop), numPx(cs.paddingRight), numPx(cs.paddingBottom), numPx(cs.paddingLeft)],
    margin: [numPx(cs.marginTop), numPx(cs.marginRight), numPx(cs.marginBottom), numPx(cs.marginLeft)],
    borderWidth: [
      numPx(cs.borderTopWidth),
      numPx(cs.borderRightWidth),
      numPx(cs.borderBottomWidth),
      numPx(cs.borderLeftWidth),
    ],
    borderColor: rgbStringToHex(cs.borderTopColor),
    borderRadius: cs.borderRadius,
    background: rgbStringToHex(cs.backgroundColor),
    backgroundImage: cs.backgroundImage !== "none" ? cs.backgroundImage.slice(0, 120) : "none",
    opacity: Math.round((parseFloat(cs.opacity) || 1) * 100) / 100,
    boxShadow: cs.boxShadow !== "none" ? cs.boxShadow.slice(0, 120) : "none",
    flexDirection: cs.flexDirection,
    justifyContent: cs.justifyContent,
    alignItems: cs.alignItems,
    gap: cs.gap === "normal" ? "0px" : cs.gap,
    gridTemplateColumns: cs.gridTemplateColumns !== "none" ? cs.gridTemplateColumns : "none",
    fontFamily: cs.fontFamily.split(",")[0]?.replace(/['"]/g, "").trim() || "sans-serif",
    fontSize: numPx(cs.fontSize),
    fontWeight: cs.fontWeight,
    lineHeight: cs.lineHeight,
    letterSpacing: cs.letterSpacing,
    color: rgbStringToHex(cs.color),
    rootFontSize: numPx(rootCs.fontSize) || 16,
    authoredRules: readAuthoredRules(el),
  };
}

export function inspectPageSummary(): PageInspection {
  const fonts = new Set<string>();
  const all = Array.from(document.querySelectorAll("body *"))
    .filter((el) => !el.closest("[data-to-figma-overlay]"))
    .slice(0, 400);

  let svgs = 0;
  let images = 0;
  for (const el of all) {
    if (el.tagName === "svg" || el.tagName === "SVG") svgs++;
    if (el.tagName === "IMG") images++;
    const ff = getComputedStyle(el).fontFamily.split(",")[0]?.replace(/['"]/g, "").trim();
    if (ff) fonts.add(ff);
  }

  return {
    title: document.title || location.hostname || "Untitled page",
    url: location.href,
    viewport: { width: window.innerWidth, height: window.innerHeight },
    scrollHeight: Math.max(document.documentElement.scrollHeight, document.body?.scrollHeight || 0),
    fontFamilies: Array.from(fonts).slice(0, 12),
    elementCount: document.querySelectorAll("body *").length,
    svgCount: svgs,
    imageCount: images,
  };
}
