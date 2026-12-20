import {
  buildFigmaClipboardPayload,
  type FigmaClipboardResult,
} from "../shared/figma-kiwi";
import type { Capture } from "../shared/schema";
import { SAFE_CLIPBOARD_BYTES } from "../shared/transfer";

export interface DirectPasteOptions {
  budget?: number;
  fontMode?: "original" | "arial";
}

export interface DirectPasteOutcome {
  ok: boolean;
  bytes: number;
  message: string;
  result?: FigmaClipboardResult;
  overBudget?: boolean;
  unsupported?: boolean;
  error?: string;
}

async function svgToPngBase64(
  svgMarkup: string,
  width: number,
  height: number,
): Promise<string | null> {
  if (typeof document === "undefined" || typeof Image === "undefined")
    return null;
  const w = Math.max(1, Math.min(512, Math.round(width)));
  const h = Math.max(1, Math.min(512, Math.round(height)));
  const blob = new Blob([svgMarkup], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("SVG load error"));
      el.src = url;
    });
    const canvas = document.createElement("canvas");
    canvas.width = w * 2;
    canvas.height = h * 2;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.scale(2, 2);
    ctx.drawImage(img, 0, 0, w, h);
    const dataUrl = canvas.toDataURL("image/png");
    canvas.width = 0;
    canvas.height = 0;
    return dataUrl;
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

// Native Kiwi primitives are safe for axis-aligned, solid SVG shapes. Leave
// transforms, paths, compositing and paint servers to the SVG importer.
function nativeShape(svg: string) {
  let root: Element;
  try {
    root = new DOMParser().parseFromString(
      svg,
      "image/svg+xml",
    ).documentElement;
  } catch {
    // Strict Trusted Types CSP documents reject DOMParser string sinks (for
    // example YouTube). Fall back to rasterizing the SVG instead of failing
    // the whole Quick Copy.
    return;
  }
  const shape = root.firstElementChild;
  if (
    root.localName !== "svg" ||
    root.childElementCount !== 1 ||
    !shape ||
    !["rect", "circle", "ellipse"].includes(shape.localName) ||
    /(?:transform|opacity|style|filter|clip-path|mask|stroke-width)=/.test(svg)
  )
    return;
  if (
    shape.localName === "rect" &&
    (shape.hasAttribute("rx") || shape.hasAttribute("ry"))
  )
    return;
  const box = root.getAttribute("viewBox")?.trim().split(/[ ,]+/).map(Number);
  if (!box || box.length !== 4 || box[0] || box[1]) return;
  const [, , w, h] = box;
  const num = (name: string) => Number(shape.getAttribute(name));
  if (shape.localName === "rect") {
    if (num("x") || num("y") || num("width") !== w || num("height") !== h)
      return;
  } else {
    const circle = shape.localName === "circle";
    if (
      num("cx") !== w / 2 ||
      num("cy") !== h / 2 ||
      num(circle ? "r" : "rx") !== w / 2 ||
      num(circle ? "r" : "ry") !== h / 2
    )
      return;
  }
  const color = /^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/.exec(
    shape.getAttribute("fill") ?? "",
  );
  if (!color || (shape.getAttribute("stroke") ?? "none") !== "none") return;
  return {
    aspect: w / h,
    type:
      shape.localName === "rect"
        ? ("RECTANGLE" as const)
        : ("ELLIPSE" as const),
    color: { r: +color[1] / 255, g: +color[2] / 255, b: +color[3] / 255, a: 1 },
  };
}

async function prepareSvgs(capture: Capture) {
  const map = new Map<string, string>();
  const shapes = new Map<string, NonNullable<ReturnType<typeof nativeShape>>>();
  const queue = [capture.root, ...(capture.variants?.map((v) => v.root) ?? [])];
  while (queue.length > 0) {
    const node = queue.shift()!;
    if (node.kind === "svg" && !map.has(node.svg) && !shapes.has(node.svg)) {
      const shape = nativeShape(node.svg);
      if (shape && Math.abs(node.box.w / node.box.h - shape.aspect) < 0.001) {
        shapes.set(node.svg, shape);
        continue;
      }
      const png = await svgToPngBase64(node.svg, node.box.w, node.box.h);
      if (!png) return;
      map.set(node.svg, png);
    }
    for (const child of node.children) queue.push(child);
  }
  return { svgRasterAssets: map, svgShapes: shapes };
}

// Figma Desktop silently stops rendering embedded image fills once the HTML
// clipboard payload gets large (verified with real captures: an 8.5 MiB payload
// pasted frames and text but left every image fill blank, while the same
// document recompressed to 1.6 MiB rendered all images). Keep the embedded
// asset bytes well below that boundary by recompressing large images for
// Quick Copy only; Copy to Figma carries the original assets.
const DIRECT_ASSET_BUDGET = 1_200_000;
const DIRECT_KEEP_BYTES_MIN = 36_000;
const DIRECT_MAX_DIM = 1400;
const DIRECT_JPEG_QUALITY = 0.82;

function decodeAssetBase64(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function loadAssetImage(base64: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Image decode failed"));
    img.src =
      "data:" +
      (base64.startsWith("/9j/") ? "image/jpeg" : "image/png") +
      ";base64," +
      base64;
  });
}

function imageHasAlpha(img: HTMLImageElement): boolean {
  const size = 32;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return true;
  ctx.drawImage(img, 0, 0, size, size);
  try {
    const data = ctx.getImageData(0, 0, size, size).data;
    for (let i = 3; i < data.length; i += 4) if (data[i] < 250) return true;
    return false;
  } catch {
    return true;
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

function reencodeAsset(
  img: HTMLImageElement,
  alpha: boolean,
  maxDim: number,
  quality: number,
): string | null {
  const scale = Math.min(1, maxDim / Math.max(1, img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * scale));
  const h = Math.max(1, Math.round(img.naturalHeight * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  try {
    if (!alpha) {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, w, h);
    }
    ctx.drawImage(img, 0, 0, w, h);
    const url = alpha
      ? canvas.toDataURL("image/png")
      : canvas.toDataURL("image/jpeg", quality);
    const comma = url.indexOf(",");
    return comma > 0 ? url.slice(comma + 1) : null;
  } catch {
    return null;
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

/**
 * Shrink image assets on a capture destined for Figma's direct HTML clipboard.
 * Returns the number of images omitted because they could not fit the budget.
 */
async function optimizeDirectAssets(
  capture: Capture,
  signal: AbortSignal,
): Promise<number> {
  if (
    typeof document === "undefined" ||
    typeof Image === "undefined" ||
    typeof atob !== "function"
  )
    return 0;
  const seen = new Map<string, string>();
  type Entry = {
    source: string;
    output: string;
    alpha: boolean;
    img: HTMLImageElement;
    converted: boolean;
  };
  const entries: Entry[] = [];
  const encoded = new Map<string, string>();
  for (const source of capture.assets) {
    const cached = encoded.get(source);
    if (cached !== undefined) {
      seen.set(source, cached);
      continue;
    }
    signal.throwIfAborted();
    let output = source;
    let entry: Entry | undefined;
    const size = Math.ceil((source.length * 3) / 4);
    if (size > DIRECT_KEEP_BYTES_MIN) {
      try {
        const img = await loadAssetImage(source);
        signal.throwIfAborted();
        const alpha = imageHasAlpha(img);
        if (
          !alpha ||
          img.naturalWidth > DIRECT_MAX_DIM ||
          img.naturalHeight > DIRECT_MAX_DIM ||
          size > 240_000
        ) {
          const next = reencodeAsset(
            img,
            alpha,
            DIRECT_MAX_DIM,
            DIRECT_JPEG_QUALITY,
          );
          const nextSize = next ? Math.ceil((next.length * 3) / 4) : Infinity;
          if (next && nextSize < size) {
            output = next;
            entry = { source, output: next, alpha, img, converted: true };
          }
        }
      } catch {
        signal.throwIfAborted();
      }
    }
    encoded.set(source, output);
    seen.set(source, output);
    if (entry) entries.push(entry);
  }
  const totalBytes = () =>
    capture.assets.reduce(
      (sum, source) =>
        sum + Math.ceil(((seen.get(source) ?? source).length * 3) / 4),
      0,
    );
  const variants: Array<[number, number]> = [
    [1200, 0.78],
    [1000, 0.74],
    [840, 0.7],
    [700, 0.66],
    [580, 0.62],
  ];
  for (const [maxDim, quality] of variants) {
    if (totalBytes() <= DIRECT_ASSET_BUDGET) break;
    for (const entry of entries) {
      signal.throwIfAborted();
      const next = reencodeAsset(entry.img, entry.alpha, maxDim, quality);
      if (!next) continue;
      const before = Math.ceil((entry.output.length * 3) / 4);
      const after = Math.ceil((next.length * 3) / 4);
      if (after < before) {
        entry.output = next;
        encoded.set(entry.source, next);
        seen.set(entry.source, next);
      }
    }
  }
  // If the page still does not fit, omit the largest converted images rather
  // than exceeding Figma's clipboard capacity silently.
  let dropped = 0;
  if (totalBytes() > DIRECT_ASSET_BUDGET) {
    const bySize = [...entries].sort(
      (a, b) => b.output.length - a.output.length,
    );
    for (const entry of bySize) {
      if (totalBytes() <= DIRECT_ASSET_BUDGET) break;
      encoded.set(entry.source, "");
      seen.set(entry.source, "");
      dropped++;
    }
  }
  capture.assets = capture.assets.map((source) => seen.get(source) ?? source);
  if (dropped > 0) {
    capture.warnings.push(
      `${dropped} image${dropped === 1 ? "" : "s"} omitted to keep Quick Copy within Figma's direct clipboard size limit. Use Copy to Figma for every image.`,
    );
  }
  return dropped;
}

/**
 * Isolated Quick Copy adapter that serializes a `Capture` to Figma's native
 * `text/html` Kiwi clipboard envelope so the user can press Ctrl/Cmd+V directly
 * on a Figma canvas with the companion plugin and bridge closed.
 */
export async function prepareDirectFigmaPaste(
  capture: Capture,
  signal: AbortSignal,
  options: DirectPasteOptions = {},
): Promise<DirectPasteOutcome> {
  if (signal.aborted) {
    return { ok: false, bytes: 0, message: "Copy cancelled." };
  }

  if (Array.isArray(capture.variants) && capture.variants.length > 1) {
    return {
      ok: false,
      unsupported: true,
      bytes: 0,
      message:
        "Quick Copy supports single-viewport captures only. Use Copy to Figma or Save as file.",
    };
  }

  const budget = options.budget ?? SAFE_CLIPBOARD_BYTES;
  await optimizeDirectAssets(capture, signal);
  if (signal.aborted) {
    return { ok: false, bytes: 0, message: "Copy cancelled." };
  }
  const svgOptions = await prepareSvgs(capture);
  if (!svgOptions) {
    return {
      ok: false,
      unsupported: true,
      bytes: 0,
      message:
        "Quick Copy could not encode an SVG. Use Copy to Figma to preserve its vector markup.",
    };
  }
  if (signal.aborted) {
    return { ok: false, bytes: 0, message: "Copy cancelled." };
  }

  let result: FigmaClipboardResult;
  try {
    result = buildFigmaClipboardPayload(capture, {
      ...svgOptions,
      fontMode: options.fontMode,
    });
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      bytes: 0,
      error: errMsg,
      message: `Native Figma serialization failed (${errMsg}). Use Copy to Figma or Save as file.`,
    };
  }

  const byteSize = new TextEncoder().encode(result.html).length;
  if (byteSize > 2_500_000) {
    const sizeMb = (byteSize / (1024 * 1024)).toFixed(1);
    capture.warnings.push(
      `Quick Copy payload is ${sizeMb} MiB. Figma Desktop can drop image fills from large HTML clipboard payloads; use Copy to Figma if images are missing.`,
    );
  }

  if (byteSize > budget) {
    return {
      ok: false,
      overBudget: true,
      bytes: byteSize,
      result,
      message: `Selection exceeds ${(budget / (1024 * 1024)).toFixed(0)} MiB direct clipboard limit (${(byteSize / (1024 * 1024)).toFixed(1)} MiB). Use Copy to Figma or Save as file.`,
    };
  }

  return {
    ok: true,
    bytes: byteSize,
    result,
    message: "Confirm Quick Copy in the extension window.",
  };
}
