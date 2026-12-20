import type { Bounds, SurfaceCrop } from "./surface";

const maxPngBytes = 2 * 1024 * 1024;
const maxBitmapPixels = 32 * 1024 * 1024;

function bounds(value: Bounds | undefined): value is Bounds {
  return (
    !!value &&
    [value.left, value.top, value.right, value.bottom].every(
      (n) => Number.isFinite(n) && Math.abs(n) <= 32768,
    ) &&
    value.right > value.left &&
    value.bottom > value.top
  );
}

export function validSurfaceCrop(
  crop: SurfaceCrop | undefined,
): crop is SurfaceCrop {
  if (!crop || !bounds(crop.viewport) || !bounds(crop.region)) return false;
  const { viewport: v, region: r, masks, rounded, maxDimension } = crop;
  return (
    r.left >= v.left &&
    r.top >= v.top &&
    r.right <= v.right &&
    r.bottom <= v.bottom &&
    Number.isInteger(maxDimension) &&
    maxDimension >= 1 &&
    maxDimension <= 4096 &&
    Array.isArray(masks) &&
    masks.length <= 64 &&
    masks.every(bounds) &&
    (crop.allowFlat === undefined || typeof crop.allowFlat === "boolean") &&
    Array.isArray(rounded) &&
    rounded.length <= 16 &&
    rounded.every(
      (clip) =>
        bounds(clip?.box) &&
        Array.isArray(clip.radii) &&
        clip.radii.length === 4 &&
        clip.radii.every(
          (r) => r && r.x >= 0 && r.y >= 0 && r.x <= 32768 && r.y <= 32768,
        ),
    )
  );
}

/** Decode and discard the tab screenshot in the worker. Only the clipped PNG leaves it. */
export async function cropSurfacePng(screenshot: string, crop: SurfaceCrop) {
  const bitmap = await createImageBitmap(
    await (await fetch(screenshot)).blob(),
  );
  try {
    if (bitmap.width * bitmap.height > maxBitmapPixels) return;
    const { viewport: v, region: r } = crop;
    const sx = bitmap.width / (v.right - v.left);
    const sy = bitmap.height / (v.bottom - v.top);
    if (Math.abs(sx / sy - 1) > 0.025) return;
    // Round inwards to avoid sampling pixels beyond the permitted surface.
    const left = Math.ceil((r.left - v.left) * sx);
    const top = Math.ceil((r.top - v.top) * sy);
    const w = Math.floor((r.right - v.left) * sx) - left;
    const h = Math.floor((r.bottom - v.top) * sy) - top;
    if (w <= 0 || h <= 0) return;
    const source = new OffscreenCanvas(w, h);
    const context = source.getContext("2d", { willReadFrequently: true })!;
    for (const { box, radii } of crop.rounded) {
      context.beginPath();
      context.roundRect(
        (box.left - v.left) * sx - left,
        (box.top - v.top) * sy - top,
        (box.right - box.left) * sx,
        (box.bottom - box.top) * sy,
        radii.map(({ x, y }) => ({ x: x * sx, y: y * sy })),
      );
      context.clip();
    }
    context.drawImage(bitmap, left, top, w, h, 0, 0, w, h);
    for (const mask of crop.masks) {
      const x = Math.floor((mask.left - v.left) * sx) - left;
      const y = Math.floor((mask.top - v.top) * sy) - top;
      const endX = Math.ceil((mask.right - v.left) * sx) - left;
      const endY = Math.ceil((mask.bottom - v.top) * sy) - top;
      context.clearRect(x, y, endX - x, endY - y);
    }
    const sample = new OffscreenCanvas(Math.min(w, 64), Math.min(h, 64));
    const sampler = sample.getContext("2d", { willReadFrequently: true })!;
    sampler.drawImage(source, 0, 0, sample.width, sample.height);
    const pixels = sampler.getImageData(0, 0, sample.width, sample.height).data;
    let color: number | undefined;
    let visiblePixels = false;
    let anyOpaque = false;
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i + 3] < 128) continue;
      anyOpaque = true;
      const current = (pixels[i] << 16) | (pixels[i + 1] << 8) | pixels[i + 2];
      if (color !== undefined && current !== color) {
        visiblePixels = true;
        break;
      }
      color = current;
    }
    // Monochrome icons and flat poster frames are real image/video content;
    // blank-surface rejection stays strict for canvas/map/iframe captures.
    if (!visiblePixels && !(crop.allowFlat && anyOpaque)) return;

    // Keep high-DPI pixels where possible and reduce size only when required by
    // the existing image dimensions or the per-surface transfer budget.
    for (
      let scale = Math.min(1, crop.maxDimension / Math.max(w, h));
      scale >= 0.125;
      scale *= 0.65
    ) {
      const out = new OffscreenCanvas(
        Math.max(1, Math.round(w * scale)),
        Math.max(1, Math.round(h * scale)),
      );
      out.getContext("2d")!.drawImage(source, 0, 0, out.width, out.height);
      const png = await out.convertToBlob({ type: "image/png" });
      if (png.size <= maxPngBytes)
        return new Uint8Array(await png.arrayBuffer());
    }
  } finally {
    bitmap.close();
  }
}
