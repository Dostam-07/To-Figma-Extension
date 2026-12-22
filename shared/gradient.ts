import type { Gradient, Layer } from "./schema";

export function radialTransform(
  g: NonNullable<Gradient["radial"]>,
): [[number, number, number], [number, number, number]] {
  // The transform maps object coordinates into Figma's unit gradient space.
  const sx = 0.5 / g.rx;
  const sy = 0.5 / g.ry;
  return [
    [sx, 0, 0.5 - sx * g.cx],
    [0, sy, 0.5 - sy * g.cy],
  ];
}

function conicCenter(g: Gradient): [number, number] {
  if (g.conic) return [g.conic.cx, g.conic.cy];
  const tokens = (g.position ?? "center").trim().split(/\s+/).filter(Boolean);
  let x = "center";
  let y = "center";
  if (tokens.length === 1) {
    const token = tokens[0];
    if (token === "top" || token === "bottom") y = token;
    else x = token;
  } else if (tokens.length >= 2) {
    [x, y] = tokens;
    if (x === "top" || x === "bottom" || y === "left" || y === "right")
      [x, y] = [y, x];
  }
  const normalize = (
    value: string,
    start: string,
    end: string,
  ): number =>
    value === start
      ? 0
      : value === end
        ? 1
        : value === "center"
          ? 0.5
          : value.endsWith("%")
            ? parseFloat(value) / 100
            : parseFloat(value) === 0
              ? 0
              : 0.5;
  return [normalize(x, "left", "right"), normalize(y, "top", "bottom")];
}

export function conicTransform(
  g: Gradient,
  width = 1,
  height = 1,
): [[number, number, number], [number, number, number]] {
  // CSS conic gradients start at 12 o'clock and turn clockwise. Figma's
  // angular gradient starts at +x and turns clockwise in its gradient space.
  // Account for the box aspect so CSS angles stay circular on screen.
  const [cx, cy] = conicCenter(g);
  const phi = ((90 - g.angle) * Math.PI) / 180;
  const cos = Math.cos(phi);
  const sin = Math.sin(phi);
  const aspect = width > 0 && height > 0 ? height / width : 1;
  const m00 = cos;
  const m01 = -sin * aspect;
  const m10 = sin;
  const m11 = cos * aspect;
  return [
    [m00, m01, 0.5 - (m00 * cx + m01 * cy)],
    [m10, m11, 0.5 - (m10 * cx + m11 * cy)],
  ];
}

export function gradientsInPaintOrder(layer: Layer): Gradient[] {
  return layer.gradient
    ? [...(layer.gradientUnderlays ?? [])].reverse().concat(layer.gradient)
    : [];
}
