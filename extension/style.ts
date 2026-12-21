import type { Color, Gradient } from "../shared/schema";
export const px = (s: string) => parseFloat(s) || 0;
export const clear = { r: 0, g: 0, b: 0, a: 0 };

export function color(s: string): Color {
  const values = s.match(/[\d.]+/g)?.map(Number);
  if (!s.startsWith("rgb") || !values) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = s;
    ctx.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
    return { r: r / 255, g: g / 255, b: b / 255, a: a / 255 };
  }
  const [r, g, b, a = 1] = values;
  return { r: r / 255, g: g / 255, b: b / 255, a };
}

export function shadows(s: string, warn: (msg: string) => void) {
  if (s === "none") return [];
  return s.split(/,(?![^(]*\))/).flatMap((part) => {
    const ink = part.match(/(?:rgba?|oklab|oklch|color)\([^)]+\)/)?.[0];
    const lengths = part.match(/-?[\d.]+px/g)?.map(px);
    if (!ink || !lengths) {
      warn("Shadow omitted");
      return [];
    }
    const [x, y, blur = 0, spread = 0] = lengths;
    if (!color(ink).a) return [];
    return [
      { color: color(ink), x, y, blur, spread, inset: part.includes("inset") },
    ];
  });
}

function splitTopLevel(input: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (ch === "(") depth++;
    else if (ch === ")") depth = Math.max(0, depth - 1);
    else if (ch === "," && depth === 0) {
      out.push(input.slice(start, i).trim());
      start = i + 1;
    }
  }
  out.push(input.slice(start).trim());
  return out.filter(Boolean);
}

/** Parse a single CSS linear-gradient(...) expression into normalized stops. */
export function parseLinearGradient(bgImage: string): Gradient | undefined {
  const trimmed = bgImage.trim();
  if (!trimmed.startsWith("linear-gradient(") || !trimmed.endsWith(")")) {
    return undefined;
  }
  const inner = trimmed.slice("linear-gradient(".length, -1);
  const parts = splitTopLevel(inner);
  if (parts.length < 2) return undefined;

  let angle = 180;
  let stopStart = 0;
  const first = parts[0].toLowerCase();
  if (first.endsWith("deg")) {
    const deg = parseFloat(first);
    if (Number.isFinite(deg)) {
      angle = deg;
      stopStart = 1;
    }
  } else if (first.endsWith("turn")) {
    const turn = parseFloat(first);
    if (Number.isFinite(turn)) {
      angle = turn * 360;
      stopStart = 1;
    }
  } else if (first.startsWith("to ")) {
    const dir = first.slice(3).trim();
    const map: Record<string, number> = {
      top: 0,
      "top right": 45,
      "right top": 45,
      right: 90,
      "bottom right": 135,
      "right bottom": 135,
      bottom: 180,
      "bottom left": 225,
      "left bottom": 225,
      left: 270,
      "top left": 315,
      "left top": 315,
    };
    if (dir in map) {
      angle = map[dir];
      stopStart = 1;
    } else {
      return undefined;
    }
  }

  const rawStops = parts.slice(stopStart);
  if (rawStops.length < 2) return undefined;

  const stops: Array<{ color: Color; pos: number | null }> = [];
  for (const item of rawStops) {
    const m = /^(.+?)(?:\s+([\d.]+)%)?$/.exec(item);
    if (!m) return undefined;
    const rawColor = m[1].trim();
    const pct = m[2] !== undefined ? parseFloat(m[2]) / 100 : null;
    if (pct !== null && !Number.isFinite(pct)) return undefined;
    try {
      stops.push({
        color: color(rawColor),
        pos: pct === null ? null : Math.max(0, Math.min(1, pct)),
      });
    } catch {
      return undefined;
    }
  }

  if (stops[0].pos === null) stops[0].pos = 0;
  if (stops[stops.length - 1].pos === null) stops[stops.length - 1].pos = 1;
  let lastDefined = 0;
  for (let i = 1; i < stops.length; i++) {
    if (stops[i].pos !== null) {
      const span = i - lastDefined;
      if (span > 1) {
        const startPos = stops[lastDefined].pos!;
        const endPos = stops[i].pos!;
        for (let j = 1; j < span; j++) {
          stops[lastDefined + j].pos = startPos + ((endPos - startPos) * j) / span;
        }
      }
      lastDefined = i;
    }
  }

  return {
    angle,
    stops: stops.map((s) => ({
      position: Math.max(0, Math.min(1, s.pos ?? 0)),
      color: s.color,
    })),
  };
}

export type Quad = [number, number, number, number];

// Resolve one CSS corner radius against the element box. Percentages use the
// border-box width for the horizontal axis and height for the vertical axis.
// Figma corners are circular, so an elliptical radius keeps the smaller axis
// and reports the approximation.
function resolveCornerRadius(
  value: string,
  width: number,
  height: number,
): { radius: number; elliptical: boolean } {
  const [horizontalToken = "0", verticalToken] = value.trim().split(/\s+/);
  const length = (token: string, basis: number) => {
    const n = parseFloat(token);
    if (!Number.isFinite(n)) return 0;
    return token.endsWith("%") ? (n / 100) * basis : n;
  };
  const horizontal = length(horizontalToken, width);
  const vertical = length(verticalToken ?? horizontalToken, height);
  return {
    radius: Math.min(horizontal, vertical),
    elliptical: Math.abs(horizontal - vertical) > 0.01,
  };
}

export function appearance(
  s: CSSStyleDeclaration,
  warn: (msg: string) => void,
  box: { width: number; height: number },
) {
  const widths = [
    s.borderTopWidth,
    s.borderRightWidth,
    s.borderBottomWidth,
    s.borderLeftWidth,
  ].map(px) as Quad;
  const styles = [
    s.borderTopStyle,
    s.borderRightStyle,
    s.borderBottomStyle,
    s.borderLeftStyle,
  ];
  const colors = [
    s.borderTopColor,
    s.borderRightColor,
    s.borderBottomColor,
    s.borderLeftColor,
  ];
  const firstActiveIdx = widths.findIndex((w, i) => w > 0 && styles[i] !== "none");
  const activeStyle = firstActiveIdx >= 0 ? styles[firstActiveIdx] : "solid";
  const activeColor = firstActiveIdx >= 0 ? colors[firstActiveIdx] : s.borderTopColor;
  const hasUnevenColor = widths.some(
    (w, i) => w > 0 && colors[i] !== activeColor,
  );
  if (hasUnevenColor) {
    warn("Border color approximated across edges");
  }
  const hasNonUniformWidths = new Set(widths).size > 1;
  const maxWidth = Math.max(...widths);
  const borderStyle =
    activeStyle === "dashed"
      ? ("dashed" as const)
      : activeStyle === "dotted"
        ? ("dotted" as const)
        : activeStyle === "solid" || activeStyle === "none"
          ? ("solid" as const)
          : ("other" as const);
  if (borderStyle === "other" && maxWidth > 0) {
    warn("Border style approximated as solid");
  }

  const transformNeedsApprox = (() => {
    if (s.transform === "none") return false;
    if (s.transform.startsWith("translate(")) return false;
    const m = /^matrix\(([^)]+)\)$/.exec(s.transform);
    if (!m) return true;
    const v = m[1].split(",").map(Number);
    return !(v[0] === 1 && v[1] === 0 && v[2] === 0 && v[3] === 1);
  })();
  if (transformNeedsApprox || s.filter !== "none") {
    warn("Transform or filter approximated");
  }
  if (s.backdropFilter !== "none") {
    warn("Backdrop filter approximated");
  }
  const cornerRadii = [
    s.borderTopLeftRadius,
    s.borderTopRightRadius,
    s.borderBottomRightRadius,
    s.borderBottomLeftRadius,
  ].map((value) => resolveCornerRadius(value, box.width, box.height));
  if (cornerRadii.some((corner) => corner.elliptical)) {
    warn("Non-pixel or elliptical corner approximated");
  }
  const parsedZ = Number.parseInt(s.zIndex, 10);
  const gradient = parseGradient(s.backgroundImage);
  // Box margins are what separate block siblings and shift flex items inside
  // their line; without them a measured stack cannot tell a margin from a gap.
  const margins = [s.marginTop, s.marginRight, s.marginBottom, s.marginLeft].map(px);

  return {
    paint: color(s.backgroundColor),
    opacity: +s.opacity,
    stroke: {
      width: hasNonUniformWidths ? maxWidth : widths[0],
      color: color(activeColor),
    },
    ...(hasNonUniformWidths ? { borderWidths: widths } : {}),
    ...(borderStyle !== "solid" ? { borderStyle } : {}),
    ...(gradient ? { gradient } : {}),
    ...(Number.isFinite(parsedZ) && parsedZ !== 0 ? { zIndex: parsedZ } : {}),
    padding: [s.paddingTop, s.paddingRight, s.paddingBottom, s.paddingLeft].map(
      (v, i) => px(v) + widths[i],
    ) as Quad,
    ...(margins.some((v) => v !== 0) ? { margin: margins as Quad } : {}),
    radii: cornerRadii.map((corner) => corner.radius) as Quad,
    shadows: shadows(s.boxShadow, warn),
    clip: [s.overflowX, s.overflowY].some((v) => v !== "visible"),
    floating: ["absolute", "fixed", "sticky"].includes(s.position),
    grow: px(s.flexGrow) > 0,
  };
}

export type GradientType = "linear" | "radial" | "conic";

function parseGradient(bgImage: string): Gradient | undefined {
  const trimmed = bgImage.trim();
  if (trimmed.startsWith("linear-gradient(")) {
    return parseLinearGradient(trimmed);
  }
  if (trimmed.startsWith("radial-gradient(")) {
    return parseRadialGradient(trimmed);
  }
  if (trimmed.startsWith("conic-gradient(")) {
    return parseConicGradient(trimmed);
  }
  return undefined;
}

function parseRadialGradient(bgImage: string): Gradient | undefined {
  const trimmed = bgImage.trim();
  if (!trimmed.startsWith("radial-gradient(") || !trimmed.endsWith(")")) {
    return undefined;
  }
  const inner = trimmed.slice("radial-gradient(".length, -1);
  const parts = splitTopLevel(inner);
  if (parts.length < 2) return undefined;

  let shape = "circle";
  let size = "farthest-corner";
  let position = "center";
  let stopStart = 0;

  for (let i = 0; i < Math.min(3, parts.length); i++) {
    const part = parts[i].toLowerCase().trim();
    if (["circle", "ellipse"].includes(part)) {
      shape = part;
      stopStart = i + 1;
    } else if (["closest-side", "closest-corner", "farthest-side", "farthest-corner"].includes(part)) {
      size = part;
      stopStart = i + 1;
    } else if (part.startsWith("at ")) {
      position = part.slice(3);
      stopStart = i + 1;
    }
  }

  const rawStops = parts.slice(stopStart);
  if (rawStops.length < 2) return undefined;

  const stops: Array<{ color: Color; pos: number | null }> = [];
  for (const item of rawStops) {
    const m = /^(.+?)(?:\s+([\d.]+)%)?$/.exec(item);
    if (!m) return undefined;
    const rawColor = m[1].trim();
    const pct = m[2] !== undefined ? parseFloat(m[2]) / 100 : null;
    if (pct !== null && !Number.isFinite(pct)) return undefined;
    try {
      stops.push({
        color: color(rawColor),
        pos: pct === null ? null : Math.max(0, Math.min(1, pct)),
      });
    } catch {
      return undefined;
    }
  }

  if (stops[0].pos === null) stops[0].pos = 0;
  if (stops[stops.length - 1].pos === null) stops[stops.length - 1].pos = 1;
  let lastDefined = 0;
  for (let i = 1; i < stops.length; i++) {
    if (stops[i].pos !== null) {
      const span = i - lastDefined;
      if (span > 1) {
        const startPos = stops[lastDefined].pos!;
        const endPos = stops[i].pos!;
        for (let j = 1; j < span; j++) {
          stops[lastDefined + j].pos = startPos + ((endPos - startPos) * j) / span;
        }
      }
      lastDefined = i;
    }
  }

  return {
    angle: 0,
    type: "radial",
    shape: (["circle", "ellipse"].includes(shape) ? shape : "circle") as "circle" | "ellipse",
    size,
    position,
    stops: stops.map((s) => ({
      position: Math.max(0, Math.min(1, s.pos ?? 0)),
      color: s.color,
    })),
  };
}

function parseConicGradient(bgImage: string): Gradient | undefined {
  const trimmed = bgImage.trim();
  if (!trimmed.startsWith("conic-gradient(") || !trimmed.endsWith(")")) {
    return undefined;
  }
  const inner = trimmed.slice("conic-gradient(".length, -1);
  const parts = splitTopLevel(inner);
  if (parts.length < 2) return undefined;

  let angle = 0;
  let position = "center";
  let stopStart = 0;

  const first = parts[0].toLowerCase().trim();
  if (first.endsWith("deg")) {
    const deg = parseFloat(first);
    if (Number.isFinite(deg)) {
      angle = deg;
      stopStart = 1;
    }
  } else if (first.startsWith("at ")) {
    position = first.slice(3);
    stopStart = 1;
  } else if (first.startsWith("from ")) {
    const deg = parseFloat(first.slice(5));
    if (Number.isFinite(deg)) {
      angle = deg;
      stopStart = 1;
    }
  }

  if (stopStart === 0 && parts[1]?.toLowerCase().startsWith("at ")) {
    position = parts[1].slice(3);
    stopStart = 2;
  }

  const rawStops = parts.slice(stopStart);
  if (rawStops.length < 2) return undefined;

  const stops: Array<{ color: Color; pos: number | null }> = [];
  for (const item of rawStops) {
    const m = /^(.+?)(?:\s+([\d.]+)%)?$/.exec(item);
    if (!m) return undefined;
    const rawColor = m[1].trim();
    const pct = m[2] !== undefined ? parseFloat(m[2]) / 100 : null;
    if (pct !== null && !Number.isFinite(pct)) return undefined;
    try {
      stops.push({
        color: color(rawColor),
        pos: pct === null ? null : Math.max(0, Math.min(1, pct)),
      });
    } catch {
      return undefined;
    }
  }

  if (stops[0].pos === null) stops[0].pos = 0;
  if (stops[stops.length - 1].pos === null) stops[stops.length - 1].pos = 1;
  let lastDefined = 0;
  for (let i = 1; i < stops.length; i++) {
    if (stops[i].pos !== null) {
      const span = i - lastDefined;
      if (span > 1) {
        const startPos = stops[lastDefined].pos!;
        const endPos = stops[i].pos!;
        for (let j = 1; j < span; j++) {
          stops[lastDefined + j].pos = startPos + ((endPos - startPos) * j) / span;
        }
      }
      lastDefined = i;
    }
  }

  return {
    angle,
    type: "conic",
    position,
    stops: stops.map((s) => ({
      position: Math.max(0, Math.min(1, s.pos ?? 0)),
      color: s.color,
    })),
  };
}
