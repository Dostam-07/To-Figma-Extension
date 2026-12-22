import type { Layer } from "../shared/schema";
import type { Mapping } from "./responsive";

const tolerance = 2;
type Axis = "w" | "h";
type Size = Record<Axis, number>;
type Offset = { x: number; y: number };

/** Explain only changes attributable to native text sizing in this viewport. */
export function visibleTextReflow(
  root: Layer,
  mappings: ReadonlyMap<Layer, Mapping>,
  repaired: ReadonlySet<Layer>,
): Map<Layer, Size & Offset> {
  const explained = new Map<Layer, Size & Offset>();

  function visit(source: Layer) {
    for (const child of source.children) visit(child);
    const node = mappings.get(source)?.node;
    if (!node || node.removed) return;

    const own = { x: 0, y: 0, w: 0, h: 0 };
    explained.set(source, own);
    if (source.kind === "text" && node.type === "TEXT") {
      if (node.characters !== source.text.value || source.text.metrics?.sizing === "clipped") return;
      const dh = node.height - source.box.h;
      const dw = node.width - source.box.w;
      const line = Math.max(source.text.line, ...(source.text.runs ?? []).map((run) => run.line ?? 0));
      const autosize = node.textAutoResize;
      // A native line wrap or the terminal empty line of preformatted text can
      // change the box by one line. The structural audit still tests the result.
      if ((autosize === "HEIGHT" || autosize === "WIDTH_AND_HEIGHT") && Math.abs(dh) <= line + tolerance)
        own.h = dh;
      if (autosize === "WIDTH_AND_HEIGHT" && Math.abs(dw) <= source.text.size + tolerance)
        own.w = dw;
      return;
    }

    if (source.kind !== "frame" || node.type !== "FRAME" || source.scroll) return;
    const stack = mappings.get(source)?.stack;
    const axis = stack?.axis === "row" ? "w" : "h";
    const cross = axis === "w" ? "h" : "w";
    const items = (stack?.order ?? source.children).filter((child) => !child.floating);
    if (!items.length || items.some((child) => {
      const native = mappings.get(child)?.node;
      return !native || native.removed || native.parent !== node || native.layoutPositioning === "ABSOLUTE";
    })) return;
    const nativeStack = stack && stack.wrapGap === undefined && node.layoutMode === (axis === "w" ? "HORIZONTAL" : "VERTICAL");
    const repairedColumn = axis === "h" && repaired.has(source) &&
      (node.layoutMode === "NONE" || node.layoutMode === "VERTICAL") &&
      items.every((child, index) => index === 0 || child.box.y >= items[index - 1].box.y + items[index - 1].box.h - 0.1);
    if (!nativeStack && !repairedColumn) return;

    let advance = 0;
    let growth = 0;
    let beforeCross = 0;
    let afterCross = 0;
    for (const child of items) {
      const change = explained.get(child);
      if (!change) continue;
      if (nativeStack && stack.main === "start") change[axis === "w" ? "x" : "y"] = advance;
      if (repairedColumn && !nativeStack) change.y = growth;
      advance += change[axis];
      growth += Math.max(0, change[axis]);
      beforeCross = Math.max(beforeCross, child.box[cross]);
      afterCross = Math.max(afterCross, child.box[cross] + change[cross]);
    }
    // This includes invisible spacing wrappers that grow with their text.
    const hugs = (dimension: Axis) => dimension === "w"
      ? node.layoutSizingHorizontal === "HUG"
      : node.layoutSizingVertical === "HUG";
    if (nativeStack && hugs(axis))
      own[axis] = advance;
    if (repairedColumn && !source.clip && source.heightPolicy !== "fixed" && source.heightPolicy !== "relative") {
      own.h = growth;
      const [label] = items;
      if (nativeStack && items.length === 1 && label.kind === "text" && !source.documentFlow) {
        // A measured inline element can be shorter than its editable text box
        // even before Figma shapes a glyph. The repair grows that frame to fit.
        const overhang = label.box.y + label.box.h + source.padding[2] - source.box.h;
        if (overhang > 0 && overhang <= label.text.line + tolerance)
          own.h = Math.max(growth, overhang + (explained.get(label)?.h ?? 0));
      }
    }
    if (nativeStack && hugs(cross)) own[cross] = afterCross - beforeCross;

    if (nativeStack && (stack.cross === "center" || stack.cross === "end")) {
      const factor = stack.cross === "center" ? 0.5 : 1;
      for (const child of items) {
        const change = explained.get(child);
        if (change) change[cross === "w" ? "x" : "y"] = (own[cross] - change[cross]) * factor;
      }
    }
  }

  visit(root);
  return explained;
}
