import { sizing } from "../shared/sizing";
import type { Layer } from "../shared/schema";
import type { Grid, Stack } from "../shared/layout";

type Native = FrameNode | TextNode | RectangleNode | ComponentNode | InstanceNode;
export type Mapping = {
  node: Native;
  source: Layer;
  stack: Stack | null;
  grid?: Grid;
  inner?: { node: FrameNode; source: Layer; stack: Stack };
};
type Context = Parameters<typeof sizing>[2];

export function measureTypography(mappings: Map<Layer, Mapping>, root: Layer, smart: boolean) {
  function measure(source: Layer, context?: Context) {
    const { node, stack, inner } = mappings.get(source)!;
    const size = sizing(source, stack, context);
    if (node.type === "TEXT" && source.kind === "text" && (smart || source.text.metrics)) {
      node.textAutoResize =
        (context || source.text.metrics?.sizing === "intrinsic") &&
        size.x === "HUG" && size.y === "HUG" ? "WIDTH_AND_HEIGHT"
          : size.y === "HUG" ? "HEIGHT" : "NONE";
    }
    const childContext = inner ? { node: inner.source, stack: inner.stack, size } :
      stack ? { node: source, stack, size } : undefined;
    for (const child of source.children) measure(child, child.floating ? undefined : childContext);
  }
  measure(root);
}

export function applySizing(mappings: Map<Layer, Mapping>, root: Layer, smart = true) {
  measureTypography(mappings, root, smart);
  if (smart) applyResponsiveSizing(mappings, root);
}

export function applyResponsiveSizing(mappings: Map<Layer, Mapping>, root: Layer) {
  function apply(d: Layer, context?: Context) {
    const { node, stack, inner } = mappings.get(d)!;
    const size = sizing(d, stack, context);
    // Measured and detached text uses textAutoResize. Figma rejects
    // layoutSizing setters outside a native Auto Layout context.
    const parentNode = node.parent;
    const parentHasLayout =
      !!context &&
      (!parentNode ||
        !("layoutMode" in parentNode) ||
        parentNode.layoutMode !== "NONE");
    if (parentHasLayout) {
      if (size.x === "FILL" || (size.x === "HUG" && node.type === "TEXT"))
        node.layoutSizingHorizontal = size.x;
      if (size.y === "FILL" && node.type !== "TEXT")
        node.layoutSizingVertical = size.y;
    }
    if (
      node.type === "RECTANGLE" &&
      size.x === "FILL" &&
      d.heightPolicy === "auto"
    )
      node.lockAspectRatio();
    const childContext = inner ? { node: inner.source, stack: inner.stack, size } :
      stack ? { node: d, stack, size } : undefined;
    for (const child of d.children)
      apply(child, child.floating ? undefined : childContext);
    if (stack) {
      if (size.x === "HUG") node.layoutSizingHorizontal = "HUG";
      if (size.y === "HUG") node.layoutSizingVertical = "HUG";
    }
  }
  apply(root);
}
