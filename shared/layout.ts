import type { Layer } from "./schema";

export type Stack = {
  axis: "row" | "column";
  main: "start" | "center" | "end" | "between";
  cross: "start" | "center" | "end";
  gap: number;
  error: number;
};

/** Translate measured block margins into native spacing or child wrapper padding. */
export function prepareDocumentFlow(node: Layer): Layer {
  if (node.kind !== "frame") return node;
  const children = node.children.map(prepareDocumentFlow);
  const next = { ...node, children };
  const items = children.filter(child => !child.floating);
  if (!node.documentFlow || node.scroll || node.clip || items.length < 2 ||
      !items.some(child => child.kind === "text" && child.text.metrics || child.kind === "frame" && child.documentFlow))
    return next;

  const [top, right, bottom, left] = node.padding;
  const width = node.box.w - left - right;
  const first = items[0].box;
  const last = items[items.length - 1].box;
  const trailing = node.box.h - (last.y + last.h);
  const gaps = items.slice(1).map(({ box }, i) => box.y - items[i].box.y - items[i].box.h);
  if (first.y < top - 0.2 || trailing < bottom - 0.2 || gaps.some(gap => gap < -0.1) ||
      items.some(({ box }) => box.x < left - 0.2 || box.x + box.w > left + width + 0.2))
    return next;

  const gap = Math.max(0, Math.min(...gaps));
  const spacing = new Map(items.map((child, i) => [child, Math.max(0, (gaps[i - 1] ?? gap) - gap)]));
  const clear = { r: 0, g: 0, b: 0, a: 0 };
  const arranged = children.map((child): Layer => {
    if (child.floating) return child;
    const inset = Math.max(0, child.box.x - left);
    const lead = spacing.get(child)!;
    if (lead < 0.05 && inset < 0.05) return child;
    return {
      kind: "frame",
      name: child.name + " · Flow spacing",
      box: { x: left, y: child.box.y - lead, w: width, h: child.box.h + lead },
      children: [{ ...child, box: { ...child.box, x: inset, y: lead } }],
      padding: [lead, Math.max(0, width - inset - child.box.w), 0, inset],
      flow: "column",
      documentFlow: true,
      opacity: 1,
      paint: clear,
      radii: [0, 0, 0, 0],
      stroke: { width: 0, color: clear },
      shadows: [],
      clip: false,
      floating: false,
      grow: false,
    };
  });
  const stack: Layer = {
    ...next,
    flow: "column",
    justify: "start",
    align: "start",
    padding: [Math.max(0, first.y), right, Math.max(0, trailing), left],
    children: arranged,
  };
  return inferStack(stack) ? stack : next;
}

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
