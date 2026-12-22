import type { Layer } from "./schema";
import type { Stack } from "./layout";

type Policy = "HUG" | "FILL" | "FIXED";
export type Sizing = { x: Policy; y: Policy };

// Solve each axis independently. A child must never fill an axis whose
// size the parent is trying to derive from that same child.
export function sizing(
  node: Layer,
  stack: Stack | null,
  parent?: { node: Layer; stack: Stack; size: Sizing },
): Sizing {
  const children = node.children.filter((c) => !c.floating);
  function axis(horizontal: boolean): Policy {
    const length = horizontal ? "w" : "h",
      origin = horizontal ? "x" : "y";
    const policy = horizontal ? node.widthPolicy : node.heightPolicy;
    const start = horizontal ? 3 : 0,
      end = horizontal ? 1 : 2;
    const dimension = horizontal ? "x" : "y";
    if (node.scroll) return "FIXED";
    if (node.floating && node.kind !== "frame") return "FIXED";
    if (horizontal && node.kind === "text" && node.text.metrics?.sizing === "intrinsic")
      return "HUG";
    if (!horizontal && node.kind === "text" && node.text.metrics)
      return node.text.metrics.sizing === "clipped" ? "FIXED" : "HUG";
    if (parent && !node.floating && parent.size[dimension] !== "HUG") {
      const p = parent.node;
      const main = (parent.stack.axis === "row") === horizontal;
      const fills =
        Math.abs(node.box[origin] - p.padding[start]) < 0.8 &&
        Math.abs(
          node.box[length] + p.padding[start] + p.padding[end] - p.box[length],
        ) < 0.8;
      if (
        main &&
        node.grow &&
        p.children.filter((c) => c.grow && !c.floating).length === 1
      )
        return "FILL";
      if (
        fills &&
        policy !== "fixed" &&
        (!main || policy === "relative" || node.kind === "image")
      )
        return "FILL";
    }
    if (node.kind === "text") {
      // A short single-word label (for example a carousel numeral) must not
      // break between characters when the default font is wider than the page
      // font; let the text hug its rendered width instead.
      if (
        horizontal &&
        node.text.metrics?.sizing === "wrap" &&
        node.box.h <= node.text.line + 1 &&
        node.text.value.trim().length > 0 &&
        !/\s/.test(node.text.value.trim())
      )
        return "HUG";
      if (horizontal && node.text.metrics?.sizing === "wrap") return "FIXED";
      // Outside Auto Layout, the measured width carries CSS block and grid alignment.
      if (horizontal && !parent) return "FIXED";
      // A percentage column reserves its share even if the text is short.
      // Figma has no proportional Fill for arbitrary percentages.
      if (policy === "fixed" || policy === "relative") return "FIXED";
      if (
        horizontal &&
        node.box.h <= node.text.line + 1 &&
        (parent?.size.x === "HUG" ||
          (parent?.stack.axis === "row" && node.role === "heading"))
      )
        return "HUG";
      if (
        horizontal &&
        (node.role === "paragraph" ||
          node.role === "heading" ||
          node.box.h > node.text.line + 1)
      )
        return "FIXED";
      return "HUG";
    }
    if (
      !stack ||
      !children.length ||
      policy === "fixed" ||
      policy === "relative"
    )
      return "FIXED";
    if (horizontal && !parent && node.role !== "action") return "FIXED";
    if (stack.wrapGap !== undefined) {
      if (horizontal) {
        if (
          parent &&
          !node.floating &&
          parent.size.x !== "HUG" &&
          parent.stack.axis === "row" &&
          parent.stack.wrapGap === undefined
        ) {
          const siblings = (parent.stack.order ?? parent.node.children).filter(
            (c) => !c.floating,
          );
          const siblingsWidth = siblings.reduce((sum, c) => sum + c.box.w, 0);
          const innerWidth =
            parent.node.box.w - parent.node.padding[1] - parent.node.padding[3];
          const minGaps = Math.max(0, siblings.length - 1) * parent.stack.gap;
          const tightFit = Math.abs(innerWidth - siblingsWidth - minGaps) < 0.8;
          const isLast = siblings[siblings.length - 1] === node;
          const isFirst = siblings[0] === node;
          const otherWrap = siblings.some(
            (c) => c !== node && c.flexWrap && c.flexWrap !== "nowrap",
          );
          if (
            !otherWrap &&
            (tightFit ||
              (parent.stack.main === "start" && isLast) ||
              (parent.stack.main === "end" && isFirst && stack.main === "end") ||
              (parent.stack.main === "between" && isLast && stack.main === "end"))
          ) {
            return "FILL";
          }
        }
        return "FIXED";
      }
      const wrapHeight = Math.abs(
        node.box.h - node.padding[0] - node.padding[2] -
        (children.reduce((max, c) => Math.max(max, c.box.y + c.box.h), 0) -
          Math.min(...children.map((c) => c.box.y))),
      );
      return wrapHeight < 0.8 ? "HUG" : "FIXED";
    }
    const main = (stack.axis === "row") === horizontal;
    if (main && stack.main === "between") return "FIXED";
    const used = main
      ? children.reduce((sum, c) => sum + c.box[length], 0) +
        (children.length - 1) * stack.gap
      : children.reduce((max, c) => Math.max(max, c.box[length]), 0);
    if (node.floating && policy === "auto") return "HUG";
    return Math.abs(
      node.box[length] - node.padding[start] - node.padding[end] - used,
    ) < 0.8
      ? "HUG"
      : "FIXED";
  }
  return { x: axis(true), y: axis(false) };
}
