import type { Capture, Layer } from "./schema";

export type ComplexityEstimate = {
  layers: number;
  maxDepth: number;
  texts: number;
  images: number;
  svgs: number;
  svgBytes: number;
  shadows: number;
  scrolls: number;
  viewports: number;
  maxDimension: number;
  uniqueAssets: number;
  invalidAssets: number;
  assetBytes: number;
  estimatedVramBytes: number;
  risk: "low" | "moderate" | "high";
  reasons: string[];
};

const BASE64_CHARS =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

const PNG_SIG = [137, 80, 78, 71, 13, 10, 26, 10];
const IHDR_TAG = [73, 72, 68, 82];

function decodePrefixBytes(b64: string, byteCount: number): Uint8Array {
  const out = new Uint8Array(byteCount);
  let outIdx = 0;
  for (let i = 0; i + 3 < b64.length && outIdx < byteCount; i += 4) {
    const a = BASE64_CHARS.indexOf(b64[i]);
    const b = BASE64_CHARS.indexOf(b64[i + 1]);
    const c = BASE64_CHARS.indexOf(b64[i + 2]);
    const d = BASE64_CHARS.indexOf(b64[i + 3]);
    if (a < 0 || b < 0) break;
    out[outIdx++] = (a << 2) | (b >> 4);
    if (outIdx < byteCount && c >= 0) out[outIdx++] = ((b & 15) << 4) | (c >> 2);
    if (outIdx < byteCount && d >= 0) out[outIdx++] = ((c & 3) << 6) | d;
  }
  return out.subarray(0, outIdx);
}

/** Validate PNG header + IHDR and estimate GPU RGBA texture bytes without clamping huge dimensions to 0. */
export function estimatePngVram(b64: string): {
  width: number;
  height: number;
  vramBytes: number;
  valid: boolean;
} {
  const header = decodePrefixBytes(b64, 24);
  if (header.length < 24) {
    return { width: 0, height: 0, vramBytes: 0, valid: false };
  }
  for (let i = 0; i < PNG_SIG.length; i++) {
    if (header[i] !== PNG_SIG[i]) {
      return { width: 0, height: 0, vramBytes: 0, valid: false };
    }
  }
  for (let i = 0; i < IHDR_TAG.length; i++) {
    if (header[12 + i] !== IHDR_TAG[i]) {
      return { width: 0, height: 0, vramBytes: 0, valid: false };
    }
  }
  const view = new DataView(header.buffer, header.byteOffset, header.byteLength);
  const width = view.getUint32(16, false);
  const height = view.getUint32(20, false);
  if (width === 0 || height === 0) {
    return { width, height, vramBytes: 0, valid: false };
  }
  const vramBytes = width * height * 4;
  return {
    width,
    height,
    vramBytes: Number.isFinite(vramBytes) ? vramBytes : Number.MAX_SAFE_INTEGER,
    valid: true,
  };
}

export function estimateComplexity(data: Capture): ComplexityEstimate {
  let layers = 0,
    maxDepth = 0,
    texts = 0,
    images = 0,
    svgs = 0,
    svgBytes = 0,
    shadows = 0,
    scrolls = 0,
    maxDimension = 0;

  const stack: Array<{ node: Layer; depth: number }> = [];
  const roots = data.variants?.length ? data.variants.map((v) => v.root) : [data.root];
  for (const r of roots) stack.push({ node: r, depth: 1 });

  while (stack.length) {
    const { node, depth } = stack.pop()!;
    layers++;
    if (depth > maxDepth) maxDepth = depth;
    maxDimension = Math.max(maxDimension, node.box.w, node.box.h);
    if (node.kind === "text") texts++;
    else if (node.kind === "image") images++;
    else if (node.kind === "svg") {
      svgs++;
      svgBytes += node.svg.length;
    }
    shadows += node.shadows.length;
    if (node.scroll) {
      scrolls++;
      maxDimension = Math.max(maxDimension, node.scroll.width, node.scroll.height);
    }
    for (let i = node.children.length - 1; i >= 0; i--) {
      stack.push({ node: node.children[i], depth: depth + 1 });
    }
  }

  let assetBytes = 0;
  let estimatedVramBytes = 0;
  let invalidAssets = 0;
  const seenAssets = new Set<string>();
  for (const b64 of data.assets) {
    if (seenAssets.has(b64)) continue;
    seenAssets.add(b64);
    assetBytes += Math.floor((b64.length * 3) / 4);
    const info = estimatePngVram(b64);
    if (!info.valid) {
      invalidAssets++;
    } else {
      estimatedVramBytes += info.vramBytes;
      maxDimension = Math.max(maxDimension, info.width, info.height);
    }
  }

  const reasons: string[] = [];
  if (layers > 2500) reasons.push(`High layer count (${layers} layers)`);
  else if (layers > 1200) reasons.push(`Large layer count (${layers} layers)`);

  if (maxDepth > 96) reasons.push(`Extreme tree nesting (${maxDepth} levels)`);
  else if (maxDepth > 48) reasons.push(`Deep tree nesting (${maxDepth} levels)`);

  if (estimatedVramBytes > 64 * 1024 * 1024) {
    reasons.push(
      `High estimated image texture memory (${(estimatedVramBytes / (1024 * 1024)).toFixed(1)} MB)`,
    );
  } else if (estimatedVramBytes > 24 * 1024 * 1024) {
    reasons.push(
      `Elevated image texture memory (${(estimatedVramBytes / (1024 * 1024)).toFixed(1)} MB)`,
    );
  }

  if (assetBytes > 32 * 1024 * 1024) {
    reasons.push(
      `Large total asset payload (${(assetBytes / (1024 * 1024)).toFixed(1)} MB)`,
    );
  }

  if (maxDimension > 16384) {
    reasons.push(`Extreme dimension (${Math.round(maxDimension)} px)`);
  } else if (maxDimension > 8192) {
    reasons.push(`Large canvas dimension (${Math.round(maxDimension)} px)`);
  }

  if (shadows > 160) reasons.push(`Excessive shadow/blur effects (${shadows})`);
  else if (shadows > 80) reasons.push(`Many shadow/blur effects (${shadows})`);

  if (svgs > 120 || svgBytes > 1_000_000) {
    reasons.push(
      `High inline SVG vector complexity (${svgs} SVGs, ${(svgBytes / 1024).toFixed(0)} KB)`,
    );
  } else if (svgs > 50 || svgBytes > 400_000) {
    reasons.push(`Many inline SVG vector trees (${svgs})`);
  }

  if (invalidAssets > 0) {
    reasons.push(`${invalidAssets} malformed PNG asset(s) detected`);
  }

  const high =
    layers > 2500 ||
    maxDepth > 96 ||
    estimatedVramBytes > 64 * 1024 * 1024 ||
    assetBytes > 32 * 1024 * 1024 ||
    maxDimension > 16384 ||
    shadows > 160 ||
    svgs > 120 ||
    svgBytes > 1_000_000 ||
    invalidAssets > 0;
  const risk = high ? "high" : reasons.length > 0 ? "moderate" : "low";

  return {
    layers,
    maxDepth,
    texts,
    images,
    svgs,
    svgBytes,
    shadows,
    scrolls,
    viewports: roots.length,
    maxDimension: Math.round(maxDimension),
    uniqueAssets: seenAssets.size,
    invalidAssets,
    assetBytes,
    estimatedVramBytes,
    risk,
    reasons,
  };
}
