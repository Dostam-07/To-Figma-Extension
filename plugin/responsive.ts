import { sizing } from "../shared/sizing";
import type { Layer } from "../shared/schema";
import type { Stack } from "../shared/layout";

type Native = FrameNode | TextNode | RectangleNode;
export type Mapping = { node: Native; source: Layer; stack: Stack | null };
export function applySizing(mappings: Map<Layer, Mapping>, root: Layer, smart = true) {
  function apply(d: Layer, context?: Parameters<typeof sizing>[2]) {
    const { node, stack } = mappings.get(d)!;
    const size = sizing(d, stack, context);
    if (node.type === "TEXT" && (smart || d.kind === "text" && d.text.metrics)) {
      // Set the actual text reflow mode before Fill, since changing the mode
      // can also change the width policy in Figma.
      node.textAutoResize =
        (context || (d.kind === "text" && d.text.metrics?.sizing === "intrinsic")) &&
        size.x === "HUG" && size.y === "HUG"
          ? "WIDTH_AND_HEIGHT"
          : size.y === "HUG"
            ? "HEIGHT"
            : "NONE";
    }
    // Measured and detached text uses textAutoResize. Figma rejects
    // layoutSizing setters outside a native Auto Layout context.
    if (stack || context) {
      if (size.x !== "FIXED") node.layoutSizingHorizontal = size.x;
      if (size.y !== "FIXED" && node.type !== "TEXT") node.layoutSizingVertical = size.y;
    }
    if (
      node.type === "RECTANGLE" &&
      size.x === "FILL" &&
      d.heightPolicy === "auto"
    )
      node.lockAspectRatio();
    const childContext = stack ? { node: d, stack, size } : undefined;
    for (const child of d.children)
      apply(child, child.floating ? undefined : childContext);
  }
  apply(root);
}
