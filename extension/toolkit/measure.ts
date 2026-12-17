export interface MeasureSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  label: string;
  axis: "x" | "y";
}

export interface AlignmentGuide {
  axis: "x" | "y";
  pos: number;
  start: number;
  end: number;
}

export interface BoxRegionOverlay {
  rect: { left: number; top: number; width: number; height: number };
  padding: [number, number, number, number];
  margin: [number, number, number, number];
}

function px(v: string): number {
  const n = parseFloat(v);
  return Number.isFinite(n) ? Math.max(0, Math.round(n * 10) / 10) : 0;
}

export function getBoxRegion(el: Element): BoxRegionOverlay {
  const r = el.getBoundingClientRect();
  const cs = getComputedStyle(el);
  return {
    rect: { left: r.left, top: r.top, width: r.width, height: r.height },
    padding: [px(cs.paddingTop), px(cs.paddingRight), px(cs.paddingBottom), px(cs.paddingLeft)],
    margin: [px(cs.marginTop), px(cs.marginRight), px(cs.marginBottom), px(cs.marginLeft)],
  };
}

/**
 * Compute horizontal and vertical distances + alignment guides between a
 * selected source rect `a` and hovered target rect `b` in viewport coordinates.
 */
export function computeDistanceGuides(
  a: DOMRect | { left: number; top: number; right: number; bottom: number; width: number; height: number },
  b: DOMRect | { left: number; top: number; right: number; bottom: number; width: number; height: number },
): { segments: MeasureSegment[]; guides: AlignmentGuide[] } {
  const segments: MeasureSegment[] = [];
  const guides: AlignmentGuide[] = [];

  const aCx = a.left + a.width / 2;
  const aCy = a.top + a.height / 2;

  // Horizontal distance: disjoint left/right or containment delta
  if (a.right <= b.left) {
    const d = Math.round(b.left - a.right);
    if (d > 0) segments.push({ x1: a.right, y1: aCy, x2: b.left, y2: aCy, label: `${d}px`, axis: "x" });
  } else if (b.right <= a.left) {
    const d = Math.round(a.left - b.right);
    if (d > 0) segments.push({ x1: b.right, y1: aCy, x2: a.left, y2: aCy, label: `${d}px`, axis: "x" });
  } else {
    // Nested / horizontally overlapping -> measure left edge inset if meaningful
    const leftDelta = Math.round(Math.abs(a.left - b.left));
    if (leftDelta > 0) {
      segments.push({
        x1: Math.min(a.left, b.left),
        y1: aCy,
        x2: Math.max(a.left, b.left),
        y2: aCy,
        label: `${leftDelta}px`,
        axis: "x",
      });
    }
    const rightDelta = Math.round(Math.abs(a.right - b.right));
    if (rightDelta > 0 && rightDelta !== leftDelta) {
      segments.push({
        x1: Math.min(a.right, b.right),
        y1: aCy + 16,
        x2: Math.max(a.right, b.right),
        y2: aCy + 16,
        label: `${rightDelta}px`,
        axis: "x",
      });
    }
  }

  // Vertical distance: disjoint top/bottom or containment delta
  if (a.bottom <= b.top) {
    const d = Math.round(b.top - a.bottom);
    if (d > 0) segments.push({ x1: aCx, y1: a.bottom, x2: aCx, y2: b.top, label: `${d}px`, axis: "y" });
  } else if (b.bottom <= a.top) {
    const d = Math.round(a.top - b.bottom);
    if (d > 0) segments.push({ x1: aCx, y1: b.bottom, x2: aCx, y2: a.top, label: `${d}px`, axis: "y" });
  } else {
    const topDelta = Math.round(Math.abs(a.top - b.top));
    if (topDelta > 0) {
      segments.push({
        x1: aCx,
        y1: Math.min(a.top, b.top),
        x2: aCx,
        y2: Math.max(a.top, b.top),
        label: `${topDelta}px`,
        axis: "y",
      });
    }
  }

  // Alignment snap guides (within 1.5px)
  const bCx = b.left + b.width / 2;
  const bCy = b.top + b.height / 2;
  for (const [ax, bx] of [
    [a.left, b.left],
    [a.right, b.right],
    [aCx, bCx],
  ]) {
    if (Math.abs(ax - bx) <= 1.5) {
      guides.push({
        axis: "x",
        pos: ax,
        start: Math.min(a.top, b.top),
        end: Math.max(a.bottom, b.bottom),
      });
    }
  }
  for (const [ay, by] of [
    [a.top, b.top],
    [a.bottom, b.bottom],
    [aCy, bCy],
  ]) {
    if (Math.abs(ay - by) <= 1.5) {
      guides.push({
        axis: "y",
        pos: ay,
        start: Math.min(a.left, b.left),
        end: Math.max(a.right, b.right),
      });
    }
  }

  return { segments, guides };
}
