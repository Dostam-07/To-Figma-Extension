import type { Layer } from "./schema";

export type Stack = {
  axis: "row" | "column";
  main: "start" | "center" | "end" | "between";
  cross: "start" | "center" | "end";
  gap: number;
  error: number;
  order?: Layer[];
  wrapGap?: number;
  wrapReverse?: boolean;
};

type GridCell = { child: Layer; row: number; column: number; rows: number; columns: number };
export type Grid = { rows: number[]; columns: number[]; rowGap: number; columnGap: number; cells: GridCell[] };

/** A native grid is safe when observed edges identify complete, disjoint cells. */
export function inferGrid(node: Layer): Grid | null {
  if (!node.gridAutoFlow || node.scroll || node.padding.some(Boolean) ||
      node.columnGap === undefined || node.rowGap === undefined ||
      node.children.some(child => child.floating) || !node.children.length) return null;
  const { rowGap, columnGap } = node;
  function tracks(template: string | undefined, gap: number, extent: number) {
    const values = template?.trim().split(/\s+/) ?? [];
    if (!values.length || values.length > 64 || values.some(v => !/^\d+(?:\.\d+)?px$/.test(v))) return null;
    const sizes = values.map(parseFloat);
    const end = sizes.reduce((sum, size) => sum + size + gap, -gap);
    return sizes.every(v => v > 0) && Math.abs(end - extent) <= 0.75 ? sizes : null;
  }
  const rows = tracks(node.gridTemplateRows, rowGap, node.box.h);
  const columns = tracks(node.gridTemplateColumns, columnGap, node.box.w);
  if (!rows || !columns || node.children.length > rows.length * columns.length) return null;
  function span(sizes: number[], gap: number, origin: number, length: number) {
    let start = 0;
    for (let first = 0; first < sizes.length; first++) {
      if (Math.abs(origin - start) <= 0.75) {
        let end = start;
        for (let last = first; last < sizes.length; last++) {
          end += sizes[last];
          if (Math.abs(origin + length - end) <= 0.75) return [first, last + 1] as const;
          end += gap;
        }
        return null;
      }
      start += sizes[first] + gap;
    }
    return null;
  }
  const occupied = new Set<number>();
  const cells: GridCell[] = [];
  for (const child of node.children) {
    const x = span(columns, columnGap, child.box.x, child.box.w);
    const y = span(rows, rowGap, child.box.y, child.box.h);
    if (!x || !y) return null;
    for (let row = y[0]; row < y[1]; row++) {
      for (let col = x[0]; col < x[1]; col++) {
        const index = row * columns.length + col;
        if (occupied.has(index)) return null;
        occupied.add(index);
      }
    }
    cells.push({ child, row: y[0], column: x[0], rows: y[1] - y[0], columns: x[1] - x[0] });
  }
  return { rows, columns, rowGap, columnGap, cells };
}

/**
 * Fold CSS margins into transparent child wrappers. The stack solver and the
 * document-flow spacer both read spacing from box edges, so a margin between
 * siblings used to look like an unexplained offset on the first child and a
 * different gap afterwards, and the container stayed measured. With the margin
 * held as wrapper padding, the boxes the solver sees are the boxes CSS laid out.
 */
function marginWrapped(node: Layer): Layer {
  if (node.gridAutoFlow || node.scroll) return node;
  if (!node.children.some((child) => !child.floating &&
    child.margin?.some((v) => Math.abs(v) >= 0.05)))
    return node;
  const children = node.children.map((child) => {
    const margin = child.margin;
    if (child.floating || !margin || !margin.some((v) => Math.abs(v) >= 0.05))
      return child;
    const [top, right, bottom, left] = margin.map((v) => Math.max(0, v));
    return spacingFrame(
      child.name + " \u00b7 Margin",
      {
        x: child.box.x - left,
        y: child.box.y - top,
        w: child.box.w + left + right,
        h: child.box.h + top + bottom,
      },
      [{ ...child, box: { ...child.box, x: left, y: top } }],
      [top, right, bottom, left],
    );
  });
  return { ...node, children };
}

/**
 * A negative top margin that pulls a block over its previous sibling (a common
 * hero-under-header pattern) cannot be represented by one uniform Auto Layout
 * gap. Keep that overlapping block in its measured position as an absolute
 * child so the surrounding document flow can still be native Auto Layout and
 * sibling sections reflow when text grows.
 */
function detachOverlappingPullups(node: Layer): Layer {
  if (!node.documentFlow) return node;
  let previous: Layer | null = null;
  let changed = false;
  const children = node.children.map((child) => {
    if (child.floating) return child;
    const pulledUp = (child.margin?.[0] ?? 0) < -0.5;
    if (previous && pulledUp && child.box.y < previous.box.y + previous.box.h - 0.1) {
      changed = true;
      return { ...child, floating: true };
    }
    previous = child;
    return child;
  });
  return changed ? { ...node, children } : node;
}

/**
 * A transform or scroll-triggered settle can leave two block siblings a few
 * pixels overlapped even though the page flows them edge to edge. Snap those
 * tiny overlaps back to contact before document flow so the whole container
 * stays native Auto Layout; genuinely overlapping pull-ups (negative margins)
 * are detached separately.
 */
function alignTinyDocumentOverlaps(node: Layer): Layer {
  if (!node.documentFlow || node.scroll || node.gridAutoFlow) return node;
  let changed = false;
  let previousBottom: number | undefined;
  const tolerance = 8;
  const children = node.children.map((child) => {
    if (child.floating) return child;
    if (
      previousBottom !== undefined &&
      child.box.y < previousBottom - 0.1 &&
      previousBottom - child.box.y <= tolerance
    ) {
      changed = true;
      const shifted = { ...child, box: { ...child.box, y: previousBottom } };
      previousBottom = shifted.box.y + shifted.box.h;
      return shifted;
    }
    previousBottom = child.box.y + child.box.h;
    return child;
  });
  return changed ? { ...node, children } : node;
}

/**
 * Translate measured block margins into native spacing or child wrapper padding.
 * Margin wrappers are kept only when they are what turns a measured container
 * into an Auto Layout one, so an unchanged tree gains no wrapper layers and no
 * inert sizing modes.
 */
/**
 * Group consecutive inline-block / floated siblings that share a horizontal row
 * inside a block-flow container into a row frame so the parent container can
 * remain a vertical Auto Layout stack instead of falling back to measured flow.
 */
function groupInlineRows(node: Layer): Layer {
  if (!node.documentFlow || node.scroll || node.gridAutoFlow || node.children.length < 2) {
    return node;
  }
  const items = node.children;
  const out: Layer[] = [];
  let changed = false;
  for (let i = 0; i < items.length;) {
    const first = items[i];
    if (first.floating || first.kind === "svg") {
      out.push(first);
      i++;
      continue;
    }
    let end = i + 1;
    let rowTop = first.box.y;
    let rowBottom = first.box.y + first.box.h;
    let prevRight = first.box.x + first.box.w;
    while (end < items.length) {
      const next = items[end];
      if (next.floating || next.kind === "svg") break;
      const overlapY =
        Math.min(rowBottom, next.box.y + next.box.h) -
        Math.max(rowTop, next.box.y);
      const minH = Math.min(rowBottom - rowTop, next.box.h);
      if (
        overlapY > Math.max(1, minH * 0.25) &&
        next.box.x >= prevRight - 0.75
      ) {
        rowTop = Math.min(rowTop, next.box.y);
        rowBottom = Math.max(rowBottom, next.box.y + next.box.h);
        prevRight = next.box.x + next.box.w;
        end++;
      } else {
        break;
      }
    }
    const run = items.slice(i, end);
    if (run.length < 2) {
      out.push(first);
      i = end;
      continue;
    }
    const left = Math.min(...run.map((c) => c.box.x));
    const right = Math.max(...run.map((c) => c.box.x + c.box.w));
    const rowFrame: Layer = {
      ...spacingFrame(
        first.name + " · Row",
        { x: left, y: rowTop, w: right - left, h: rowBottom - rowTop },
        run.map((c) => ({
          ...c,
          box: { ...c.box, x: c.box.x - left, y: c.box.y - rowTop },
        })),
        [0, 0, 0, 0],
      ),
      flow: "row",
      documentFlow: undefined,
    };
    if (inferStack(rowFrame)) {
      out.push(rowFrame);
      changed = true;
    } else {
      out.push(...run);
    }
    i = end;
  }
  return changed ? { ...node, children: out } : node;
}

/**
 * When a CSS flex container matches along its main axis (uniform gaps) but
 * fails Auto Layout due to mixed cross-axis alignment (for example
 * `align-items: baseline` or `align-self`), wrap only the off-axis children in
 * padded transparent frames so the flex container becomes native Auto Layout.
 */
function alignFlexCrossOffsets(node: Layer): Layer {
  if (!node.flexDirection || (node.flexWrap && node.flexWrap !== "nowrap") || node.scroll) {
    return node;
  }
  const items = node.children.filter((c) => !c.floating);
  if (items.length < 2) return node;
  const row = node.flexDirection.startsWith("row");
  const [top, right, bottom, left] = node.padding;
  const side = row ? top : left;
  const breadth = row ? node.box.h - top - bottom : node.box.w - left - right;
  if (breadth <= 0) return node;
  // Negative cross-axis offsets (e.g. negative margin or translateY pull-ups)
  // cannot be modeled as Auto Layout padding without losing overlap geometry.
  if (
    items.some((item) => {
      const crossStart = row ? item.box.y : item.box.x;
      const crossSize = row ? item.box.h : item.box.w;
      return crossStart < side - 0.5 || crossStart + crossSize > side + breadth + 0.5;
    })
  ) {
    return node;
  }
  const cells = items.map((item) =>
    row ? [item.box.x, item.box.y, item.box.w, item.box.h] : [item.box.y, item.box.x, item.box.h, item.box.w],
  );
  const gaps = cells.slice(1).map(([x], i) => x - cells[i][0] - cells[i][2]);
  if (gaps.some((v) => v < -0.1)) return node;
  const maxGap = Math.max(...gaps);
  const minGap = Math.min(...gaps);
  if (maxGap - minGap > 1.5) return node;

  let changed = false;
  const children = node.children.map((child) => {
    if (child.floating) return child;
    const crossStart = row ? child.box.y : child.box.x;
    const crossSize = row ? child.box.h : child.box.w;
    const leadPad = Math.max(0, crossStart - side);
    const trailPad = Math.max(0, side + breadth - (crossStart + crossSize));
    if (leadPad < 0.5 && trailPad < 0.5) return child;
    changed = true;
    if (row) {
      return spacingFrame(
        child.name + " · Align",
        { x: child.box.x, y: side, w: child.box.w, h: breadth },
        [{ ...child, box: { ...child.box, x: 0, y: leadPad } }],
        [leadPad, 0, trailPad, 0],
      );
    }
    return spacingFrame(
      child.name + " · Align",
      { x: side, y: child.box.y, w: breadth, h: child.box.h },
      [{ ...child, box: { ...child.box, x: leadPad, y: 0 } }],
      [0, trailPad, 0, leadPad],
    );
  });
  return changed ? { ...node, children } : node;
}

// A pair pinned to opposite edges with different baselines needs flexible
// space between the items. Reproduce each vertical offset as wrapper padding
// and let Figma wrap the pair when it no longer fits on a single line.
function edgeAlignedRow(node: Layer): Layer | undefined {
  if (!node.documentFlow || node.scroll || node.gridAutoFlow || node.flexDirection) return;
  const items = node.children.filter(child => !child.floating);
  if (items.length !== 2) return;
  const [a, b] = items.map(child => child.box);
  const [, right, , left] = node.padding;
  if (Math.abs(a.x - left) > 0.75 || Math.abs(b.x + b.w + right - node.box.w) > 0.75 ||
      a.x + a.w >= b.x || a.y >= b.y + b.h || b.y >= a.y + a.h) return;
  const aligned = alignFlexCrossOffsets({ ...node, flexDirection: "row" });
  const row: Layer = {
    ...aligned, flow: "row", justify: "between", align: "start",
    flexWrap: "wrap", columnGap: 0, rowGap: 0,
  };
  return inferStack(row) ? row : undefined;
}

export function prepareDocumentFlow(node: Layer): Layer {
  if (node.kind !== "frame") return node;
  const children = node.children.map((child, index) => {
    const prepared = prepareDocumentFlow(child);
    // A single inline anchor's DOM rect can cover just the font ink. If the
    // measured line fits in the following whitespace, reserve it before
    // computing the parent stack's gaps and trailing padding.
    const [label] = prepared.children;
    if (node.documentFlow && prepared.role === "action" && prepared.kind === "frame" &&
        !prepared.clip && !prepared.floating && !prepared.scroll && prepared.heightPolicy === "auto" &&
        prepared.children.length === 1 && label.kind === "text" && !label.floating &&
        label.box.y === 0 && Math.abs(label.box.h - label.text.line) < 0.1 &&
        label.box.h > prepared.box.h && prepared.padding.every(p => p === 0) &&
        prepared.paint.a === 0 && !prepared.stroke.width && !prepared.shadows.length &&
        prepared.box.y + label.box.h <= (node.children[index + 1]?.box.y ?? node.box.h))
      return { ...prepared, box: { ...prepared.box, h: label.box.h } };
    return prepared;
  });
  const base = alignTinyDocumentOverlaps({ ...node, children });
  const row = edgeAlignedRow(base);
  if (row) return row;
  // In-flow flex columns can have unequal measured margins. A zero-size
  // wrapper containing only fixed descendants is itself outside that flow.
  if (base.flexDirection === "column" && !base.scroll && !base.gridAutoFlow &&
      (!base.flexWrap || base.flexWrap === "nowrap") && !inferStack(base)) {
    const column = documentFlow({ ...base, documentFlow: true }, true);
    if (inferStack(column)) return column;
  }
  const planned = documentFlow(base, true);
  if (inferStack(planned)) return planned;
  const rowGrouped = groupInlineRows(base);
  if (rowGrouped !== base) {
    const rowPlanned = documentFlow(rowGrouped, true);
    if (inferStack(rowPlanned)) return rowPlanned;
  }
  const detached = detachOverlappingPullups(base);
  if (detached !== base) {
    const detachedFlow = documentFlow(detached, true);
    if (inferStack(detachedFlow)) return detachedFlow;
  }
  const wrapped = marginWrapped(base);
  if (wrapped !== base) {
    const attempt = documentFlow(wrapped, true);
    if (inferStack(attempt)) return attempt;
    const alignedWrapped = alignFlexCrossOffsets(attempt);
    if (alignedWrapped !== attempt && inferStack(alignedWrapped)) return alignedWrapped;
  }
  const aligned = alignFlexCrossOffsets(base);
  if (aligned !== base && inferStack(aligned)) return aligned;
  return planned;
}

const transparent = { r: 0, g: 0, b: 0, a: 0 };
function spacingFrame(name: string, bounds: Layer["box"], children: Layer[], padding: Layer["padding"]): Layer {
  return {
    kind: "frame", name, box: bounds, children, padding,
    flow: "column", documentFlow: true, opacity: 1, paint: transparent,
    radii: [0, 0, 0, 0], stroke: { width: 0, color: transparent }, shadows: [],
    clip: false, floating: false, grow: false,
  };
}

function documentFlow(node: Layer, allowGroups: boolean): Layer {
  const children = node.children;
  const isContent = (child: Layer) =>
    child.kind !== "svg" && !child.floating && !child.scroll;
  const groupCompatible = () => {
    if (!allowGroups) return node;
    const groups: Layer[] = [];
    for (let i = 0; i < children.length;) {
      const first = children[i];
      if (first.floating || !isContent(first)) {
        groups.push(first);
        i++;
        continue;
      }
      let end = i + 1;
      let bottom = first.box.y + first.box.h;
      while (end < children.length) {
        const child = children[end];
        if (child.floating || !isContent(child) || child.box.y < bottom - 0.1) break;
        bottom = child.box.y + child.box.h;
        end++;
      }
      const run = children.slice(i, end);
      if (run.length < 2) {
        groups.push(first);
        i = end;
        continue;
      }
      const left = Math.min(...run.map(child => child.box.x));
      const top = first.box.y;
      const right = Math.max(...run.map(child => child.box.x + child.box.w));
      const hasInterleaving = children.some((child, index) => !child.floating &&
        (index < i || index >= end) && child.box.y < bottom - 0.1 && child.box.y + child.box.h > top + 0.1);
      if (hasInterleaving) groups.push(...run);
      else {
        const group = spacingFrame(first.name + " · Document flow",
          { x: left, y: top, w: right - left, h: bottom - top },
          run.map(child => ({ ...child, box: { ...child.box, x: child.box.x - left, y: child.box.y - top } })),
          [0, 0, 0, 0]);
        const planned = documentFlow(group, false);
        if (inferStack(planned)) groups.push(planned);
        else groups.push(...run);
      }
      i = end;
    }
    return { ...node, children: groups };
  };
  const items = children.filter(child => !child.floating);
  if (!node.documentFlow || node.scroll || node.gridAutoFlow || !items.length ||
      !items.some(isContent))
    return node;

  const [top, right, bottom, left] = node.padding;
  const width = node.box.w - left - right;
  const first = items[0].box;
  const last = items[items.length - 1].box;
  const trailing = node.box.h - (last.y + last.h);
  const gaps = items.slice(1).map(({ box }, i) => box.y - items[i].box.y - items[i].box.h);
  // An icon can occupy the leading padding without overlapping the text.
  // Its measured origin is the effective top inset for the whole stack.
  const leadingIcon = items[0].kind === "svg" && first.y >= 0 && first.y + first.h <= top + 0.75;
  if ((!leadingIcon && first.y < top - 0.75) || gaps.some(gap => gap < -0.1) ||
      items.some(({ box }) => box.x < left - 0.75 || box.x + box.w > left + width + 0.75))
    return groupCompatible();

  const gap = gaps.length ? Math.max(0, Math.min(...gaps)) : 0;
  const spacing = new Map(items.map((child, i) => [child, Math.max(0, (gaps[i - 1] ?? gap) - gap)]));
  const arranged = children.map((child): Layer => {
    if (child.floating) return child;
    const inset = Math.max(0, child.box.x - left);
    const lead = spacing.get(child)!;
    if (lead < 0.05 && inset < 0.05) return child;
    return spacingFrame(child.name + " · Flow spacing",
      { x: left, y: child.box.y - lead, w: width, h: child.box.h + lead },
      [{ ...child, box: { ...child.box, x: inset, y: lead } }],
      [lead, Math.max(0, width - inset - child.box.w), 0, inset]);
  });
  const stack: Layer = {
    ...node,
    flow: "column",
    justify: "start",
    align: "start",
    padding: [Math.max(0, first.y), right, Math.max(0, trailing), left],
    children: arranged,
  };
  return inferStack(stack) ? stack : groupCompatible();
}

// Solve the inverse layout problem on observed border boxes. Keep CSS intent
// as a tie breaker but require every predicted origin to pass the error gate.
export function inferStack(node: Layer): Stack | null {
  let items = node.children.filter((n) => !n.floating);
  const direction = node.flexDirection;
  if (direction && node.flexWrap && node.flexWrap !== "nowrap") {
    return direction.startsWith("row") ? inferWrap(node, items) : null;
  }
  if (direction?.endsWith("reverse")) {
    const key = direction === "row-reverse" ? "x" : "y";
    items = items.sort((a, b) => a.box[key] - b.box[key]);
  }
  if (
    (node.flow === "free" && !direction && !node.gridAutoFlow) ||
    node.scroll ||
    !items.length
  )
    return null;
  const axes =
    direction ? [direction.startsWith("row") ? "row" as const : "column" as const]
      : node.flow === "row" || node.flow === "column" ? [node.flow] : ["column", "row"] as const;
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
          candidates.push({ axis, main, cross, gap: spacing, error, order: direction?.endsWith("reverse") ? items : undefined });
      }
    }
  }
  const penalty = (s: Stack) =>
    Number(s.main !== node.justify) + Number(s.cross !== node.align);
  const best =
    candidates.sort((a, b) =>
      Math.abs(a.error - b.error) < 0.05
        ? penalty(a) - penalty(b)
        : a.error - b.error,
    )[0] ?? null;
  if (!best && node.gridAutoFlow && !node.gridAutoFlow.includes("column")) {
    return inferWrap(node, items);
  }
  return best;
}

function inferWrap(node: Layer, items: Layer[]): Stack | null {
  if (!items.length || node.scroll || node.rowGap === undefined || node.columnGap === undefined)
    return null;
  const [top, right, bottom, left] = node.padding;
  const width = node.box.w - right - left;
  const gap = node.columnGap;
  const wrapGap = node.rowGap;
  const rows: { items: Layer[]; used: number; height: number }[] = [];
  for (const item of items) {
    if (item.box.w > width + 0.75) return null;
    let row = rows[rows.length - 1];
    if (!row || row.used + gap + item.box.w > width + 0.75) {
      row = { items: [], used: 0, height: 0 };
      rows.push(row);
    }
    row.used += (row.items.length ? gap : 0) + item.box.w;
    row.height = Math.max(row.height, item.box.h);
    row.items.push(item);
  }
  for (let index = 0; index < rows.length - 1; index++) {
    if (rows[index].used + gap + rows[index + 1].items[0].box.w <= width + 0.75)
      return null;
  }
  if (node.flexDirection === "row-reverse") for (const row of rows) row.items.reverse();
  const wrapReverse = node.flexWrap === "wrap-reverse";
  // Figma API only supports WRAP (not WRAP_REVERSE).
  // For wrap-reverse, reverse the row order in the `order` array so children
  // appear in the correct visual order in the native Auto Layout. Figma will
  // render rows top-to-bottom, but the order array determines child sequence.
  if (wrapReverse) rows.reverse();
  const flip = (alignment: "start" | "center" | "end" | "between") =>
    alignment === "start" ? "end" : alignment === "end" ? "start" : alignment;
  const main = node.flexDirection === "row-reverse" ? flip(node.justify ?? "start") : node.justify ?? "start";
  // Cross-axis alignment is the same regardless of wrap direction
  const cross = node.align ?? "start";
  const height = rows.reduce((sum, row) => sum + row.height, 0) + (rows.length - 1) * wrapGap;
  // Store children in visual order for Auto Layout reordering
  const order = rows.flatMap(row => row.items);
  const factors = { start: 0, center: 0.5, end: 1 };
  let y = top;
  const contentHeight = node.box.h - top - bottom;
  let error =
    contentHeight > height + 0.75 ? 0 : Math.abs(contentHeight - height);
  for (let index = 0; index < rows.length; index++) {
    const row = rows[index];
    const room = width - row.used;
    const spacing = main === "between" && row.items.length > 1 ? gap + room / (row.items.length - 1) : gap;
    let x = left + (main === "between" ? 0 : room * factors[main]);
    for (const item of row.items) {
      error = Math.max(error, Math.abs(item.box.x - x),
        Math.abs(item.box.y - y - (row.height - item.box.h) * factors[cross]));
      x += item.box.w + spacing;
    }
    y += row.height + wrapGap;
  }
  return error <= 0.75 ? { axis: "row", main, cross, gap, wrapGap, wrapReverse, error, order } : null;
}
