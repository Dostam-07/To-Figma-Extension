import type { Layer } from "./schema";

const anchored = (child: Layer) =>
  child.floating ||
  child.positioning === "absolute" ||
  child.positioning === "fixed";

/** Capture only. A spacer has already lost its own padding when measured.
 * Propagate the resulting flow delta through auto-sized parents exactly once.
 * A nested scrolling viewport absorbs the change in its content, not its box. */
export function normalizePinSpacers(node: Layer, documentRoot = false): number {
  let removed = 0;
  for (const child of node.children) {
    const delta = normalizePinSpacers(child);
    if (anchored(child)) continue;
    child.box.y -= removed;
    removed += delta;
  }
  if (node.scroll) {
    const s = node.scroll;
    s.height = Math.max(1, s.height - removed);
    s.totalHeight = Math.max(
      1,
      (s.totalHeight ?? s.height + removed) - removed,
    );
    if (!documentRoot) return node.pinSpacerRemoved ?? 0;
  }
  const before = node.box.h;
  node.box.h = Math.max(0.01, before - removed);
  return (node.pinSpacerRemoved ?? 0) + before - node.box.h;
}

/** Idempotent. Only flow children expand document bounds. Measured overflow
 * belongs to its nearest scroll container, never to all ancestor frames. */
export function reconcileScrollTree(node: Layer, documentRoot = false) {
  let right = 0,
    bottom = 0;
  for (const c of node.children) {
    reconcileScrollTree(c);
    if (
      c.positioning === "fixed" ||
      (anchored(c) && (!node.scroll || documentRoot))
    )
      continue;
    right = Math.max(right, c.box.x + c.box.w);
    bottom = Math.max(bottom, c.box.y + c.box.h);
  }
  const s = node.scroll;
  if (documentRoot) {
    // The measured document box is authoritative over legacy pre-pin metadata.
    node.box.h = Math.max(node.box.h, bottom);
    if (s?.horizontal) node.box.w = Math.max(node.box.w, right);
  }
  if (!s) return;
  s.width = documentRoot
    ? node.box.w
    : Math.max(node.box.w, s.width, s.horizontal ? right : 0);
  s.height = documentRoot
    ? node.box.h
    : Math.max(node.box.h, s.height, s.vertical ? bottom : 0);
  s.totalHeight =
    documentRoot && !s.traversal?.truncated
      ? s.height
      : Math.max(s.height, s.totalHeight ?? 0);
  s.totalWidth =
    documentRoot && !s.traversal?.truncated
      ? s.width
      : Math.max(s.width, s.totalWidth ?? 0);
  s.x = Math.max(0, Math.min(s.x, s.width - (documentRoot ? 0 : node.box.w)));
  s.y = Math.max(0, Math.min(s.y, s.height - (documentRoot ? 0 : node.box.h)));
}
