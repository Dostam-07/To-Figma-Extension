import { bounded } from "./wait";

export type Bounds = {
  left: number;
  top: number;
  right: number;
  bottom: number;
};
type Radius = { x: number; y: number };
export type RoundedBounds = {
  box: Bounds;
  radii: [Radius, Radius, Radius, Radius];
};
export type SurfaceCrop = {
  viewport: Bounds;
  region: Bounds;
  masks: Bounds[];
  rounded: RoundedBounds[];
  maxDimension: number;
  /** Image/video surfaces may legitimately contain one flat tinted colour. */
  allowFlat?: boolean;
};
export type SurfaceImage = {
  data: string;
  box: { x: number; y: number; w: number; h: number };
  partial: boolean;
};
export type ReadSurface = (crop: SurfaceCrop) => Promise<string | undefined>;
export type SurfaceGeometry = {
  bounds: () => Bounds;
  reveal: Element;
  settleMs?: number;
};

export const privateSurfaceContent =
  "input,textarea,select,option,[contenteditable]:not([contenteditable=false]),[role=textbox],[data-private]";

export function isMapFrame(frame: HTMLIFrameElement) {
  const labels = ["title", "aria-label", "name", "id", "class", "src"]
    .map((attribute) => frame.getAttribute(attribute) ?? "")
    .join(" ");
  return /(?:^|[^a-z])(?:maps?|mapbox|maplibre|leaflet|openstreetmap|arcgis|gismaps|herewego|waze)(?:[^a-z]|$)/i.test(
    labels,
  );
}

/** Identify a translated square image grid within a clipped viewport. */
export function tilePlane(node: Element, win: Window) {
  const images = Array.from(node.children) as HTMLImageElement[];
  const first = images[0];
  if (
    !first ||
    images.length < 2 ||
    images.length > 128 ||
    !images.every(
      (img) => img.localName === "img" && img.complete && img.naturalWidth > 0,
    )
  )
    return;
  const style = win.getComputedStyle(first);
  const size = first.offsetWidth;
  if (
    size < 128 ||
    size > 1024 ||
    first.offsetHeight !== size ||
    style.position !== "absolute" ||
    !images.every(
      (img) =>
        img.offsetWidth === size &&
        img.offsetHeight === size &&
        win.getComputedStyle(img).position === "absolute",
    )
  )
    return;
  const firstRect = first.getBoundingClientRect();
  // A stacked collection of illustrations is not a tile plane.
  if (
    !images.some((img) => {
      const b = img.getBoundingClientRect();
      return (
        Math.abs(b.left - firstRect.left) >= firstRect.width - 2 ||
        Math.abs(b.top - firstRect.top) >= firstRect.height - 2
      );
    })
  )
    return;
  const viewport = ancestors(node)
    .slice(1)
    .find((ancestor) => {
      if (
        ancestor === node.ownerDocument.scrollingElement ||
        !ancestor.clientWidth ||
        !ancestor.clientHeight
      )
        return false;
      const s = win.getComputedStyle(ancestor);
      return s.overflowX !== "visible" && s.overflowY !== "visible";
    });
  if (!viewport) return;
  return {
    images,
    geometry: {
      bounds: () => {
        const boxes = images.map((img) => img.getBoundingClientRect());
        return {
          left: Math.min(...boxes.map((b) => b.left)),
          top: Math.min(...boxes.map((b) => b.top)),
          right: Math.max(...boxes.map((b) => b.right)),
          bottom: Math.max(...boxes.map((b) => b.bottom)),
        };
      },
      reveal: viewport,
    },
  };
}

/** An allocated backing store can encode successfully even after its pixels cleared. */
export function hasCanvasPixels(canvas: HTMLCanvasElement) {
  if (!canvas.width || !canvas.height) return false;
  const sample = canvas.ownerDocument.createElement("canvas");
  sample.width = Math.min(canvas.width, 64);
  sample.height = Math.min(canvas.height, 64);
  const context = sample.getContext("2d", { willReadFrequently: true })!;
  try {
    context.drawImage(canvas, 0, 0, sample.width, sample.height);
    const { data } = context.getImageData(0, 0, sample.width, sample.height);
    // Cleared WebGL buffers can read as transparent or opaque black.
    for (let i = 0; i < data.length; i += 4)
      if (data[i + 3] && (data[i] || data[i + 1] || data[i + 2])) return true;
    return false;
  } finally {
    sample.width = sample.height = 0;
  }
}

export function tilesAreReadable(tiles: HTMLImageElement[]) {
  const probe = tiles[0].ownerDocument.createElement("canvas");
  probe.width = probe.height = 1;
  const context = probe.getContext("2d", { willReadFrequently: true })!;
  try {
    for (const tile of tiles) {
      context.drawImage(tile, 0, 0, 1, 1);
      context.getImageData(0, 0, 1, 1);
    }
    return true;
  } catch {
    return false;
  } finally {
    probe.width = probe.height = 0;
  }
}

function intersection(a: Bounds, b: Bounds): Bounds | undefined {
  const result = {
    left: Math.max(a.left, b.left),
    top: Math.max(a.top, b.top),
    right: Math.min(a.right, b.right),
    bottom: Math.min(a.bottom, b.bottom),
  };
  return result.right - result.left >= 1 && result.bottom - result.top >= 1
    ? result
    : undefined;
}

function ancestors(node: Element): Element[] {
  const result = [];
  for (let n: Element | null = node; n;) {
    result.push(n);
    const root = n.getRootNode();
    n =
      n.assignedSlot ??
      n.parentElement ??
      (root instanceof ShadowRoot ? root.host : null);
  }
  return result;
}

function axisAligned(style: CSSStyleDeclaration) {
  if (style.perspective !== "none" || !["none", "0deg"].includes(style.rotate))
    return false;
  if (style.scale !== "none" && style.scale.split(/\s+/).some((s) => +s <= 0))
    return false;
  if (style.transform === "none") return true;
  const m = new DOMMatrixReadOnly(style.transform);
  return m.is2D && m.a > 0 && m.d > 0 && !m.b && !m.c;
}

function visibleBounds(
  surface: Element,
  chain: Element[],
  viewport: Bounds,
  box: Bounds,
) {
  let visible = intersection(box, viewport);
  for (const node of chain) {
    if (!visible) break;
    const style = getComputedStyle(node);
    if (
      !axisAligned(style) ||
      style.clipPath !== "none" ||
      style.maskImage !== "none" ||
      +style.opacity !== 1
    )
      return;
    if (node === surface || node === document.scrollingElement) continue;
    const clipX = style.overflowX !== "visible";
    const clipY = style.overflowY !== "visible";
    if (!clipX && !clipY) continue;
    const b = node.getBoundingClientRect();
    const sx = b.width / ((node as HTMLElement).offsetWidth || b.width || 1);
    const sy = b.height / ((node as HTMLElement).offsetHeight || b.height || 1);
    const x = b.left + node.clientLeft * sx;
    const y = b.top + node.clientTop * sy;
    visible = intersection(visible, {
      left: clipX ? x : visible.left,
      right: clipX ? x + node.clientWidth * sx : visible.right,
      top: clipY ? y : visible.top,
      bottom: clipY ? y + node.clientHeight * sy : visible.bottom,
    });
  }
  return visible;
}

function viewportBounds(): Bounds {
  const v = window.visualViewport;
  return {
    left: v?.offsetLeft ?? 0,
    top: v?.offsetTop ?? 0,
    right: (v?.offsetLeft ?? 0) + (v?.width ?? innerWidth),
    bottom: (v?.offsetTop ?? 0) + (v?.height ?? innerHeight),
  };
}

function roundedBounds(
  node: Element,
  style: CSSStyleDeclaration,
): RoundedBounds {
  const box = node.getBoundingClientRect();
  const w = (node as HTMLElement).offsetWidth || box.width;
  const h = (node as HTMLElement).offsetHeight || box.height;
  const [tl, tr, br, bl] = [
    style.borderTopLeftRadius,
    style.borderTopRightRadius,
    style.borderBottomRightRadius,
    style.borderBottomLeftRadius,
  ].map((value) => {
    const [x, y = x] = value.split(" ");
    const radius = (unit: string, layoutSize: number, renderedSize: number) =>
      ((parseFloat(unit) || 0) * renderedSize) /
      (unit.endsWith("%") ? 100 : layoutSize || 1);
    return { x: radius(x, w, box.width), y: radius(y, h, box.height) };
  });
  return { box, radii: [tl, tr, br, bl] };
}

function paintsOwnBox(element: Element, style: CSSStyleDeclaration) {
  if (
    element.matches(
      "img,canvas,iframe,video,object,embed,svg > image,svg path,svg polygon,svg polyline,svg circle,svg rect,svg text",
    )
  )
    return true;
  if (
    style.backgroundImage !== "none" ||
    !["transparent", "rgba(0, 0, 0, 0)"].includes(style.backgroundColor) ||
    style.boxShadow !== "none"
  )
    return true;
  if (
    [
      style.borderTopWidth,
      style.borderRightWidth,
      style.borderBottomWidth,
      style.borderLeftWidth,
    ].some((w) => parseFloat(w) > 0)
  )
    return true;
  return Array.from(element.childNodes).some(
    (child) => child.nodeType === 3 && !!child.textContent?.trim(),
  );
}

function cropPlan(
  surface: Element,
  chain: Element[],
  maxDimension: number,
  box: Bounds,
): SurfaceCrop | undefined {
  const viewport = viewportBounds();
  const visible = visibleBounds(surface, chain, viewport, box);
  if (!visible) return;
  const roots = new Set<Document | ShadowRoot>([document]);
  const masks: Bounds[] = [];
  const rounded = chain.flatMap((node) => {
    const style = getComputedStyle(node);
    if (
      node !== surface &&
      style.overflowX === "visible" &&
      style.overflowY === "visible"
    )
      return [];
    const round = roundedBounds(node, style);
    return round.radii.some(({ x, y }) => x > 0 && y > 0) ? [round] : [];
  });
  if (rounded.length > 16) return;
  // Walk open shadow scopes as well so private fields and overlays are masked
  // regardless of whether they belong to the selected subtree.
  for (const root of roots) {
    for (const other of root.querySelectorAll("*")) {
      if (other.shadowRoot) roots.add(other.shadowRoot);
      if (chain.includes(other) || surface.contains(other)) continue;
      const rect = intersection(visible, other.getBoundingClientRect());
      if (!rect) continue;
      const style = getComputedStyle(other);
      if (style.visibility !== "visible" || +style.opacity === 0) continue;
      const privateContent =
        other.closest(privateSurfaceContent) ||
        (root instanceof ShadowRoot &&
          ancestors(root.host).some((host) =>
            host.matches(privateSurfaceContent),
          ));
      if (!privateContent && !paintsOwnBox(other, style)) continue;
      const { left, right, top, bottom } = rect;
      const blocks =
        privateContent ||
        [0.15, 0.5, 0.85].some((x) =>
          [0.15, 0.5, 0.85].some((y) => {
            const hit = root.elementsFromPoint(
              left + (right - left) * x,
              top + (bottom - top) * y,
            );
            const index = hit.indexOf(other);
            const target = hit.findIndex((e) => chain.includes(e));
            return index === 0 || (index >= 0 && target >= 0 && index < target);
          }),
        );
      if (blocks) {
        // A one CSS pixel margin removes antialiasing at masked edges.
        masks.push({
          left: left - 1,
          top: top - 1,
          right: right + 1,
          bottom: bottom + 1,
        });
        if (masks.length > 64) return;
      }
    }
  }
  const scrollbarX = Math.max(
    0,
    innerWidth - document.documentElement.clientWidth,
  );
  const scrollbarY = Math.max(
    0,
    innerHeight - document.documentElement.clientHeight,
  );
  const scale = window.visualViewport?.scale ?? 1;
  return {
    viewport: {
      ...viewport,
      right: viewport.right + scrollbarX / scale,
      bottom: viewport.bottom + scrollbarY / scale,
    },
    region: visible,
    masks,
    rounded,
    maxDimension,
  };
}

const sameBounds = (a: Bounds, b: Bounds) =>
  Math.abs(a.left - b.left) <= 1 &&
  Math.abs(a.top - b.top) <= 1 &&
  Math.abs(a.right - b.right) <= 1 &&
  Math.abs(a.bottom - b.bottom) <= 1;

export async function captureSurface(
  surface: Element,
  read: ReadSurface,
  signal: AbortSignal,
  maxDimension: number,
  reveal: boolean,
  geometry: SurfaceGeometry = {
    bounds: () => surface.getBoundingClientRect(),
    reveal: surface,
  },
): Promise<SurfaceImage | undefined> {
  const chain = ancestors(surface);
  const original = geometry.bounds();
  const offsets = chain
    .slice(1)
    .filter(
      (n) => n.scrollWidth > n.clientWidth || n.scrollHeight > n.clientHeight,
    )
    .map((n) => [n, n.scrollLeft, n.scrollTop] as const);
  const winX = scrollX;
  const winY = scrollY;
  try {
    const before = visibleBounds(surface, chain, viewportBounds(), original);
    const revealBox = geometry.reveal.getBoundingClientRect();
    const inViewport = intersection(revealBox, viewportBounds());
    if (
      reveal &&
      (!before ||
        before.bottom - before.top < original.bottom - original.top - 1 ||
        before.right - before.left < original.right - original.left - 1 ||
        !inViewport ||
        inViewport.bottom - inViewport.top < revealBox.height - 1)
    ) {
      geometry.reveal.scrollIntoView({
        block: "nearest",
        inline: "nearest",
        behavior: "instant",
      });
    }
    // Wait for the compositor after the picker was hidden or a scroller moved.
    await bounded(
      new Promise<void>((done) =>
        requestAnimationFrame(() => requestAnimationFrame(() => done())),
      ),
      signal,
      1000,
    );
    if (geometry.settleMs && geometry.settleMs > 0) {
      await bounded(
        new Promise<void>((done) => setTimeout(done, geometry.settleMs)),
        signal,
        geometry.settleMs + 1000,
      );
    }
    const box = geometry.bounds();
    const plan = cropPlan(surface, chain, maxDimension, box);
    if (!plan) return;
    if (surface.localName === "img" || surface.localName === "video")
      plan.allowFlat = true;
    const data = await bounded(read(plan), signal, 8000);
    if (!data || !surface.isConnected) return;
    // The screenshot was taken with the exact plan requested above. Accept it
    // when the surface box and visible region still agree within a pixel;
    // overlays and reveal animations can change the mask set without moving
    // the surface, and a moving mask must not discard a valid capture.
    const after = geometry.bounds();
    const afterPlan = cropPlan(surface, chain, maxDimension, after);
    if (
      !afterPlan ||
      !sameBounds(box, after) ||
      !sameBounds(plan.region, afterPlan.region)
    )
      return;
    const { region } = plan;
    const x = region.left - box.left,
      y = region.top - box.top;
    const w = region.right - region.left,
      h = region.bottom - region.top;
    // Map tiles normally extend beyond their viewport. That hidden area is
    // required for panning on the site, but it is outside the rendered surface.
    const expected =
      geometry.reveal === surface
        ? box
        : geometry.reveal.getBoundingClientRect();
    return {
      data,
      box: { x, y, w, h },
      partial:
        !!plan.masks.length ||
        region.left > Math.max(box.left, expected.left) + 1 ||
        region.top > Math.max(box.top, expected.top) + 1 ||
        region.right < Math.min(box.right, expected.right) - 1 ||
        region.bottom < Math.min(box.bottom, expected.bottom) - 1,
    };
  } catch (error) {
    if (signal.aborted) throw error;
    return;
  } finally {
    for (const [n, left, top] of offsets)
      if (n.isConnected && (n.scrollLeft !== left || n.scrollTop !== top))
        n.scrollTo({ left, top, behavior: "instant" });
    // Revealing the surface scrolled the page; put the document back so the
    // enclosing capture walk keeps measuring every sibling at one scroll offset.
    if (scrollX !== winX || scrollY !== winY)
      window.scrollTo({ left: winX, top: winY, behavior: "instant" });
  }
}

function viewportWithScrollbars(): Bounds {
  const viewport = viewportBounds();
  const scrollbarX = Math.max(
    0,
    innerWidth - document.documentElement.clientWidth,
  );
  const scrollbarY = Math.max(
    0,
    innerHeight - document.documentElement.clientHeight,
  );
  const scale = window.visualViewport?.scale ?? 1;
  return {
    ...viewport,
    right: viewport.right + scrollbarX / scale,
    bottom: viewport.bottom + scrollbarY / scale,
  };
}

/** Bounds of an element inside a same-origin child frame, in top viewport CSS pixels. */
export function frameBoundsInTop(el: Element): Bounds | undefined {
  const r = el.getBoundingClientRect();
  let box: Bounds = {
    left: r.left,
    top: r.top,
    right: r.right,
    bottom: r.bottom,
  };
  let win: Window | null = el.ownerDocument.defaultView;
  for (let depth = 0; win && win !== window; depth++) {
    let frame: Element | null = null;
    try {
      frame = win.frameElement;
    } catch {
      return;
    }
    if (!frame || depth > 8) return;
    const f = frame.getBoundingClientRect();
    const layoutW = (frame as HTMLElement).offsetWidth;
    const layoutH = (frame as HTMLElement).offsetHeight;
    const sx = layoutW ? f.width / layoutW : 1;
    const sy = layoutH ? f.height / layoutH : 1;
    const dx = frame.clientLeft * sx;
    const dy = frame.clientTop * sy;
    box = {
      left: f.left + dx + box.left * sx,
      top: f.top + dy + box.top * sy,
      right: f.left + dx + box.right * sx,
      bottom: f.top + dy + box.bottom * sy,
    };
    const clip = intersection(box, {
      left: f.left + dx,
      top: f.top + dy,
      right: f.left + dx + frame.clientWidth * sx,
      bottom: f.top + dy + frame.clientHeight * sy,
    });
    if (!clip) return;
    box = clip;
    win = frame.ownerDocument.defaultView;
  }
  return win === window ? box : undefined;
}

/** Capture a same-origin nested frame surface through the top viewport. */
export async function captureFrameSurface(
  surface: Element,
  read: ReadSurface,
  signal: AbortSignal,
  maxDimension: number,
  reveal: boolean,
  settleMs = 0,
): Promise<SurfaceImage | undefined> {
  const original = frameBoundsInTop(surface);
  if (!original) return;
  let frameWin: Window | null = surface.ownerDocument.defaultView;
  let topFrame: Element | null = null;
  for (let depth = 0; frameWin && frameWin !== window && depth < 8; depth++) {
    let frame: Element | null = null;
    try {
      frame = frameWin.frameElement;
    } catch {
      return;
    }
    if (!frame) return;
    topFrame = frame;
    frameWin = frame.ownerDocument.defaultView;
  }
  if (!topFrame) return;
  const chain = ancestors(topFrame);
  const offsets = chain
    .slice(1)
    .filter(
      (n) => n.scrollWidth > n.clientWidth || n.scrollHeight > n.clientHeight,
    )
    .map((n) => [n, n.scrollLeft, n.scrollTop] as const);
  const winX = scrollX;
  const winY = scrollY;
  try {
    const viewport = viewportWithScrollbars();
    const first = intersection(original, viewport);
    if (
      reveal &&
      (!first || first.bottom - first.top < original.bottom - original.top - 1)
    ) {
      topFrame.scrollIntoView({
        block: "nearest",
        inline: "nearest",
        behavior: "instant",
      });
    }
    await bounded(
      new Promise<void>((done) =>
        requestAnimationFrame(() => requestAnimationFrame(() => done())),
      ),
      signal,
      1000,
    );
    if (settleMs > 0) {
      await bounded(
        new Promise<void>((done) => setTimeout(done, settleMs)),
        signal,
        settleMs + 1000,
      );
    }
    const box = frameBoundsInTop(surface);
    const visible = box && intersection(box, viewport);
    if (!box || !visible || !surface.isConnected) return;
    const region = {
      left: Math.max(viewport.left, visible.left),
      top: Math.max(viewport.top, visible.top),
      right: Math.min(viewport.right, visible.right),
      bottom: Math.min(viewport.bottom, visible.bottom),
    };
    if (region.right - region.left < 1 || region.bottom - region.top < 1)
      return;
    const plan: SurfaceCrop = {
      viewport,
      region,
      masks: [],
      rounded: [],
      maxDimension,
    };
    const data = await bounded(read(plan), signal, 8000);
    if (!data || !surface.isConnected) return;
    // Sub-pixel layout and reveal animations can shift the frame by under a
    // pixel between planning and sampling; the screenshot still matches the
    // requested region. Accept the same 1 px tolerance as live-tab surfaces.
    const after = frameBoundsInTop(surface);
    if (!after || !sameBounds(box, after)) return;
    return {
      data,
      box: {
        x: region.left - box.left,
        y: region.top - box.top,
        w: region.right - region.left,
        h: region.bottom - region.top,
      },
      partial:
        region.left > box.left + 1 ||
        region.top > box.top + 1 ||
        region.right < box.right - 1 ||
        region.bottom < box.bottom - 1,
    };
  } catch (error) {
    if (signal.aborted) throw error;
    return;
  } finally {
    for (const [n, left, top] of offsets)
      if (n.isConnected && (n.scrollLeft !== left || n.scrollTop !== top))
        n.scrollTo({ left, top, behavior: "instant" });
    if (scrollX !== winX || scrollY !== winY)
      window.scrollTo({ left: winX, top: winY, behavior: "instant" });
  }
}
