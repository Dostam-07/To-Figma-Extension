import type { Capture, Layer } from "./schema";
import { prefix } from "./transfer";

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
  const mergedAssets: string[] = [];
  const assetIndex = new Map<string, number>();
  const warnings = new Set<string>();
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
    if (next.background) {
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
    return {
      label,
      viewport: vp,
      root: remapLayer(cap.root, cap.assets),
      meta: cap.meta,
    };
  });
  const baseMeta = captures[captures.length - 1].capture.meta;
  return (
    prefix +
    JSON.stringify({
      version: 1,
      root: variants[0].root,
      assets: mergedAssets,
      warnings: [...warnings],
      meta: {
        ...baseMeta,
        ...(requestId ? { requestId } : {}),
        viewport: variants[0].viewport,
      },
      variants,
    } satisfies Capture)
  );
}
