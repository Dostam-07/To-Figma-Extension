import type { Layer } from "./schema";

export type Stack = {
  axis: "row" | "column";
  main: "start" | "center" | "end" | "between";
  cross: "start" | "center" | "end";
  gap: number;
  error: number;
};

// Solve the inverse layout problem on observed border boxes. Keep CSS intent
// as a tie breaker but require every predicted origin to pass the error gate.
export function inferStack(node: Layer): Stack | null {
  const items = node.children.filter((n) => !n.floating);
  if (
    node.flow === "free" ||
    node.scroll ||
    !items.length ||
    (node.flow === "infer" && items.length < 2)
  )
    return null;
  const axes =
    node.flow === "infer" ? (["column", "row"] as const) : [node.flow];
  const [top, right, bottom, left] = node.padding;
  const candidates: Stack[] = [];
  for (const axis of axes) {
    const row = axis === "row";
    const start = row ? left : top,
      side = row ? top : left;
    const span = row ? node.box.w - left - right : node.box.h - top - bottom;
    const breadth = row ? node.box.h - top - bottom : node.box.w - left - right;
    const cells = items.map(({ box: b }) =>
      row ? [b.x, b.y, b.w, b.h] : [b.y, b.x, b.h, b.w],
    );
    const gaps = cells.slice(1).map(([x], i) => x - cells[i][0] - cells[i][2]);
    if (gaps.some((v) => v < -0.1)) continue;
    const gap = Math.max(
      0,
      gaps.reduce((a, b) => a + b, 0) / (gaps.length || 1),
    );
    const room = span - cells.reduce((a, c) => a + c[2], 0);
    const factors = { start: 0, center: 0.5, end: 1 };
    for (const main of ["start", "center", "end", "between"] as const) {
      if (main === "between" && (!gaps.length || room < 0)) continue;
      const spacing = main === "between" ? room / gaps.length : gap;
      for (const cross of ["start", "center", "end"] as const) {
        let cursor =
          start +
          (main === "between" ? 0 : (room - gap * gaps.length) * factors[main]);
        let error = 0;
        for (const [x, y, w, h] of cells) {
          error = Math.max(
            error,
            Math.abs(x - cursor),
            Math.abs(y - side - (breadth - h) * factors[cross]),
          );
          cursor += w + spacing;
        }
        if (error <= 0.75)
          candidates.push({ axis, main, cross, gap: spacing, error });
      }
    }
  }
  const penalty = (s: Stack) =>
    Number(s.main !== node.justify) + Number(s.cross !== node.align);
  return (
    candidates.sort((a, b) =>
      Math.abs(a.error - b.error) < 0.05
        ? penalty(a) - penalty(b)
        : a.error - b.error,
    )[0] ?? null
  );
}
