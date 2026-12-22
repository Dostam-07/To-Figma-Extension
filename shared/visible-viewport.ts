import type { CaptureMeta, Layer } from "./schema";

/**
 * Crop one captured layer tree to a viewport rectangle expressed in its
 * parent's coordinate space. Boxes are parent-relative, so every clipped
 * ancestor shifts its children back by the cropped offset to preserve their
 * on-screen position. Unlike clipToRect this also trims the node's own box and
 * translates nested frames, which keeps a visible-area capture from embedding
 * the full document height inside a viewport-sized frame.
 */
function cropLayerToRect(
  node: Layer,
  rect: { x: number; y: number; w: number; h: number },
): Layer | null {
  const right = rect.x + rect.w;
  const bottom = rect.y + rect.h;
  const oldX = node.box.x;
  const oldY = node.box.y;
  const oldRight = oldX + node.box.w;
  const oldBottom = oldY + node.box.h;
  if (
    oldRight <= rect.x + 0.01 ||
    oldBottom <= rect.y + 0.01 ||
    oldX >= right - 0.01 ||
    oldY >= bottom - 0.01
  )
    return null;
  // The viewport clips atomic content in place. Resizing the layer would
  // stretch media or change the wrap of an editable text line.
  if (node.kind !== "frame") return node;
  // A node that only crosses the top or left edge keeps its measured size: it
  // was partially visible before scrolling and the viewport root clips it. A
  // node crossing both edges (including document-height wrappers) is trimmed to
  // the visible window so it cannot embed empty space outside the viewport.
  let left = oldX;
  let top = oldY;
  let croppedRight = oldRight;
  let croppedBottom = oldBottom;
  if (oldX < rect.x) {
    if (oldRight > right) left = rect.x;
  }
  if (oldY < rect.y) {
    if (oldBottom > bottom) top = rect.y;
  }
  if (oldRight > right) croppedRight = right;
  if (oldBottom > bottom) croppedBottom = bottom;
  if (croppedRight - left <= 0.01 || croppedBottom - top <= 0.01) return null;
  const dx = left - oldX;
  const dy = top - oldY;
  const changed =
    dx > 0.01 ||
    dy > 0.01 ||
    Math.abs(croppedRight - left - node.box.w) > 0.01 ||
    Math.abs(croppedBottom - top - node.box.h) > 0.01;
  const box = {
    x: left,
    y: top,
    w: croppedRight - left,
    h: croppedBottom - top,
  };
  let children = node.children;
  if (children.length) {
    const childRect = {
      x: rect.x - oldX,
      y: rect.y - oldY,
      w: rect.w,
      h: rect.h,
    };
    const kept: Layer[] = [];
    for (const child of children) {
      const cropped = cropLayerToRect(child, childRect);
      if (!cropped) continue;
      kept.push(
        dx || dy
          ? {
              ...cropped,
              box: {
                ...cropped.box,
                x: cropped.box.x - dx,
                y: cropped.box.y - dy,
              },
            }
          : cropped,
      );
    }
    children = kept;
  }
  return {
    ...node,
    box,
    children,
    ...(changed
      ? { clip: true, widthPolicy: "fixed", heightPolicy: "fixed" }
      : {}),
  };
}

/** Repair legacy visible bundles with a document-sized child under the viewport. */
export function prepareVisibleViewport(
  root: Layer,
  meta: Pick<CaptureMeta, "scope" | "viewport"> | undefined,
): Layer {
  if (
    meta?.scope !== "visible" ||
    root.name !== "Visible viewport" ||
    root.kind !== "frame"
  )
    return root;
  const w = meta.viewport?.width || root.box.w;
  const h = meta.viewport?.height || root.box.h;
  const bounds = { x: 0, y: 0, w, h };
  const children = root.children.flatMap(
    (child) => cropLayerToRect(child, bounds) ?? [],
  );
  return {
    ...root,
    box: { ...root.box, w, h },
    children,
    clip: true,
    scroll: undefined,
    flow: "free",
    widthPolicy: "fixed",
    heightPolicy: "fixed",
  };
}
