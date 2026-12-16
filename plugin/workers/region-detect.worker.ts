// Region Detection Worker
// Runs computer vision operations to detect visual regions in images

import type {
  RegionDetectTask,
  RegionDetectResult,
  VisualRegion,
  ProgressMessage,
  ErrorMessage,
} from "../../shared/image-reconstruction";
    // Fill type
    fillType: "solid" | "gradient" | "image" | "none";
  };
}

interface ProgressMessage {
  id: string;
  type: "progress";
  progress: { stage: string; percent: number };
}

interface ErrorMessage {
  id: string;
  type: "error";
  error: string;
}

type WorkerMessage = RegionDetectTask;
type WorkerResponse = RegionDetectResult | ProgressMessage | ErrorMessage;

self.onmessage = async (event: MessageEvent<WorkerMessage>) => {
  const task = event.data;

  if (task.type !== "detect-regions") {
    postError(task.id, "Unknown task type");
    return;
  }

  const { grayscaleData, width, height, textLines = [] } = task.payload;
  const { signal } = task.options;

  try {
    postProgress(task.id, { stage: "edges", percent: 10 });

    if (signal.aborted) throw new Error("Cancelled");

    // Step 1: Edge detection (Canny-like)
    const edges = detectEdges(grayscaleData, width, height);

    postProgress(task.id, { stage: "morphology", percent: 25 });

    if (signal.aborted) throw new Error("Cancelled");

    // Step 2: Morphological closing to connect edges
    const closed = morphologicalClose(edges, width, height, 2);

    postProgress(task.id, { stage: "components", percent: 40 });

    if (signal.aborted) throw new Error("Cancelled");

    // Step 3: Connected component analysis
    const components = connectedComponents(closed, width, height);

    postProgress(task.id, { stage: "filter", percent: 55 });

    if (signal.aborted) throw new Error("Cancelled");

    // Step 4: Filter and analyze components
    const regions = analyzeComponents(
      components,
      grayscaleData,
      width,
      height,
      textLines
    );

    postProgress(task.id, { stage: "hierarchy", percent: 70 });

    if (signal.aborted) throw new Error("Cancelled");

    // Step 5: Build containment hierarchy
    const hierarchy = buildHierarchy(regions);

    postProgress(task.id, { stage: "complete", percent: 100 });

    const result: RegionDetectResult = {
      id: task.id,
      type: "result",
      result: { regions: hierarchy },
    };

    self.postMessage(result);

  } catch (error) {
    postError(task.id, error instanceof Error ? error.message : String(error));
  }
};

// Edge detection using Sobel operator + thresholding
function detectEdges(data: Uint8Array, width: number, height: number): Uint8Array {
  const edges = new Uint8Array(width * height);

  // Sobel kernels
  const Gx = [-1, 0, 1, -2, 0, 2, -1, 0, 1];
  const Gy = [-1, -2, -1, 0, 0, 0, 1, 2, 1];

  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      let gx = 0, gy = 0;

      for (let ky = -1; ky <= 1; ky++) {
        for (let kx = -1; kx <= 1; kx++) {
          const idx = (y + ky) * width + (x + kx);
          const val = data[idx];
          const k = (ky + 1) * 3 + (kx + 1);
          gx += val * Gx[k];
          gy += val * Gy[k];
        }
      }

      const magnitude = Math.sqrt(gx * gx + gy * gy);
      edges[y * width + x] = magnitude > 50 ? 255 : 0; // Threshold
    }
  }

  return edges;
}

// Morphological closing (dilation followed by erosion)
function morphologicalClose(
  data: Uint8Array,
  width: number,
  height: number,
  radius: number
): Uint8Array {
  // Dilation
  const dilated = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let max = 0;
      for (let ky = -radius; ky <= radius; ky++) {
        for (let kx = -radius; kx <= radius; kx++) {
          const ny = y + ky, nx = x + kx;
          if (ny >= 0 && ny < height && nx >= 0 && nx < width) {
            max = Math.max(max, data[ny * width + nx]);
          }
        }
      }
      dilated[y * width + x] = max;
    }
  }

  // Erosion
  const eroded = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let min = 255;
      for (let ky = -radius; ky <= radius; ky++) {
        for (let kx = -radius; kx <= radius; kx++) {
          const ny = y + ky, nx = x + kx;
          if (ny >= 0 && ny < height && nx >= 0 && nx < width) {
            min = Math.min(min, dilated[ny * width + nx]);
          }
        }
      }
      eroded[y * width + x] = min;
    }
  }

  return eroded;
}

// Connected component labeling (two-pass algorithm)
function connectedComponents(
  data: Uint8Array,
  width: number,
  height: number
): Array<{ id: number; pixels: number; bbox: { x: number; y: number; width: number; height: number } }> {
  const labels = new Int32Array(width * height);
  let nextLabel = 1;
  const equivalences = new Map<number, number>();

  // First pass
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[y * width + x] === 0) continue;

      const neighbors = [];
      // Check 4-connected neighbors (up, left)
      if (y > 0 && labels[(y - 1) * width + x] > 0) neighbors.push(labels[(y - 1) * width + x]);
      if (x > 0 && labels[y * width + (x - 1)] > 0) neighbors.push(labels[y * width + (x - 1)]);

      if (neighbors.length === 0) {
        labels[y * width + x] = nextLabel++;
      } else {
        const minLabel = Math.min(...neighbors);
        labels[y * width + x] = minLabel;
        // Record equivalences
        for (const n of neighbors) {
          if (n !== minLabel) equivalences.set(n, minLabel);
        }
      }
    }
  }

  // Resolve equivalences
  const resolved = new Map<number, number>();
  for (const [k, v] of equivalences) {
    let current = k;
    while (equivalences.has(current)) current = equivalences.get(current)!;
    resolved.set(k, current);
  }

  // Second pass - collect component stats
  const components = new Map<number, { pixels: number; minX: number; minY: number; maxX: number; maxY: number }>();

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let label = labels[y * width + x];
      if (label === 0) continue;

      // Resolve equivalence
      while (resolved.has(label)) label = resolved.get(label)!;

      const comp = components.get(label) || {
        pixels: 0,
        minX: x, minY: y, maxX: x, maxY: y
      };
      comp.pixels++;
      comp.minX = Math.min(comp.minX, x);
      comp.minY = Math.min(comp.minY, y);
      comp.maxX = Math.max(comp.maxX, x);
      comp.maxY = Math.max(comp.maxY, y);
      components.set(label, comp);
    }
  }

  // Convert to array and filter by size
  const result = [];
  for (const [id, comp] of components) {
    const area = comp.pixels;
    const bboxWidth = comp.maxX - comp.minX + 1;
    const bboxHeight = comp.maxY - comp.minY + 1;

    // Filter out noise (too small) and full-image components
    if (area < 20) continue;
    if (area > width * height * 0.95) continue;
    if (bboxWidth < 4 || bboxHeight < 4) continue;

    result.push({
      id,
      pixels: area,
      bbox: {
        x: comp.minX,
        y: comp.minY,
        width: bboxWidth,
        height: bboxHeight,
      },
    });
  }

  return result;
}

// Analyze components to create visual regions
function analyzeComponents(
  components: Array<{ id: number; pixels: number; bbox: { x: number; y: number; width: number; height: number } }>,
  grayscaleData: Uint8Array,
  width: number,
  height: number,
  textLines: Array<{ bbox: { x: number; y: number; width: number; height: number } }>
): VisualRegion[] {
  const regions: VisualRegion[] = [];

  for (const comp of components) {
    const { bbox } = comp;

    // Skip if this component is mostly text (overlaps with OCR text lines)
    if (overlapsText(bbox, textLines, 0.5)) continue;

    // Sample colors in the region
    const colorStats = analyzeRegionColors(comp.bbox, grayscaleData, width);

    // Calculate shape properties
    const aspectRatio = bbox.width / bbox.height;
    const solidity = comp.pixels / (bbox.width * bbox.height);
    const perimeter = 2 * (bbox.width + bbox.height);
    const circularity = perimeter > 0 ? (4 * Math.PI * comp.pixels) / (perimeter * perimeter) : 0;

    // Detect border
    const borderInfo = detectBorder(comp.bbox, grayscaleData, width);

    // Detect shadow
    const shadowInfo = detectShadow(comp.bbox, grayscaleData, width, height);

    // Detect corner radius
    const cornerRadius = estimateCornerRadius(comp.bbox, grayscaleData, width);

    // Classify fill type
    const fillType = classifyFillType(colorStats, borderInfo, shadowInfo);

    // Determine if photographic
    const isPhotographic = colorStats.colorVariance > 800 && colorStats.uniqueColors > 16;

    // Classify region type
    const type = classifyRegionType(
      bbox, aspectRatio, solidity, circularity,
      borderInfo, shadowInfo, fillType, isPhotographic, colorStats
    );

    const region: VisualRegion = {
      id: `region-${comp.id}`,
      bbox,
      type,
      confidence: calculateConfidence(type, solidity, borderInfo, colorStats),
      children: [],
      properties: {
        dominantColor: colorStats.dominantColor,
        colorVariance: colorStats.variance,
        isPhotographic,
        aspectRatio,
        solidity,
        circularity,
        hasBorder: borderInfo.hasBorder,
        borderColor: borderInfo.color,
        borderWidth: borderInfo.width,
        hasShadow: shadowInfo.hasShadow,
        shadowOffset: shadowInfo.offset,
        shadowBlur: shadowInfo.blur,
        cornerRadius,
        fillType,
      },
    };

    regions.push(region);
  }

  return regions;
}

function overlapsText(
  bbox: { x: number; y: number; width: number; height: number },
  textLines: Array<{ bbox: { x: number; y: number; width: number; height: number } }>,
  threshold: number
): boolean {
  for (const line of textLines) {
    const overlapX = Math.max(0, Math.min(bbox.x + bbox.width, line.bbox.x + line.bbox.width) - Math.max(bbox.x, line.bbox.x));
    const overlapY = Math.max(0, Math.min(bbox.y + bbox.height, line.bbox.y + line.bbox.height) - Math.max(bbox.y, line.bbox.y));
    const overlapArea = overlapX * overlapY;
    const bboxArea = bbox.width * bbox.height;
    if (bboxArea > 0 && overlapArea / bboxArea > threshold) return true;
  }
  return false;
}

function analyzeRegionColors(
  bbox: { x: number; y: number; width: number; height: number },
  grayscaleData: Uint8Array,
  width: number
): { dominantColor: { r: number; g: number; b: number; a: number }; variance: number; uniqueColors: number } {
  // For grayscale, we estimate color properties
  // In a full implementation, we'd use the original RGB data
  const values: number[] = [];
  const step = Math.max(1, Math.floor(Math.sqrt(bbox.width * bbox.height / 100))); // Sample ~100 pixels

  for (let y = bbox.y; y < bbox.y + bbox.height; y += step) {
    for (let x = bbox.x; x < bbox.x + bbox.width; x += step) {
      if (y < 0 || y >= grayscaleData.length / width) continue;
      const idx = y * width + x;
      if (idx < grayscaleData.length) values.push(grayscaleData[idx]);
    }
  }

  if (values.length === 0) {
    return { dominantColor: { r: 128, g: 128, b: 128, a: 1 }, variance: 0, uniqueColors: 1 };
  }

  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const variance = values.reduce((sum, v) => sum + Math.pow(v - mean, 2), 0) / values.length;

  // Count unique values (quantized)
  const quantized = new Set(values.map(v => Math.round(v / 8) * 8));
  const uniqueColors = quantized.size;

  return {
    dominantColor: { r: mean, g: mean, b: mean, a: 1 },
    variance,
    uniqueColors,
  };
}

function detectBorder(
  bbox: { x: number; y: number; width: number; height: number },
  grayscaleData: Uint8Array,
  width: number
): { hasBorder: boolean; color?: { r: number; g: number; b: number; a: number }; width: number } {
  // Sample pixels along the border
  const borderWidth = 2;
  const samples: number[] = [];

  // Top and bottom edges
  for (let x = bbox.x; x < bbox.x + bbox.width; x++) {
    for (let w = 0; w < borderWidth; w++) {
      const y1 = bbox.y + w;
      const y2 = bbox.y + bbox.height - 1 - w;
      if (y1 >= 0) samples.push(grayscaleData[y1 * width + x] || 0);
      if (y2 >= 0) samples.push(grayscaleData[y2 * width + x] || 0);
    }
  }

  // Left and right edges
  for (let y = bbox.y; y < bbox.y + bbox.height; y++) {
    for (let w = 0; w < borderWidth; w++) {
      const x1 = bbox.x + w;
      const x2 = bbox.x + bbox.width - 1 - w;
      if (x1 >= 0) samples.push(grayscaleData[y * width + x1] || 0);
      if (x2 >= 0) samples.push(grayscaleData[y * width + x2] || 0);
    }
  }

  if (samples.length === 0) return { hasBorder: false, width: 0 };

  const mean = samples.reduce((a, b) => a + b, 0) / samples.length;
  const variance = samples.reduce((sum, v) => sum + Math.pow(v - mean, 2), 0) / samples.length;

  // Border detected if edge pixels are significantly different from interior
  // This is a simplified heuristic
  const hasBorder = variance > 400 && samples.some(v => Math.abs(v - mean) > 30);

  return {
    hasBorder,
    color: hasBorder ? { r: mean, g: mean, b: mean, a: 1 } : undefined,
    width: hasBorder ? borderWidth : 0,
  };
}

function detectShadow(
  bbox: { x: number; y: number; width: number; height: number },
  grayscaleData: Uint8Array,
  imgWidth: number,
  imgHeight: number
): { hasShadow: boolean; offset?: { x: number; y: number }; blur: number } {
  // Check for darker region outside the bbox (shadow)
  const shadowOffset = 4;
  const shadowSize = 8;
  let shadowPixels = 0;
  let totalPixels = 0;
  let avgShadow = 0;

  // Check bottom-right area for shadow
  for (let y = bbox.y + bbox.height; y < Math.min(imgHeight, bbox.y + bbox.height + shadowSize); y++) {
    for (let x = bbox.x + bbox.width; x < Math.min(imgWidth, bbox.x + bbox.width + shadowSize); x++) {
      const idx = y * imgWidth + x;
      if (idx < grayscaleData.length) {
        avgShadow += grayscaleData[idx];
        shadowPixels++;
        totalPixels++;
      }
    }
  }

  if (shadowPixels === 0) return { hasShadow: false, blur: 0 };

  avgShadow /= shadowPixels;

  // Also sample interior for comparison
  let interiorSum = 0;
  let interiorCount = 0;
  for (let y = bbox.y + 2; y < bbox.y + bbox.height - 2; y++) {
    for (let x = bbox.x + 2; x < bbox.x + bbox.width - 2; x++) {
      const idx = y * imgWidth + x;
      if (idx < grayscaleData.length) {
        interiorSum += grayscaleData[idx];
        interiorCount++;
      }
    }
  }

  const avgInterior = interiorCount > 0 ? interiorSum / interiorCount : 128;

  // Shadow is darker than interior
  const hasShadow = avgInterior - avgShadow > 20 && avgShadow < 100;

  return {
    hasShadow,
    offset: hasShadow ? { x: shadowOffset, y: shadowOffset } : undefined,
    blur: hasShadow ? shadowSize : 0,
  };
}

function estimateCornerRadius(
  bbox: { x: number; y: number; width: number; height: number },
  grayscaleData: Uint8Array,
  width: number
): number | undefined {
  // Sample corner pixels to detect rounded corners
  const cornerSize = Math.min(16, bbox.width / 4, bbox.height / 4);
  if (cornerSize < 4) return undefined;

  let roundedCorners = 0;
  const corners = [
    { x: bbox.x, y: bbox.y }, // TL
    { x: bbox.x + bbox.width - 1, y: bbox.y }, // TR
    { x: bbox.x, y: bbox.y + bbox.height - 1 }, // BL
    { x: bbox.x + bbox.width - 1, y: bbox.y + bbox.height - 1 }, // BR
  ];

  for (const corner of corners) {
    // Check if corner pixels are transparent/background vs filled
    let filledCount = 0;
    let totalCount = 0;
    for (let dy = 0; dy < cornerSize; dy++) {
      for (let dx = 0; dx < cornerSize; dx++) {
        // Distance from corner
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist > cornerSize) continue;

        const x = corner.x + (corner.x === bbox.x ? dx : -dx);
        const y = corner.y + (corner.y === bbox.y ? dy : -dy);

        if (x >= 0 && x < width && y >= 0 && y < grayscaleData.length / width) {
          totalCount++;
          const idx = y * width + x;
          // Assuming filled regions are darker (for UI elements)
          if (grayscaleData[idx] < 200) filledCount++;
        }
      }
    }

    // If corner is not fully filled, it might be rounded
    if (totalCount > 0 && filledCount / totalCount < 0.8) {
      roundedCorners++;
    }
  }

  if (roundedCorners >= 2) {
    return Math.round(cornerSize * 0.6); // Estimate
  }
  return undefined;
}

function classifyFillType(
  colorStats: { variance: number; uniqueColors: number },
  borderInfo: { hasBorder: boolean },
  shadowInfo: { hasShadow: boolean }
): "solid" | "gradient" | "image" | "none" {
  if (colorStats.uniqueColors > 32 && colorStats.variance > 500) return "image";
  if (colorStats.variance > 200 && colorStats.uniqueColors > 8) return "gradient";
  if (colorStats.variance < 50) return "solid";
  return "solid";
}

function classifyRegionType(
  bbox: { x: number; y: number; width: number; height: number },
  aspectRatio: number,
  solidity: number,
  circularity: number,
  borderInfo: { hasBorder: boolean },
  shadowInfo: { hasShadow: boolean },
  fillType: string,
  isPhotographic: boolean,
  colorStats: { variance: number; uniqueColors: number }
): VisualRegion["type"] {
  // Photographic content
  if (isPhotographic) return "image";

  // Very thin lines
  if (bbox.width < 4 || bbox.height < 4) return "line";
  if (aspectRatio > 20 || aspectRatio < 0.05) return "line";

  // Circular/elliptical (avatars, icons)
  if (circularity > 0.7 && aspectRatio > 0.7 && aspectRatio < 1.4) return "ellipse";

  // Rectangular containers
  if (solidity > 0.5) {
    if (shadowInfo.hasShadow || borderInfo.hasBorder) return "container";
    if (fillType === "solid" && colorStats.variance < 100) return "rectangle";
  }

  return "unknown";
}

function calculateConfidence(
  type: VisualRegion["type"],
  solidity: number,
  borderInfo: { hasBorder: boolean },
  colorStats: { variance: number; uniqueColors: number }
): number {
  let confidence = 0.5;

  switch (type) {
    case "image": confidence = 0.8; break;
    case "container": confidence = borderInfo.hasBorder ? 0.85 : 0.7; break;
    case "rectangle": confidence = 0.75; break;
    case "ellipse": confidence = 0.8; break;
    case "line": confidence = 0.9; break;
    default: confidence = 0.4;
  }

  // Adjust by solidity
  confidence *= Math.max(0.5, solidity);

  return Math.min(1, Math.max(0, confidence));
}

// Build containment hierarchy
function buildHierarchy(regions: VisualRegion[]): VisualRegion[] {
  // Sort by area (largest first)
  const sorted = [...regions].sort((a, b) =>
    b.bbox.width * b.bbox.height - a.bbox.width * a.bbox.height
  );

  const roots: VisualRegion[] = [];

  for (const region of sorted) {
    let placed = false;

    // Try to place in existing tree
    for (const root of roots) {
      if (tryPlaceInTree(root, region)) {
        placed = true;
        break;
      }
    }

    if (!placed) {
      roots.push(region);
    }
  }

  return roots;
}

function tryPlaceInTree(parent: VisualRegion, child: VisualRegion): boolean {
  // Check if child is contained in parent
  const p = parent.bbox;
  const c = child.bbox;

  const contained =
    c.x >= p.x - 2 &&
    c.y >= p.y - 2 &&
    c.x + c.width <= p.x + p.width + 2 &&
    c.y + c.height <= p.y + p.height + 2;

  if (contained) {
    // Check if child should be direct child or nested deeper
    let placed = false;
    for (const existingChild of parent.children) {
      if (tryPlaceInTree(existingChild, child)) {
        placed = true;
        break;
      }
    }
    if (!placed) {
      parent.children.push(child);
    }
    return true;
  }

  return false;
}

function postProgress(id: string, progress: { stage: string; percent: number }) {
  const msg: ProgressMessage = { id, type: "progress", progress };
  self.postMessage(msg);
}

function postError(id: string, error: string) {
  const msg: ErrorMessage = { id, type: "error", error };
  self.postMessage(msg);
}

export {}; // Make this a module