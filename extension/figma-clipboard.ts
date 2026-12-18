import { toClipboardItem } from "@figit/fig-kiwi";
import { buildFigmaClipboardPayload, type FigmaClipboardResult } from "../shared/figma-kiwi";
import type { Capture } from "../shared/schema";
import { SAFE_CLIPBOARD_BYTES } from "../shared/transfer";

export interface DirectPasteOptions {
  budget?: number;
  rasterizeSmallSvgs?: boolean;
  fontMode?: "original" | "inter";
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

async function svgToPngBase64(svgMarkup: string, width: number, height: number): Promise<string | null> {
  if (typeof document === "undefined" || typeof Image === "undefined") return null;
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

async function collectSvgRasters(capture: Capture): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  const queue = [capture.root, ...(capture.variants?.map((v) => v.root) ?? [])];
  while (queue.length > 0) {
    const node = queue.shift()!;
    if (
      node.kind === "svg" &&
      !map.has(node.svg) &&
      node.box.w <= 256 &&
      node.box.h <= 256
    ) {
      const png = await svgToPngBase64(node.svg, node.box.w, node.box.h);
      if (png) map.set(node.svg, png);
    }
    for (const child of node.children) queue.push(child);
  }
  return map;
}

/**
 * Isolated Quick Copy adapter that serializes a `Capture` to Figma's native
 * `text/html` Kiwi clipboard envelope so the user can press Ctrl/Cmd+V directly
 * on a Figma canvas with the companion plugin and bridge closed.
 */
export async function copyDirectFigmaPaste(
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
        "Quick Copy supports single-viewport captures only. Use Advanced Import or Save bundle.",
    };
  }

  const budget = options.budget ?? SAFE_CLIPBOARD_BYTES;
  const svgRasterAssets =
    options.rasterizeSmallSvgs !== false ? await collectSvgRasters(capture) : undefined;
  if (signal.aborted) {
    return { ok: false, bytes: 0, message: "Copy cancelled." };
  }

  let result: FigmaClipboardResult;
  try {
    result = buildFigmaClipboardPayload(capture, {
      svgRasterAssets,
      fontMode: options.fontMode,
    });
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      bytes: 0,
      error: errMsg,
      message: `Native Figma serialization failed (${errMsg}). Use Advanced Import or Save bundle.`,
    };
  }

  const byteSize = new TextEncoder().encode(result.html).length;

  if (byteSize > budget) {
    return {
      ok: false,
      overBudget: true,
      bytes: byteSize,
      result,
      message: `Selection exceeds ${(budget / (1024 * 1024)).toFixed(0)} MiB direct clipboard limit (${(byteSize / (1024 * 1024)).toFixed(1)} MiB). Use Advanced Import or Save bundle.`,
    };
  }

  let clipboardError = "";
  if (
    window.isSecureContext &&
    navigator.clipboard &&
    typeof ClipboardItem !== "undefined" &&
    typeof navigator.clipboard.write === "function"
  ) {
    try {
      await navigator.clipboard.write([toClipboardItem(result.html)]);
      const warnNote =
        result.warnings.length > 0 ? ` (${result.warnings[0]})` : "";
      const fontNote =
        result.requestedFonts.length > 0
          ? ` Figma may ask to replace ${result.requestedFonts.join(", ")}.`
          : "";
      return {
        ok: true,
        bytes: byteSize,
        result,
        message: `Copied native Figma HTML (Ctrl/Cmd+V). ${result.stats.nodes} layers, ${result.stats.autoLayouts} Auto Layout.${warnNote}${fontNote}`,
      };
    } catch (err) {
      clipboardError = err instanceof Error ? err.message : String(err);
    }
  } else {
    clipboardError = window.isSecureContext
      ? "ClipboardItem HTML API unavailable"
      : "Page is not a secure context";
  }

  return {
    ok: false,
    bytes: byteSize,
    result,
    error: clipboardError,
    message:
      `Direct clipboard HTML write failed (${clipboardError}). Use the extension copy window, Advanced Import, or Save bundle.`,
  };
}
