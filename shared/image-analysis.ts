import type { Capture, Color, Layer } from "./schema";

export interface ImageAnalysisOptions {
  width: number;
  height: number;
  name: string;
  mode: "smart-auto-layout" | "visual-fidelity" | "design-system-only" | "image-only";
  cropPng?: (x: number, y: number, w: number, h: number) => string | null;
}

interface Region {
  x: number;
  y: number;
  w: number;
  h: number;
  kind: "container" | "button" | "image" | "text" | "divider";
  fill: Color;
  textColor?: Color;
  radius: number;
  borderColor?: Color;
  borderWidth: number;
  children: Region[];
  label: string;
}

function colorDistSq(a: [number, number, number], b: [number, number, number]): number {
  const dr = a[0] - b[0];
  const dg = a[1] - b[1];
  const db = a[2] - b[2];
  return dr * dr + dg * dg + db * db;
}

function samplePixel(
  rgba: Uint8ClampedArray,
  imgW: number,
  x: number,
  y: number,
): [number, number, number, number] {
  const idx = (y * imgW + x) * 4;
  return [rgba[idx], rgba[idx + 1], rgba[idx + 2], rgba[idx + 3]];
}

function rgbToColor(r: number, g: number, b: number, a = 255): Color {
  return {
    r: Math.round((r / 255) * 1000) / 1000,
    g: Math.round((g / 255) * 1000) / 1000,
    b: Math.round((b / 255) * 1000) / 1000,
    a: Math.round((a / 255) * 1000) / 1000,
  };
}

function luminance(c: [number, number, number]): number {
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}

function dominantColorInBox(
  rgba: Uint8ClampedArray,
  imgW: number,
  x: number,
  y: number,
  w: number,
  h: number,
): [number, number, number] {
  const stepX = Math.max(1, Math.floor(w / 24));
  const stepY = Math.max(1, Math.floor(h / 24));
  const buckets = new Map<number, { count: number; r: number; g: number; b: number }>();

  for (let py = y; py < y + h; py += stepY) {
    for (let px = x; px < x + w; px += stepX) {
      const [r, g, b] = samplePixel(rgba, imgW, px, py);
      const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
      const cur = buckets.get(key);
      if (cur) {
        cur.count++;
        cur.r += r;
        cur.g += g;
        cur.b += b;
      } else {
        buckets.set(key, { count: 1, r, g, b });
      }
    }
  }

  let best = { count: 0, r: 250, g: 250, b: 250 };
  for (const b of buckets.values()) {
    if (b.count > best.count) best = b;
  }
  return best.count > 0
    ? [Math.round(best.r / best.count), Math.round(best.g / best.count), Math.round(best.b / best.count)]
    : [250, 250, 250];
}

function regionStats(
  rgba: Uint8ClampedArray,
  imgW: number,
  x: number,
  y: number,
  w: number,
  h: number,
  parentBg: [number, number, number],
) {
  const stepX = Math.max(1, Math.floor(w / 32));
  const stepY = Math.max(1, Math.floor(h / 32));
  const quantized = new Set<number>();
  let total = 0;
  let edgeSum = 0;
  let bgMatchCount = 0;
  let maxContrastDist = 0;
  let contrastInk: [number, number, number] = parentBg[0] + parentBg[1] + parentBg[2] > 380 ? [23, 23, 23] : [250, 250, 250];

  for (let py = y; py < y + h; py += stepY) {
    let prev: [number, number, number] | null = null;
    for (let px = x; px < x + w; px += stepX) {
      const [r, g, b] = samplePixel(rgba, imgW, px, py);
      const cur: [number, number, number] = [r, g, b];
      quantized.add(((r >> 5) << 10) | ((g >> 5) << 5) | (b >> 5));
      const dBg = colorDistSq(cur, parentBg);
      if (dBg < 900) bgMatchCount++;
      if (dBg > maxContrastDist) {
        maxContrastDist = dBg;
        contrastInk = cur;
      }
      if (prev && colorDistSq(cur, prev) > 1600) edgeSum++;
      prev = cur;
      total++;
    }
  }

  return {
    uniqueColors: quantized.size,
    edgeDensity: total > 0 ? edgeSum / total : 0,
    bgRatio: total > 0 ? bgMatchCount / total : 1,
    contrastInk,
  };
}

function splitBands(
  rgba: Uint8ClampedArray,
  imgW: number,
  x: number,
  y: number,
  w: number,
  h: number,
  bg: [number, number, number],
  horizontal: boolean,
): Array<{ start: number; size: number }> {
  const limit = horizontal ? h : w;
  const crossLimit = horizontal ? w : h;
  const stepCross = Math.max(1, Math.floor(crossLimit / 48));
  const threshold = 950;
  const minGap = 4;

  const active = new Uint8Array(limit);
  for (let i = 0; i < limit; i++) {
    let nonBg = 0;
    for (let c = 0; c < crossLimit; c += stepCross) {
      const px = horizontal ? x + c : x + i;
      const py = horizontal ? y + i : y + c;
      const [r, g, b] = samplePixel(rgba, imgW, px, py);
      if (colorDistSq([r, g, b], bg) > threshold) {
        nonBg++;
        if (nonBg >= 2) {
          active[i] = 1;
          break;
        }
      }
    }
  }

  // Merge small gaps < minGap (so anti-aliased glyph descenders/spaces within a band stay together)
  const merged = new Uint8Array(active);
  let gapStart = -1;
  for (let i = 0; i < limit; i++) {
    if (!active[i]) {
      if (gapStart === -1) gapStart = i;
    } else {
      if (gapStart !== -1 && i - gapStart < minGap) {
        for (let k = gapStart; k < i; k++) merged[k] = 1;
      }
      gapStart = -1;
    }
  }

  const runs: Array<{ start: number; size: number }> = [];
  let runStart = -1;
  for (let i = 0; i < limit; i++) {
    if (merged[i]) {
      if (runStart === -1) runStart = i;
    } else if (runStart !== -1) {
      if (i - runStart >= 4) runs.push({ start: runStart, size: i - runStart });
      runStart = -1;
    }
  }
  if (runStart !== -1 && limit - runStart >= 4) {
    runs.push({ start: runStart, size: limit - runStart });
  }
  return runs;
}

function tightenBox(
  rgba: Uint8ClampedArray,
  imgW: number,
  x: number,
  y: number,
  w: number,
  h: number,
  bg: [number, number, number],
): { x: number; y: number; w: number; h: number } | null {
  let minX = x + w;
  let minY = y + h;
  let maxX = x - 1;
  let maxY = y - 1;
  const stepX = w > 120 ? 2 : 1;
  const stepY = h > 120 ? 2 : 1;

  for (let py = y; py < y + h; py += stepY) {
    for (let px = x; px < x + w; px += stepX) {
      const [r, g, b] = samplePixel(rgba, imgW, px, py);
      if (colorDistSq([r, g, b], bg) > 950) {
        if (px < minX) minX = px;
        if (py < minY) minY = py;
        if (px > maxX) maxX = px;
        if (py > maxY) maxY = py;
      }
    }
  }

  if (maxX < minX || maxY < minY) return null;
  const bw = Math.min(x + w - minX, maxX - minX + stepX);
  const bh = Math.min(y + h - minY, maxY - minY + stepY);
  if (bw < 4 || bh < 4) return null;
  return { x: minX, y: minY, w: bw, h: bh };
}

function detectRegionTree(
  rgba: Uint8ClampedArray,
  imgW: number,
  x: number,
  y: number,
  w: number,
  h: number,
  parentBg: [number, number, number],
  depth: number,
  counters: { nodes: number; images: number; texts: number; buttons: number; frames: number },
): Region | null {
  if (w < 6 || h < 6 || depth > 5 || counters.nodes > 120) return null;

  const boxFill = dominantColorInBox(rgba, imgW, x, y, w, h);
  const fillChanged = colorDistSq(boxFill, parentBg) > 650;
  const effectiveBg = fillChanged ? boxFill : parentBg;
  const stats = regionStats(rgba, imgW, x, y, w, h, effectiveBg);

  // Leaf divider line
  if ((h <= 4 && w >= 24) || (w <= 4 && h >= 24)) {
    counters.nodes++;
    return {
      x, y, w, h,
      kind: "divider",
      fill: rgbToColor(boxFill[0], boxFill[1], boxFill[2]),
      radius: 0,
      borderWidth: 0,
      children: [],
      label: "Divider",
    };
  }

  // Leaf photograph / rich illustration region
  if (
    depth >= 1 &&
    w >= 24 &&
    h >= 24 &&
    stats.uniqueColors >= 20 &&
    stats.edgeDensity >= 0.12 &&
    stats.bgRatio < 0.72 &&
    counters.images < 24
  ) {
    counters.nodes++;
    counters.images++;
    return {
      x, y, w, h,
      kind: "image",
      fill: rgbToColor(boxFill[0], boxFill[1], boxFill[2]),
      radius: 6,
      borderWidth: 0,
      children: [],
      label: `Image ${counters.images}`,
    };
  }

  // Leaf compact button / badge
  if (
    depth >= 1 &&
    fillChanged &&
    h >= 20 &&
    h <= 56 &&
    w >= 44 &&
    w <= 360 &&
    stats.bgRatio > 0.55 &&
    stats.uniqueColors <= 12
  ) {
    counters.nodes++;
    counters.buttons++;
    const isLarge = h >= 32;
    return {
      x, y, w, h,
      kind: "button",
      fill: rgbToColor(boxFill[0], boxFill[1], boxFill[2]),
      textColor: rgbToColor(stats.contrastInk[0], stats.contrastInk[1], stats.contrastInk[2]),
      radius: isLarge ? 8 : Math.round(h / 2),
      borderWidth: 0,
      children: [],
      label: `Button ${counters.buttons}`,
    };
  }

  // Leaf text band
  if (
    depth >= 1 &&
    !fillChanged &&
    h >= 9 &&
    h <= 64 &&
    w >= 16 &&
    stats.edgeDensity >= 0.06 &&
    stats.uniqueColors <= 14
  ) {
    counters.nodes++;
    counters.texts++;
    const isHeading = h >= 22;
    return {
      x, y, w, h,
      kind: "text",
      fill: rgbToColor(parentBg[0], parentBg[1], parentBg[2]),
      textColor: rgbToColor(stats.contrastInk[0], stats.contrastInk[1], stats.contrastInk[2]),
      radius: 0,
      borderWidth: 0,
      children: [],
      label: isHeading ? `Heading ${counters.texts}` : `Text block ${counters.texts}`,
    };
  }

  // Try XY-cut splitting (rows first, then columns)
  const pad = fillChanged ? 4 : 0;
  const ix = x + pad;
  const iy = y + pad;
  const iw = Math.max(0, w - pad * 2);
  const ih = Math.max(0, h - pad * 2);

  const children: Region[] = [];
  if (iw >= 8 && ih >= 8) {
    const hBands = splitBands(rgba, imgW, ix, iy, iw, ih, effectiveBg, true);
    if (hBands.length >= 2 || (hBands.length === 1 && (fillChanged || hBands[0].size < ih * 0.88))) {
      for (const band of hBands) {
        const subTight = tightenBox(rgba, imgW, ix, iy + band.start, iw, band.size, effectiveBg);
        if (!subTight) continue;
        // Try splitting columns inside this row band
        const vBands = splitBands(rgba, imgW, subTight.x, subTight.y, subTight.w, subTight.h, effectiveBg, false);
        if (vBands.length >= 2) {
          counters.nodes++;
          counters.frames++;
          const rowKids: Region[] = [];
          for (const vb of vBands) {
            const colTight = tightenBox(rgba, imgW, subTight.x + vb.start, subTight.y, vb.size, subTight.h, effectiveBg);
            if (!colTight) continue;
            const child = detectRegionTree(rgba, imgW, colTight.x, colTight.y, colTight.w, colTight.h, effectiveBg, depth + 2, counters);
            if (child) rowKids.push(child);
          }
          if (rowKids.length > 0) {
            children.push({
              x: subTight.x,
              y: subTight.y,
              w: subTight.w,
              h: subTight.h,
              kind: "container",
              fill: { r: 0, g: 0, b: 0, a: 0 },
              radius: 0,
              borderWidth: 0,
              children: rowKids,
              label: `Row ${counters.frames}`,
            });
          }
        } else {
          const child = detectRegionTree(rgba, imgW, subTight.x, subTight.y, subTight.w, subTight.h, effectiveBg, depth + 1, counters);
          if (child) children.push(child);
        }
      }
    } else {
      const vBands = splitBands(rgba, imgW, ix, iy, iw, ih, effectiveBg, false);
      if (vBands.length >= 2) {
        for (const vb of vBands) {
          const colTight = tightenBox(rgba, imgW, ix + vb.start, iy, vb.size, ih, effectiveBg);
          if (!colTight) continue;
          const child = detectRegionTree(rgba, imgW, colTight.x, colTight.y, colTight.w, colTight.h, effectiveBg, depth + 1, counters);
          if (child) children.push(child);
        }
      }
    }
  }

  if (children.length === 0 && depth >= 1 && stats.uniqueColors >= 8 && stats.bgRatio < 0.85 && counters.images < 24) {
    counters.nodes++;
    counters.images++;
    return {
      x, y, w, h,
      kind: "image",
      fill: rgbToColor(boxFill[0], boxFill[1], boxFill[2]),
      radius: fillChanged ? 8 : 0,
      borderWidth: 0,
      children: [],
      label: `Image ${counters.images}`,
    };
  }

  if (children.length === 0 && !fillChanged && depth >= 1) return null;

  counters.nodes++;
  counters.frames++;
  return {
    x, y, w, h,
    kind: "container",
    fill: fillChanged || depth === 0 ? rgbToColor(boxFill[0], boxFill[1], boxFill[2]) : { r: 0, g: 0, b: 0, a: 0 },
    radius: fillChanged && depth >= 1 ? 8 : 0,
    borderWidth: fillChanged && depth >= 1 ? 1 : 0,
    borderColor: fillChanged && depth >= 1
      ? (luminance(boxFill) > 128 ? { r: 0.88, g: 0.88, b: 0.88, a: 1 } : { r: 0.25, g: 0.25, b: 0.25, a: 1 })
      : undefined,
    children,
    label: depth === 0 ? "Screen" : `Section ${counters.frames}`,
  };
}

function emptyLayerBase(region: Region, parentX: number, parentY: number): Omit<Layer, "kind"> {
  return {
    name: region.label,
    box: {
      x: Math.round(region.x - parentX),
      y: Math.round(region.y - parentY),
      w: Math.max(1, Math.round(region.w)),
      h: Math.max(1, Math.round(region.h)),
    },
    paint: region.fill,
    opacity: 1,
    stroke: {
      width: region.borderWidth,
      color: region.borderColor ?? { r: 0, g: 0, b: 0, a: 0 },
    },
    padding: [0, 0, 0, 0],
    radii: [region.radius, region.radius, region.radius, region.radius],
    shadows: [],
    clip: false,
    floating: false,
    grow: false,
    flow: "infer" as const,
    justify: "start" as const,
    align: "start" as const,
    children: [],
  };
}

/**
 * Deterministic pixel-analysis Image Reference reconstructor.
 * Segments rectangular cards, rows/columns, buttons, dividers, text bands,
 * and cropped sub-images into a genuine `Capture` tree processed by the
 * native Auto Layout Figma renderer (never placing a full screenshot behind frames).
 */
export function analyzeImageToCapture(
  rgba: Uint8ClampedArray,
  options: ImageAnalysisOptions,
): Capture {
  const { width, height, name, cropPng } = options;
  const rootBg = dominantColorInBox(rgba, width, 0, 0, width, height);
  const assets: string[] = [];
  const warnings = new Set<string>();

  if (options.mode === "image-only") {
    const fullB64 = cropPng?.(0, 0, width, height);
    const root: Layer = {
      kind: fullB64 ? "image" : "frame",
      name: `${name} · Reference`,
      box: { x: 0, y: 0, w: width, h: height },
      paint: fullB64 ? { r: 0, g: 0, b: 0, a: 0 } : rgbToColor(rootBg[0], rootBg[1], rootBg[2]),
      opacity: 1,
      stroke: { width: 0, color: { r: 0, g: 0, b: 0, a: 0 } },
      padding: [0, 0, 0, 0],
      radii: [0, 0, 0, 0],
      shadows: [],
      clip: false,
      floating: false,
      grow: false,
      ...(fullB64 ? { asset: (assets.push(fullB64), 0), fit: "contain" as const } : {}),
      children: [],
    };
    return {
      version: 1,
      root,
      assets,
      warnings: [],
      meta: { viewport: { width, height } },
    };
  }

  const counters = { nodes: 0, images: 0, texts: 0, buttons: 0, frames: 0 };
  const tree = detectRegionTree(rgba, width, 0, 0, width, height, rootBg, 0, counters) ?? {
    x: 0,
    y: 0,
    w: width,
    h: height,
    kind: "container" as const,
    fill: rgbToColor(rootBg[0], rootBg[1], rootBg[2]),
    radius: 0,
    borderWidth: 0,
    children: [],
    label: name || "Screen",
  };
  tree.label = name || "Reconstructed Screen";

  function toLayer(region: Region, parentX: number, parentY: number): Layer {
    const base = emptyLayerBase(region, parentX, parentY);

    if (region.kind === "text") {
      const size = Math.max(10, Math.min(48, Math.round(region.h * 0.65)));
      return {
        ...base,
        kind: "text",
        paint: { r: 0, g: 0, b: 0, a: 0 },
        text: {
          value: region.label,
          size,
          line: Math.max(size + 4, Math.round(region.h)),
          tracking: 0,
          weight: region.h >= 22 ? 600 : 400,
          family: "Inter",
          italic: false,
          color: region.textColor ?? { r: 0.09, g: 0.09, b: 0.09, a: 1 },
          align: "left",
        },
        children: [],
      };
    }

    if (region.kind === "button") {
      const fontSize = Math.max(11, Math.min(18, Math.round(region.h * 0.42)));
      return {
        ...base,
        kind: "frame",
        role: "action",
        padding: [
          Math.max(4, Math.round((region.h - fontSize - 4) / 2)),
          14,
          Math.max(4, Math.round((region.h - fontSize - 4) / 2)),
          14,
        ],
        children: [
          {
            kind: "text",
            name: "Label",
            box: { x: 14, y: Math.max(4, Math.round((region.h - fontSize - 4) / 2)), w: Math.max(16, region.w - 28), h: fontSize + 4 },
            paint: { r: 0, g: 0, b: 0, a: 0 },
            opacity: 1,
            stroke: { width: 0, color: { r: 0, g: 0, b: 0, a: 0 } },
            padding: [0, 0, 0, 0],
            radii: [0, 0, 0, 0],
            shadows: [],
            clip: false,
            floating: false,
            grow: false,
            flow: "infer" as const,
            justify: "start" as const,
            align: "start" as const,
            text: {
              value: region.label,
              size: fontSize,
              line: fontSize + 4,
              tracking: 0,
              weight: 600,
              family: "Inter",
              italic: false,
              color: region.textColor ?? { r: 1, g: 1, b: 1, a: 1 },
              align: "center",
            },
            children: [],
          },
        ],
      };
    }

    if (region.kind === "image") {
      const cropped = cropPng?.(region.x, region.y, region.w, region.h);
      if (cropped) {
        const assetIdx = assets.length;
        assets.push(cropped);
        return {
          ...base,
          kind: "image",
          asset: assetIdx,
          fit: "cover",
          children: [],
        };
      }
      return { ...base, kind: "frame", children: [] };
    }

    if (region.kind === "divider") {
      return { ...base, kind: "frame", children: [] };
    }

    const kids = region.children.map((c) => toLayer(c, region.x, region.y));
    return {
      ...base,
      kind: "frame",
      flow: region.label.startsWith("Row") ? "row" : "infer",
      children: kids,
    };
  }

  warnings.add(
    "Reconstructed native frames, Auto Layout inference, palette, and cropped image regions from pixel segmentation. Offline mode uses geometric text blocks (edit copy manually).",
  );

  return {
    version: 1,
    root: toLayer(tree, 0, 0),
    assets,
    warnings: [...warnings],
    meta: {
      viewport: { width, height },
    },
  };
}
