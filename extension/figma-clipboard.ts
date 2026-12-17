import { toClipboardItem } from "@figit/fig-kiwi";
import { buildFigmaClipboardPayload, type FigmaClipboardResult } from "../shared/figma-kiwi";
import type { Capture } from "../shared/schema";
import { SAFE_CLIPBOARD_BYTES } from "../shared/transfer";

export interface DirectPasteOptions {
  budget?: number;
  rasterizeSmallSvgs?: boolean;
}

export interface DirectPasteOutcome {
  ok: boolean;
  bytes: number;
  message: string;
  result?: FigmaClipboardResult;
  overBudget?: boolean;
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

function writeHtmlViaCopyEvent(html: string): boolean {
  if (typeof document === "undefined") return false;
  let wrote = false;
  const onCopy = (e: ClipboardEvent) => {
    if (!e.clipboardData) return;
    e.preventDefault();
    e.clipboardData.setData("text/html", html);
    wrote = true;
  };
  document.addEventListener("copy", onCopy, true);
  try {
    const ok = document.execCommand("copy");
    return wrote || ok;
  } catch {
    return false;
  } finally {
    document.removeEventListener("copy", onCopy, true);
  }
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

  const budget = options.budget ?? SAFE_CLIPBOARD_BYTES;
  const svgRasterAssets =
    options.rasterizeSmallSvgs !== false ? await collectSvgRasters(capture) : undefined;
  if (signal.aborted) {
    return { ok: false, bytes: 0, message: "Copy cancelled." };
  }

  const result = buildFigmaClipboardPayload(capture, { svgRasterAssets });
  const byteSize = new TextEncoder().encode(result.html).length;

  if (byteSize > budget) {
    return {
      ok: false,
      overBudget: true,
      bytes: byteSize,
      result,
      message: `Selection exceeds ${(budget / (1024 * 1024)).toFixed(0)} MiB direct clipboard limit. Use Advanced Import (Plugin Bundle) or Save bundle.`,
    };
  }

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
      return {
        ok: true,
        bytes: byteSize,
        result,
        message: `Copied for direct Figma canvas paste (Ctrl/Cmd+V). ${result.stats.nodes} layers, ${result.stats.autoLayouts} Auto Layout.${warnNote}`,
      };
    } catch {
      // Fall through to synchronous execCommand("copy") HTML event handler.
    }
  }

  if (writeHtmlViaCopyEvent(result.html)) {
    const warnNote =
      result.warnings.length > 0 ? ` (${result.warnings[0]})` : "";
    return {
      ok: true,
      bytes: byteSize,
      result,
      message: `Copied for direct Figma canvas paste (Ctrl/Cmd+V). ${result.stats.nodes} layers, ${result.stats.autoLayouts} Auto Layout.${warnNote}`,
    };
  }

  return {
    ok: false,
    bytes: byteSize,
    result,
    message:
      "Clipboard HTML write blocked in this browser context. Use the popup fallback or Advanced Import bundle.",
  };
}
