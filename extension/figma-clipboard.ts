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
  const root = new DOMParser().parseFromString(
    svg,
    "image/svg+xml",
  ).documentElement;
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
