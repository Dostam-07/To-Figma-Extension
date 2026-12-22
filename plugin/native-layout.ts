import type { Layer } from "../shared/schema";
import type { Mapping } from "./responsive";

const alignment = { start: "MIN", center: "CENTER", end: "MAX", between: "SPACE_BETWEEN" } as const;
type Mappings = Map<Layer, Mapping>;

export function constructLayouts(mappings: Mappings, warnings: Set<string>) {
  for (const mapping of [...mappings.values()].reverse()) {
    const { node, source, stack } = mapping.inner ?? mapping;
    const { grid } = mapping;
    if (source.kind !== "frame" || (node.type !== "FRAME" && node.type !== "COMPONENT")) continue;
    if (grid) {
      try {
        node.layoutMode = "GRID";
        node.gridItemsPositioning = "MANUAL";
        node.gridAutoTracks = "NONE";
        node.gridRowCount = grid.rows.length;
        node.gridColumnCount = grid.columns.length;
        node.gridRowGap = grid.rowGap;
        node.gridColumnGap = grid.columnGap;
        for (const [tracks, lengths] of [[node.gridRowSizes, grid.rows], [node.gridColumnSizes, grid.columns]] as const)
          lengths.forEach((length, index) => {
            tracks[index].type = "FIXED";
            tracks[index].value = length;
          });
        for (const cell of grid.cells) {
          const child = mappings.get(cell.child)!.node;
          node.appendChildAt(child, cell.row, cell.column);
          child.gridColumnSpan = cell.columns;
          child.gridRowSpan = cell.rows;
          child.gridChildHorizontalAlign = "MIN";
          child.gridChildVerticalAlign = "MIN";
        }
        continue;
      } catch (error) {
        warnings.add(source.name + " · Native grid was rejected by Figma: " +
          (error instanceof Error ? error.message : String(error)));
        node.layoutMode = "NONE";
        node.resize(source.box.w, source.box.h);
        for (const child of source.children) {
          const native = mappings.get(child)!.node;
          node.appendChild(native);
          native.x = child.box.x;
          native.y = child.box.y;
        }
        mappings.get(source)!.grid = undefined;
        continue;
      }
    }
    if (!stack) {
      if (source.gridAutoFlow)
        warnings.add(source.name + " · Grid kept measured: cell edges, padding, or track sizes do not map to a native grid");
      else if (source.flexWrap && source.flexWrap !== "nowrap" && source.children.length)
        warnings.add(source.name + " · Flex wrap kept measured: captured tracks do not match native horizontal wrapping");
      continue;
    }

    const order = stack.order;
    if (order) order.forEach((child, index) => {
      const native = mappings.get(child)!.node;
      if (node.children[index] !== native) node.insertChild(index, native);
    });
    node.layoutMode = stack.axis === "row" ? "HORIZONTAL" : "VERTICAL";
    node.primaryAxisSizingMode = "FIXED";
    node.counterAxisSizingMode = "FIXED";
    node.resize(source.box.w, source.box.h);
    node.strokesIncludedInLayout = false;
    [node.paddingTop, node.paddingRight, node.paddingBottom, node.paddingLeft] = source.padding;
    node.itemSpacing = stack.gap;
    node.primaryAxisAlignItems = alignment[stack.main];
    node.counterAxisAlignItems = alignment[stack.cross];
    if (stack.wrapGap !== undefined) {
      node.layoutWrap = "WRAP";
      node.counterAxisSpacing = stack.wrapGap;
      if (stack.wrapReverse) warnings.add(source.name + " · Wrap-reverse uses captured visual order; Figma wraps new rows downward");
    }
    for (const child of source.children) {
      if (!child.floating) continue;
      const native = mappings.get(child)!.node;
      native.layoutPositioning = "ABSOLUTE";
      native.x = child.box.x;
      native.y = child.box.y;
    }
  }
}

/**
 * Figma rounds a fractional line box up to whole pixels. With browser zoom,
 * even one short row per table cell can accumulate a multi-pixel shift.
 * Preserve the native text and Hug sizing. Use existing vertical whitespace
 * only for measured rounding, never for new lines, clipping or arbitrary drift.
 */
export function balanceLineRounding(mappings: Mappings) {
  const rounding = new Map<Layer, number>();
  for (const { source, node, stack } of [...mappings.values()].reverse()) {
    if (node.removed || source.floating || source.scroll) continue;
    // Intrinsic labels also round out to whole pixels. A row of individually
    // padded labels otherwise pushes the last link beyond its measured edge.
    if (stack && (node.type === "FRAME" || node.type === "COMPONENT") && node.layoutSizingHorizontal === "HUG" &&
        source.children.length === 1 && !source.clip && node.paddingRight > 0) {
      const label = source.children[0];
      const text = mappings.get(label)?.node;
      const dx = node.width - source.box.w;
      if (label.kind === "text" && !label.floating && text?.type === "TEXT" &&
          text.textAutoResize === "WIDTH_AND_HEIGHT" && text.characters === label.text.value &&
          dx > 0.01 && dx < 1 && node.paddingRight >= dx &&
          Math.abs(text.width - Math.ceil(label.box.w)) < 0.01 &&
          Math.abs(text.width - label.box.w - dx) < 0.05)
        node.paddingRight -= dx;
    }
    const extra = node.height - source.box.h;
    if (extra <= 0.01) continue;
    if (source.kind === "text" && node.type === "TEXT") {
      if (node.characters !== source.text.value || node.textAutoResize === "NONE") continue;
      const line = source.text.line;
      const lines = Math.round(source.box.h / line);
      if (lines > 0 && Math.abs(lines * line - source.box.h) < 0.1 &&
          (Math.abs(node.height - Math.ceil(lines * line)) < 0.1 ||
           Math.abs(node.height - lines * Math.ceil(line)) < 0.1) && extra <= lines)
        rounding.set(source, extra);
      continue;
    }
    if (!stack || stack.wrapGap !== undefined || (node.type !== "FRAME" && node.type !== "COMPONENT") ||
        node.layoutSizingVertical !== "HUG" || source.clip) continue;
    const children = source.children.filter(c => !c.floating);
    const budget = children.reduce((sum, c) => sum + (rounding.get(c) ?? 0), 0);
    if (!budget || extra > budget + 0.05) continue;
    // Pay back rounding locally before it can move subsequent rows.
    let remaining = extra;
    const bottom = Math.min(remaining, node.paddingBottom);
    if (bottom > 0) node.paddingBottom -= bottom;
    remaining -= bottom;
    if (remaining > 0.01 && stack.axis === "column" && children.length > 1 &&
        stack.main === "start" && node.itemSpacing > 0) {
      const perGap = Math.min(node.itemSpacing, remaining / (children.length - 1));
      node.itemSpacing -= perGap;
      remaining -= perGap * (children.length - 1);
    }
    if (remaining > 0.01 && remaining < 1 && node.paddingTop >= remaining) {
      node.paddingTop -= remaining;
      remaining = 0;
    }
    if (remaining > 0.01) rounding.set(source, remaining);
  }
}

/** Two bottom-up passes cover reflow from measured children into native ancestors. */
export function repairReflow(mappings: Mappings) {
  const repaired = new Set<Layer>();
  const frames = [...mappings.values()].reverse();
  for (let pass = 0; pass < 2; pass++) {
    let changed = false;
    for (const { node, source, stack } of frames) {
      if (source.kind !== "frame" || (node.type !== "FRAME" && node.type !== "COMPONENT") || node.removed || source.scroll) continue;
      if (stack?.axis === "row" && stack.wrapGap === undefined) {
        const items = (stack.order ?? source.children).filter(child => !child.floating);
        // An intrinsic label can exceed the usable row after font substitution.
        // Keep that text editable and constrain only the offending label.
        const measured = items.filter(child => mappings.get(child)?.node);
        if (measured.length < 2 || measured.reduce((w, child) => w + mappings.get(child)!.node.width, 0) +
          stack.gap * (measured.length - 1) <= node.width - node.paddingLeft - node.paddingRight + 1)
          continue;
        for (const child of items) {
          const native = mappings.get(child)!.node;
          if (native.type !== "TEXT" || native.textAutoResize !== "WIDTH_AND_HEIGHT" ||
              native.width <= child.box.w + 1) continue;
          native.textAutoResize = "HEIGHT";
          native.layoutSizingHorizontal = "FIXED";
          native.resize(child.box.w, native.height);
          repaired.add(child);
          changed = true;
        }
      }
      const items = source.children.filter(child => !child.floating);
      // Inline text fragments share a visual line, so same-line siblings start at
      // the same y and the column reflow below would skip the frame entirely. Group
      // the fragments into lines and push later lines down when a substituted font
      // wraps an earlier fragment taller than its captured line box.
      const inlineFragments = node.layoutMode === "NONE" && items.length > 1 &&
        items.every(child => child.kind === "text") &&
        items.some((child, i) => i > 0 &&
          child.box.y < items[i - 1].box.y + items[i - 1].box.h - 0.5 &&
          child.box.y + child.box.h > items[i - 1].box.y + 0.5);
      if (inlineFragments) {
        const lines: Layer[][] = [];
        for (const child of items) {
          const line = lines[lines.length - 1];
          const first = line?.[0];
          const sameLine = first !== undefined && child.box.x > first.box.x &&
            child.box.y < first.box.y + first.box.h - 0.5 &&
            child.box.y + child.box.h > first.box.y + 0.5;
          if (sameLine) line.push(child);
          else lines.push([child]);
        }
        let shift = 0;
        for (const line of lines) {
          let lineGrowth = 0;
          for (const child of line) {
            const native = mappings.get(child)?.node;
            if (!native) continue;
            const y = child.box.y + shift;
            if (Math.abs(native.y - y) > 0.01) {
              native.y = y;
              repaired.add(source);
              changed = true;
            }
            lineGrowth = Math.max(lineGrowth, Math.max(0, native.height - child.box.h));
          }
          shift += lineGrowth;
        }
        const height = source.box.h + shift;
        if (shift > 0.01 && !source.clip && source.heightPolicy !== "fixed" &&
            source.heightPolicy !== "relative" && Math.abs(node.height - height) > 0.01) {
          node.resize(node.width, height);
          repaired.add(source);
          changed = true;
        }
        continue;
      }
      // Figma already reflows Hug stacks. Even a tiny manual resize (for
      // example a fractional table-cell inset) switches Hug back to Fixed.
      if (stack && node.layoutSizingVertical === "HUG") continue;
      // Repair measured or otherwise non-hugging parents.
      if (items.some((child, i) => i > 0 && child.box.y < items[i - 1].box.y + items[i - 1].box.h - 0.1))
        continue;
      let growth = 0;
      for (const child of items) {
        const mapping = mappings.get(child);
        if (!mapping?.node) continue;
        const native = mapping.node;
        const y = child.box.y + growth;
        if (Math.abs(native.y - y) > 0.01) {
          native.y = y;
          repaired.add(source);
          changed = true;
        }
        growth += Math.max(0, native.height - child.box.h);
      }
      const height = source.box.h + growth;
      if (growth > 0.01 && !source.clip && source.heightPolicy !== "fixed" &&
          source.heightPolicy !== "relative" && Math.abs(node.height - height) > 0.01) {
        node.resize(node.width, height);
        repaired.add(source);
        changed = true;
      }
      // Also handle Auto Layout parents that need to grow due to text content
      if (node.layoutMode !== "NONE" && !source.documentFlow && !source.gridAutoFlow) {
        // Check if any text child has grown beyond its allocated space
        let maxChildBottom = 0;
        for (const child of items) {
          const mapping = mappings.get(child);
          if (!mapping?.node) continue;
          const native = mapping.node;
          if (native.type === "TEXT" && native.height > child.box.h + 0.5) {
            maxChildBottom = Math.max(maxChildBottom, native.y + native.height);
          } else {
            maxChildBottom = Math.max(maxChildBottom, child.box.y + child.box.h);
          }
        }
        const requiredHeight = maxChildBottom + source.padding[2]; // bottom padding
        if (requiredHeight > node.height + 0.5 && !source.clip &&
            source.heightPolicy !== "fixed" && source.heightPolicy !== "relative") {
          node.resize(node.width, requiredHeight);
          repaired.add(source);
          changed = true;
        }
      }
    }
    if (!changed) break;
  }
  return repaired;
}
