import type { Color, Gradient } from "../shared/schema";
export const px = (s: string) => parseFloat(s) || 0;
export const clear = { r: 0, g: 0, b: 0, a: 0 };

export function color(s: string): Color {
  const values = s.match(/[\d.]+/g)?.map(Number);
  if (!s.startsWith("rgb") || !values) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "transparent";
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

const stopPosition = /\s+(-?(?:\d+\.?\d*|\.\d+)(%|px|deg|turn)?)$/;

function gradientStops(parts: string[], resolve: (value: string) => number) {
  const stops: Array<{ color: Color; position: number | undefined }> = [];
  for (const part of parts) {
    // A stop may supply two positions, producing a solid span with hard edges.
    let token = part;
    const positions: number[] = [];
    for (let i = 0; i < 2; i++) {
      const match = stopPosition.exec(token);
      if (!match) break;
      positions.unshift(resolve(match[1]));
      token = token.slice(0, match.index);
    }
    if (
      !CSS.supports("color", token) ||
      positions.some((v) => !Number.isFinite(v))
    )
      return;
    const ink = color(token);
    for (const position of positions.length ? positions : [undefined])
      stops.push({ color: ink, position });
  }
  if (stops.length < 2 || stops.length > 16) return;
  stops[0].position ??= 0;
  stops[stops.length - 1].position ??= 1;
  let last = 0;
  for (let i = 1; i < stops.length; i++) {
    const position = stops[i].position;
    if (position === undefined) continue;
    const start = stops[last].position!;
    stops[i].position = Math.max(start, position);
    for (let j = last + 1; j < i; j++)
      stops[j].position =
        start + ((stops[i].position! - start) * (j - last)) / (i - last);
    last = i;
  }
  return stops.map(({ color, position }) => ({
    color,
    position: Math.max(0, Math.min(1, position!)),
  }));
}

function percent(value: string): number {
  return value.endsWith("%")
    ? parseFloat(value) / 100
    : value === "0"
      ? 0
      : NaN;
}

function gradientParts(image: string, kind: string) {
  const prefix = kind + "-gradient(";
  if (
    !image.startsWith(prefix) ||
    !image.endsWith(")") ||
    splitTopLevel(image).length !== 1
  )
    return [];
  return splitTopLevel(image.slice(prefix.length, -1));
}

/** Parse a single CSS linear gradient into normalized stops. */
export function parseLinearGradient(
  bgImage: string,
  box?: BoxSize,
): Gradient | undefined {
  const parts = gradientParts(bgImage.trim(), "linear");
  if (parts.length < 2) return;
  let angle = 180;
  const first = parts[0].toLowerCase();
  const dirs: Record<string, number> = {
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
  if (/^-?[\d.]+(?:deg|turn)$/.test(first)) {
    angle = parseFloat(first) * (first.endsWith("turn") ? 360 : 1);
    parts.shift();
  } else if (first.startsWith("to ")) {
    angle = dirs[first.slice(3)];
    if (!Number.isFinite(angle)) return;
    parts.shift();
  }
  const rad = (angle * Math.PI) / 180;
  const length =
    box &&
    Math.abs(Math.sin(rad)) * box.width + Math.abs(Math.cos(rad)) * box.height;
  const stops = gradientStops(parts, (v) =>
    v.endsWith("px") && length ? parseFloat(v) / length : percent(v),
  );
  if (stops) return { angle, stops };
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
  const firstActiveIdx = widths.findIndex(
    (w, i) => w > 0 && styles[i] !== "none",
  );
  const activeStyle = firstActiveIdx >= 0 ? styles[firstActiveIdx] : "solid";
  const activeColor =
    firstActiveIdx >= 0 ? colors[firstActiveIdx] : s.borderTopColor;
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
  const [gradient, ...gradientUnderlays] = backgroundGradients(s, box, warn);
  // Box margins are what separate block siblings and shift flex items inside
  // their line; without them a measured stack cannot tell a margin from a gap.
  const margins = [
    s.marginTop,
    s.marginRight,
    s.marginBottom,
    s.marginLeft,
  ].map(px);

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
    ...(gradientUnderlays.length ? { gradientUnderlays } : {}),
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

type BoxSize = { width: number; height: number };

function length(token: string, basis: number): number {
  if (token.endsWith("px")) return parseFloat(token);
  return percent(token) * basis;
}

function radialPosition(position: string, box: BoxSize) {
  let [x = "center", y = "center", extra] = position.split(/\s+/);
  if (extra) return;
  if (x === "top" || x === "bottom" || y === "left" || y === "right")
    [x, y] = [y, x];
  const resolve = (value: string, basis: number, start: string, end: string) =>
    value === start
      ? 0
      : value === end
        ? basis
        : value === "center"
          ? basis / 2
          : length(value, basis);
  return [
    resolve(x, box.width, "left", "right"),
    resolve(y, box.height, "top", "bottom"),
  ];
}

function parseRadialGradient(
  image: string,
  box: BoxSize,
): Gradient | undefined {
  const parts = gradientParts(image, "radial");
  if (parts.length < 2 || box.width <= 0 || box.height <= 0) return;
  let sizing = "";
  let position = "center";
  if (/^(?:circle|ellipse|at |closest-|farthest-|[-.\d])/.test(parts[0])) {
    const header = parts.shift()!;
    [sizing, position = "center"] = header
      .replace(/^at /, " at ")
      .split(/\s+at\s+/);
  }

  const center = radialPosition(position, box);
  if (!center) return;
  const [x, y] = center;
  const tokens = sizing.trim().split(/\s+/).filter(Boolean);
  const values = tokens.filter(
    (token) => token !== "circle" && token !== "ellipse",
  );
  const keyword = /^(closest|farthest)-(side|corner)$/.exec(
    values[0] ?? "farthest-corner",
  );
  const circle = tokens.includes("circle") || (values.length === 1 && !keyword);
  let rx: number;
  let ry: number;
  if (keyword && values.length <= 1) {
    const edge = keyword[1] === "closest" ? Math.min : Math.max;
    const dx = edge(Math.abs(x), Math.abs(box.width - x));
    const dy = edge(Math.abs(y), Math.abs(box.height - y));
    if (circle) {
      rx = ry = keyword[2] === "corner" ? Math.hypot(dx, dy) : edge(dx, dy);
    } else {
      const scale = keyword[2] === "corner" ? Math.SQRT2 : 1;
      rx = dx * scale;
      ry = dy * scale;
    }
  } else {
    if (values.length !== (circle ? 1 : 2)) return;
    rx = length(values[0], box.width);
    ry = circle ? rx : length(values[1], box.height);
  }
  if (![x, y, rx, ry].every(Number.isFinite) || rx <= 0 || ry <= 0) return;
  const stops = gradientStops(parts, (v) =>
    v.endsWith("px") ? parseFloat(v) / rx : percent(v),
  );
  if (!stops) return;
  const radial = {
    cx: x / box.width,
    cy: y / box.height,
    rx: rx / box.width,
    ry: ry / box.height,
  };
  if (
    Object.values(radial).some((v) => Math.abs(v) > 1000) ||
    radial.rx < 0.000001 ||
    radial.ry < 0.000001
  )
    return;
  return { angle: 0, type: "radial", radial, stops };
}

function parseConicGradient(
  image: string,
  box: BoxSize,
): Gradient | undefined {
  const parts = gradientParts(image, "conic");
  if (parts.length < 2) return;
  let angle = 0;
  let position = "center";
  if (/^(from|at) /.test(parts[0])) {
    const match = /^(?:from (-?[\d.]+)(deg|turn))?(?:\s*at (.+))?$/.exec(
      parts.shift()!,
    );
    if (!match) return;
    if (match[1])
      angle = parseFloat(match[1]) * (match[2] === "turn" ? 360 : 1);
    if (match[3]) position = match[3];
  }
  const stops = gradientStops(parts, (v) =>
    v.endsWith("deg")
      ? parseFloat(v) / 360
      : v.endsWith("turn")
        ? parseFloat(v)
        : percent(v),
  );
  if (!stops) return;
  const center =
    box.width > 0 && box.height > 0
      ? radialPosition(position, box)
      : undefined;
  const conic =
    center &&
    [center[0] / box.width, center[1] / box.height].every(
      (value) => Number.isFinite(value) && Math.abs(value) <= 1000,
    )
      ? { cx: center[0] / box.width, cy: center[1] / box.height }
      : undefined;
  return { angle, type: "conic", position, ...(conic ? { conic } : {}), stops };
}

function backgroundGradients(
  s: CSSStyleDeclaration,
  box: BoxSize,
  warn: (message: string) => void,
) {
  const images = splitTopLevel(s.backgroundImage);
  if (!images.some((image) => image.includes("gradient("))) return [];
  const sizes = splitTopLevel(s.backgroundSize);
  const gradients = images.slice(0, 16).flatMap((image, i) => {
    const size = sizes[i % sizes.length]?.trim();
    if (
      size &&
      size !== "auto" &&
      size !== "auto auto" &&
      size !== "100% 100%" &&
      size !== "100%" &&
      size !== "100% auto" &&
      size !== "auto 100%"
    )
      return [];
    const gradient =
      parseLinearGradient(image, box) ??
      parseRadialGradient(image, box) ??
      parseConicGradient(image, box);
    return gradient ? [gradient] : [];
  });
  if (gradients.length && gradients.length !== images.length)
    warn("Multiple backgrounds or gradient omitted");
  return gradients;
}
