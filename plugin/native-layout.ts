import type { Layer } from "../shared/schema";
import type { Mapping } from "./responsive";

const alignment = { start: "MIN", center: "CENTER", end: "MAX", between: "SPACE_BETWEEN" } as const;
type Mappings = Map<Layer, Mapping>;

export function constructLayouts(mappings: Mappings, warnings: Set<string>) {
  for (const mapping of [...mappings.values()].reverse()) {
    const { node, source, stack } = mapping.inner ?? mapping;
    const { grid } = mapping;
    if (source.kind !== "frame" || node.type !== "FRAME") continue;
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

/** Two bottom-up passes cover reflow from measured children into native ancestors. */
export function repairReflow(mappings: Mappings) {
  const repaired = new Set<Layer>();
  const frames = [...mappings.values()].reverse();
  for (let pass = 0; pass < 2; pass++) {
    let changed = false;
    for (const { node, source, stack } of frames) {
      if (source.kind !== "frame" || node.type !== "FRAME" || node.removed || source.scroll) continue;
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
      // Handle document flow vertical reflow AND Auto Layout parent resizing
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
