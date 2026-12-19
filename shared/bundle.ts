import type { Capture, Layer, CaptureMeta } from "./schema";
import { prefix } from "./transfer";

type CssTokenModeEntry = {
  mode: "light" | "dark" | "custom";
  tokens: Array<{ name: string; value: string; kind: "color" | "number" | "other"; mode?: "light" | "dark" | "custom" }>;
  viewport: { width: number; height: number };
};

function mergeCssTokenModes(
  modes: CssTokenModeEntry[],
): CssTokenModeEntry[] {
  const byMode = new Map<
    "light" | "dark" | "custom",
    Map<string, { value: string; kind: "color" | "number" | "other"; viewport: { width: number; height: number } }>
  >();
  for (const entry of modes) {
    const modeMap = byMode.get(entry.mode) ?? new Map();
    for (const token of entry.tokens) {
      const existing = modeMap.get(token.name);
      if (!existing) {
        modeMap.set(token.name, { value: token.value, kind: token.kind, viewport: entry.viewport });
      }
    }
    byMode.set(entry.mode, modeMap);
  }
  const result: CssTokenModeEntry[] = [];
  for (const [mode, tokens] of byMode) {
    result.push({
      mode,
      tokens: Array.from(tokens.entries()).map(([name, data]) => ({
        name,
        value: data.value,
        kind: data.kind,
        mode,
      })),
      viewport: tokens.values().next().value?.viewport ?? { width: 0, height: 0 },
    });
  }
  return result;
}

export function combineCaptureVariants(
  captures: Array<{ label?: string; capture: Capture }>,
  requestId?: string,
  metaSource: "first" | "last" = "last",
): Capture {
  const mergedAssets: string[] = [];
  const assetIndex = new Map<string, number>();
  const warnings = new Set<string>();
  const allCssTokenModes: CssTokenModeEntry[] = [];
  function remapLayer(node: Layer, assets: string[]): Layer {
    const next: Layer = {
      ...node,
      children: node.children.map((c) => remapLayer(c, assets)),
    };
    if (next.kind === "image" && next.asset !== null) {
      const b64 = assets[next.asset];
      if (!assetIndex.has(b64)) {
        assetIndex.set(b64, mergedAssets.push(b64) - 1);
      }
      next.asset = assetIndex.get(b64)!;
    }
    if (next.background && next.background.asset !== undefined) {
      const b64 = assets[next.background.asset];
      if (!assetIndex.has(b64)) {
        assetIndex.set(b64, mergedAssets.push(b64) - 1);
      }
      next.background = {
        ...next.background,
        asset: assetIndex.get(b64)!,
      };
    }
    return next;
  }
  const variants = captures.map(({ label: givenLabel, capture: cap }, idx) => {
    cap.warnings.forEach((w) => warnings.add(w));
    const vp = cap.meta?.viewport ?? {
      width: Math.round(cap.root.box.w),
      height: Math.round(cap.root.box.h),
    };
    const label =
      givenLabel ||
      (vp.width >= 1200
        ? "Desktop"
        : vp.width >= 700
          ? "Tablet"
          : vp.width <= 480
            ? "Mobile"
            : `Viewport ${idx + 1}`);
    if (cap.meta?.cssTokenModes) {
      allCssTokenModes.push(...cap.meta.cssTokenModes);
    }
    return {
      label,
      viewport: vp,
      root: remapLayer(cap.root, cap.assets),
      meta: cap.meta,
    };
  });
  const baseMeta =
    (metaSource === "first" ? captures[0] : captures[captures.length - 1]).capture.meta;
  const incomplete = variants.map(v=>v.meta).filter(m=>m?.status==="partial" || m?.status==="truncated" || m?.captureCompleteness?.complete===false);
  const truncated = incomplete.some(m=>m?.status==="truncated" || m?.captureCompleteness?.truncated);
  const mergedCssTokenModes = mergeCssTokenModes(allCssTokenModes as CssTokenModeEntry[]);
  return {
    version: 1,
    root: variants[0].root,
    assets: mergedAssets,
    warnings: [...warnings],
    meta: {
      ...baseMeta,
      ...(incomplete.length ? {status:truncated ? "truncated" as const : "partial" as const,
        captureCompleteness:{complete:false,truncated,reasons:incomplete.flatMap(m=>m?.captureCompleteness?.reasons ?? []).slice(0,32)}} : {}),
      ...(requestId ? { requestId } : {}),
      viewport: variants[0].viewport,
      ...(mergedCssTokenModes.length ? { cssTokenModes: mergedCssTokenModes } : {}),
    },
    variants,
  } satisfies Capture;
}

export function bundleCaptures(
  captures: Array<{ label?: string; capture: Capture }>,
  requestId?: string,
): string {
  if (captures.length === 1 && !captures[0].label) {
    const single = { ...captures[0].capture };
    if (requestId) {
      single.meta = { ...single.meta, requestId };
    }
    return prefix + JSON.stringify(single);
  }
  return prefix + JSON.stringify(combineCaptureVariants(captures, requestId));
}
