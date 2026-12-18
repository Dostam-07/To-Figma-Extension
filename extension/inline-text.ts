import type { Box, CapturedTextStyle, Color, Layer } from "../shared/schema";
import { color, parseLinearGradient, px } from "./style";

type TextData = Extract<Layer, { kind: "text" }>["text"];
type Run = NonNullable<TextData["runs"]>[number];
type Piece = { value: string; style: CapturedTextStyle; rects: DOMRect[]; lineBreak?: true };
const asciiSpace = /[\t\n\f\r ]/;
type FontHints = ReadonlyMap<string, string[]>;

export function localFontHints(doc: Document): FontHints {
  const hints = new Map<string, string[]>();
  function visit(rules: CSSRuleList) {
    for (const rule of rules) {
      if (rule.type === 5) {
        const { style } = rule as CSSFontFaceRule;
        const family = style.getPropertyValue("font-family").replace(/^['"]|['"]$/g, "").trim().toLowerCase();
        const names = new Set(hints.get(family));
        for (const match of style.getPropertyValue("src").matchAll(/\blocal\(\s*(?:"([^"]+)"|'([^']+)'|([^)]*?))\s*\)/gi)) {
          const name = (match[1] ?? match[2] ?? match[3]).trim();
          if (name && name.length <= 128 && names.size < 4) names.add(name);
        }
        if (family && names.size) hints.set(family, [...names]);
      } else if ("cssRules" in rule) visit((rule as CSSGroupingRule).cssRules);
    }
  }
  for (const sheet of doc.styleSheets) {
    try {
      visit(sheet.cssRules);
    } catch {
      // Browser origin policy still governs CSS rule access.
    }
  }
  return hints;
}

export function alignment(s: CSSStyleDeclaration): TextData["align"] {
  if (s.textAlign === "justify" || s.textAlign === "center") return s.textAlign;
  return s.textAlign === "right" ||
    (s.textAlign === "end" && s.direction !== "rtl") ||
    (s.textAlign === "start" && s.direction === "rtl") ? "right" : "left";
}

/** Resolve text fill color across `-webkit-text-fill-color`, `background-clip: text` gradients, and standard CSS `color`. */
export function resolveTextColor(
  s: CSSStyleDeclaration,
  warn?: (message: string) => void,
): Color {
  const fillRaw = s.getPropertyValue("-webkit-text-fill-color").trim();
  const baseColor =
    fillRaw && fillRaw.toLowerCase() !== "currentcolor"
      ? color(fillRaw)
      : color(s.color);
  const clipVal = (
    s.backgroundClip ||
    s.getPropertyValue("-webkit-background-clip") ||
    ""
  ).toLowerCase();
  const isBgClipText = clipVal
    .split(",")
    .some((token) => token.trim() === "text");
  if (isBgClipText && (baseColor.a <= 0.001 || s.backgroundImage.includes("gradient"))) {
    const grad = parseLinearGradient(s.backgroundImage);
    if (grad && grad.stops.length > 0) {
      const solidStop =
        grad.stops.find((st) => st.color.a > 0.01) ?? grad.stops[0];
      if (solidStop && solidStop.color.a > 0.001) {
        warn?.("Gradient text approximated with solid color fill");
        return solidStop.color;
      }
    }
    const stopMatches = s.backgroundImage.match(
      /(?:rgba?|hsla?|oklab|oklch|color)\([^)]+\)|#[0-9a-f]{3,8}\b/gi,
    );
    if (stopMatches) {
      for (const candidate of stopMatches) {
        try {
          const parsed = color(candidate);
          if (parsed.a > 0.001) {
            warn?.("Gradient text approximated with solid color fill");
            return parsed;
          }
        } catch {
          /* ignore unparseable stop */
        }
      }
    }
  }
  return baseColor;
}

export function textStyle(
  s: CSSStyleDeclaration,
  line: number,
  hints?: FontHints,
  warn?: (message: string) => void,
): CapturedTextStyle {
  const size = px(s.fontSize);
  const family = s.fontFamily.split(",")[0].replace(/['"]/g, "").trim();
  const computedLine = px(s.lineHeight) || line;
  return {
    size,
    line: computedLine,
    tracking: px(s.letterSpacing),
    family,
    localFonts: hints?.get(family.toLowerCase()),
    weight: px(s.fontWeight),
    italic: s.fontStyle !== "normal",
    color: resolveTextColor(s, warn),
    textCase: s.textTransform === "uppercase" ? "UPPER" : s.textTransform === "lowercase" ? "LOWER" : undefined,
    decoration: s.textDecorationLine.includes("underline")
      ? "UNDERLINE" : s.textDecorationLine.includes("line-through") ? "STRIKETHROUGH" : undefined,
  };
}

export function measuredLine(s: CSSStyleDeclaration, rects: DOMRect[]) {
  return px(s.lineHeight) || rects[0]?.height || px(s.fontSize) * 1.2;
}

function link(el: Element, warn: (message: string) => void): string | undefined {
  try {
    const raw = el.getAttribute("href");
    if (!raw) return;
    const url = new URL(raw, el.baseURI);
    if (!["https:", "http:"].includes(url.protocol) || url.username || url.password) return;
    if (url.search || url.hash) warn("Link query or fragment omitted from capture");
    url.search = "";
    url.hash = "";
    return url.href.length <= 4096 ? url.href : undefined;
  } catch {
    return undefined;
  }
}

function rectBox(rect: DOMRect, left: number, top: number): Box {
  return { x: rect.left - left, y: rect.top - top, w: rect.width, h: rect.height };
}

/** An inline formatting context owns its text exactly once, including descendant ranges. */
export function inlineText(
  el: Element,
  block: DOMRect,
  style: CSSStyleDeclaration,
  padding: Layer["padding"],
  win: Window,
  excluded: string,
  warn: (message: string) => void,
  hints: FontHints,
  onSkip?: (reason: "visibilityHidden" | "displayNone" | "opacity0" | "contentVisibilityHidden" | "textSecurity" | "transparentFill") => void,
): { text: TextData; box: Box } | undefined {
  const simple = el.matches("p,h1,h2,h3,h4,h5,h6,li,dt,dd,a,pre,blockquote");
  if ((!simple && !el.childElementCount) || !/^(block|flow-root|list-item|inline)$/.test(style.display) ||
      (style.display === "inline" && !el.matches("a")) || el.shadowRoot ||
      style.writingMode !== "horizontal-tb") return;

  const pieces: Piece[] = [];
  const localSkips: Array<"visibilityHidden" | "displayNone" | "opacity0" | "contentVisibilityHidden" | "textSecurity" | "transparentFill"> = [];
  const range = el.ownerDocument.createRange();
  let unsupported = false;
  function walk(parent: Element, s: CSSStyleDeclaration, href?: string, decoration?: CapturedTextStyle["decoration"]) {
    const inheritedDecoration = textStyle(s, 1, hints).decoration ?? decoration;
    for (const node of parent.childNodes) {
      if (pieces.length >= 2048) return false;
      if (node.nodeType === 3) {
        const n = node as Text;
        if (!n.length) continue;
        if (s.getPropertyValue("-webkit-text-security") !== "none") {
          if (n.data.trim()) localSkips.push("textSecurity");
          continue;
        }
        range.selectNodeContents(n);
        const rects = Array.from(range.getClientRects()).filter(r => r.width > 0 && r.height > 0);
        const ts = textStyle(s, measuredLine(s, rects), hints, warn);
        if (ts.size <= 0 || ts.line <= 0) return false;
        if (ts.color.a <= 0.001) {
          if (n.data.trim()) localSkips.push("transparentFill");
          continue;
        }
        pieces.push({ value: n.data, style: { ...ts, decoration: inheritedDecoration, href }, rects });
        continue;
      }
      if (node.nodeType !== 1) continue;
      const child = node as Element;
      if (child.matches(excluded)) continue;
      const cs = win.getComputedStyle(child);
      if (cs.display === "none") { localSkips.push("displayNone"); continue; }
      if (cs.visibility !== "visible") { localSkips.push("visibilityHidden"); continue; }
      if (+cs.opacity === 0) { localSkips.push("opacity0"); continue; }
      if (cs.contentVisibility === "hidden") { localSkips.push("contentVisibilityHidden"); continue; }
      if (child.matches("br")) {
        const lineH = px(cs.lineHeight) || measuredLine(style, []);
        pieces.push({ value: "\n", style: textStyle(cs, lineH, hints), rects: [], lineBreak: true });
        continue;
      }
      if (!["inline", "contents"].includes(cs.display) ||
          child.matches("img,svg,canvas,video,iframe,object,embed,wbr") ||
          child.shadowRoot || cs.position !== "static" || cs.cssFloat !== "none" ||
          cs.transform !== "none" || +cs.opacity !== 1 ||
          color(cs.backgroundColor).a > 0 || cs.backgroundImage !== "none" ||
          [cs.borderLeftWidth, cs.borderRightWidth, cs.marginLeft, cs.marginRight].some(v => px(v) !== 0) ||
          cs.whiteSpace !== style.whiteSpace) return false;
      if (cs.verticalAlign !== "baseline" || !["none", "uppercase", "lowercase"].includes(cs.textTransform) || px(cs.wordSpacing) || px(cs.paddingLeft) || px(cs.paddingRight))
        unsupported = true;
      if (!walk(child, cs, child.matches("a") ? link(child, warn) : href, inheritedDecoration))
        return false;
    }
    return true;
  }
  if (!walk(el, style, el.matches("a") ? link(el, warn) : undefined)) {
    if (simple && pieces.length) warn("Mixed inline layout kept as measured fragments");
    return;
  }

  let value = "";
  let pending: CapturedTextStyle | undefined;
  const runs: Run[] = [];
  const fingerprints: string[] = [];
  function append(chars: string, style: CapturedTextStyle) {
    if (!chars) return;
    const key = JSON.stringify(style);
    const last = runs[runs.length - 1];
    if (last && fingerprints[fingerprints.length - 1] === key) last.end += chars.length;
    else {
      runs.push({ ...style, start: value.length, end: value.length + chars.length });
      fingerprints.push(key);
    }
    value += chars;
  }
  const preserve = /^(pre|pre-wrap|break-spaces)$/.test(style.whiteSpace);
  for (const piece of pieces) {
    if (preserve) {
      append(piece.value, piece.style);
      continue;
    }
    if (!piece.rects.length && !piece.lineBreak && /[^\t\n\f\r ]/.test(piece.value)) continue;
    for (const char of piece.value) {
      if (char === "\n" && (style.whiteSpace === "pre-line" || piece.lineBreak)) {
        pending = undefined;
        append("\n", piece.style);
      } else if (asciiSpace.test(char)) {
        if (value && !value.endsWith("\n")) pending ??= piece.style;
      } else {
        if (pending) append(" ", pending);
        pending = undefined;
        append(char, piece.style);
      }
    }
  }
  const rects = pieces.flatMap(p => p.rects);
  if (!value.trim() || !rects.length || rects.length > 2048) return;
  const [top, right, bottom, left] = padding;
  const content = { x: left, y: top, w: block.width - left - right, h: block.height - top - bottom };
  if (content.w <= 0 || content.h <= 0) return;
  const line = measuredLine(style, rects);
  const inline = style.display === "inline";
  if (inline && el.getClientRects().length > 1) return;
  const shrinkToFit = style.cssFloat !== "none" && String(el.computedStyleMap?.().get("width")) === "auto";
  const singleLine = !value.includes("\n") &&
    Math.max(...rects.map(r => r.top)) < Math.min(...rects.map(r => r.bottom));
  const sizing = style.textOverflow === "ellipsis" ||
    (/^(hidden|clip)$/.test(style.overflowY) && rects.some(r => r.bottom > block.bottom + 1))
      ? "clipped" : (inline || shrinkToFit || style.whiteSpace === "nowrap") && singleLine ? "intrinsic" : "wrap";
  if (unsupported || !["none", "uppercase", "lowercase"].includes(style.textTransform) || style.direction === "rtl" ||
      px(style.wordSpacing) || style.wordBreak !== "normal" || style.overflowWrap !== "normal")
    warn("Some CSS text shaping or baseline settings may differ in Figma");
  for (const r of localSkips) onSkip?.(r);
  return {
    box: inline ? { ...content, h: Math.max(content.h, line) } : content,
    text: {
      ...textStyle(style, line, hints, warn),
      ...(pieces[0]?.style.color ? { color: pieces[0].style.color } : {}),
      value,
      align: alignment(style),
      runs,
      metrics: {
        segments: pieces.filter(piece => piece.rects.length > 0 || piece.lineBreak).length,
        rects: rects.map(r => rectBox(r, block.left, block.top)),
        content,
        direction: style.direction === "rtl" ? "rtl" : "ltr",
        whiteSpace: style.whiteSpace,
        wordSpacing: px(style.wordSpacing),
        wordBreak: style.wordBreak,
        overflowWrap: style.overflowWrap,
        writingMode: style.writingMode,
        sizing,
      },
    },
  };
}
