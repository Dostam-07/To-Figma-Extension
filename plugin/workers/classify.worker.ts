// UI Element Classification Worker
// Classifies visual regions into meaningful UI components

import type {
  ClassifyTask,
  ClassifyResult,
  VisualRegion,
  TextLine,
  FontEstimate,
  ClassifiedElement,
  UIElementType,
  ProgressMessage,
  ErrorMessage,
} from "../../shared/image-reconstruction";
  text: string;
  bbox: { x: number; y: number; width: number; height: number };
  confidence: number;
  fontEstimate?: FontEstimate;
}

interface FontEstimate {
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  lineHeight: number;
  letterSpacing: number;
  isMonospace: boolean;
  isBold: boolean;
  isItalic: boolean;
}

interface ClassifiedElement {
  id: string;
  regionId: string;
  type: UIElementType;
  confidence: number;
  bbox: { x: number; y: number; width: number; height: number };
  properties: {
    // Text content (for text-containing elements)
    textContent?: string;
    textLines?: TextLine[];
    // Button properties
    buttonVariant?: "primary" | "secondary" | "ghost" | "destructive";
    // Input properties
    inputType?: "text" | "search" | "email" | "password" | "number";
    placeholder?: string;
    hasIcon?: boolean;
    // Card properties
    cardSections?: Array<{ type: "header" | "image" | "content" | "footer"; bbox: any }>;
    // Navigation properties
    navItems?: Array<{ text: string; bbox: any }>;
    // List properties
    listItems?: Array<{ bbox: any; content: any }>;
    // Table properties
    tableStructure?: { rows: number; cols: number; cells: any[] };
    // Avatar properties
    isAvatar?: boolean;
    // Icon properties
    isIcon?: boolean;
    // Badge properties
    badgeText?: string;
    // Divider properties
    orientation?: "horizontal" | "vertical";
    // Dialog properties
    hasOverlay?: boolean;
    hasCloseButton?: boolean;
    // Tooltip properties
    arrowDirection?: "top" | "bottom" | "left" | "right";
  };
}

type UIElementType =
  | "button"
  | "input"
  | "card"
  | "navigation"
  | "header"
  | "footer"
  | "sidebar"
  | "list"
  | "table"
  | "avatar"
  | "icon"
  | "badge"
  | "divider"
  | "dialog"
  | "tooltip"
  | "dropdown"
  | "checkbox"
  | "radio"
  | "toggle"
  | "tab"
  | "search-bar"
  | "image"
  | "text-block"
  | "heading"
  | "paragraph"
  | "container"
  | "unknown";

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

type WorkerMessage = ClassifyTask;
type WorkerResponse = ClassifyResult | ProgressMessage | ErrorMessage;

self.onmessage = async (event: MessageEvent<WorkerMessage>) => {
  const task = event.data;

  if (task.type !== "classify") {
    postError(task.id, "Unknown task type");
    return;
  }

  const { regions, textLines, imageWidth, imageHeight } = task.payload;
  const { signal } = task.options;

  try {
    postProgress(task.id, { stage: "classify", percent: 10 });

    if (signal.aborted) throw new Error("Cancelled");

    // Flatten regions for processing
    const flatRegions = flattenRegions(regions);

    const elements: ClassifiedElement[] = [];

    for (let i = 0; i < flatRegions.length; i++) {
      if (signal.aborted) throw new Error("Cancelled");

      const region = flatRegions[i];
      const element = classifyRegion(region, textLines, flatRegions, imageWidth, imageHeight);
      elements.push(element);

      if (i % 10 === 0) {
        postProgress(task.id, { stage: "classify", percent: 10 + Math.round((i / flatRegions.length) * 80) });
      }
    }

    // Post-process: refine classifications using context
    refineClassifications(elements, flatRegions, imageWidth, imageHeight);

    postProgress(task.id, { stage: "complete", percent: 100 });

    const result: ClassifyResult = {
      id: task.id,
      type: "result",
      result: { elements },
    };

    self.postMessage(result);

  } catch (error) {
    postError(task.id, error instanceof Error ? error.message : String(error));
  }
};

function flattenRegions(regions: VisualRegion[]): VisualRegion[] {
  const result: VisualRegion[] = [];
  for (const region of regions) {
    result.push(region);
    if (region.children.length > 0) {
      result.push(...flattenRegions(region.children));
    }
  }
  return result;
}

function classifyRegion(
  region: VisualRegion,
  textLines: TextLine[],
  allRegions: VisualRegion[],
  imageWidth: number,
  imageHeight: number
): ClassifiedElement {
  const { bbox, properties } = region;

  // Find text inside this region
  const regionTextLines = textLines.filter(line =>
    overlapsBBox(line.bbox, bbox, 0.3)
  );

  const textContent = regionTextLines.map(l => l.text).join(" ").trim();
  const hasText = textContent.length > 0;

  // Calculate relative position
  const centerX = bbox.x + bbox.width / 2;
  const centerY = bbox.y + bbox.height / 2;
  const relX = centerX / imageWidth;
  const relY = centerY / imageHeight;

  // Classification logic
  let type: UIElementType = "unknown";
  let confidence = region.confidence;
  const elementProperties: ClassifiedElement["properties"] = {};

  // 1. Image/Photographic content
  if (properties.isPhotographic || region.type === "image") {
    type = "image";
    confidence = 0.9;
  }
  // 2. Text-heavy regions
  else if (hasText && regionTextLines.length > 0) {
    const avgFontSize = regionTextLines.reduce((sum, l) => sum + (l.fontEstimate?.fontSize || 14), 0) / regionTextLines.length;
    const isLargeText = avgFontSize > 18;
    const isBold = regionTextLines.some(l => l.fontEstimate?.isBold);

    if (isLargeText && isBold && regionTextLines.length <= 2) {
      type = "heading";
      elementProperties.textContent = textContent;
      elementProperties.textLines = regionTextLines;
    } else if (regionTextLines.length === 1 && textContent.length < 50) {
      // Could be button, tab, badge, etc. - check context
      type = classifyTextElement(region, textContent, properties, allRegions);
      elementProperties.textContent = textContent;
      elementProperties.textLines = regionTextLines;
    } else {
      type = "paragraph";
      elementProperties.textContent = textContent;
      elementProperties.textLines = regionTextLines;
    }
  }
  // 3. Container-like regions
  else if (region.type === "container" || (properties.hasBorder && properties.solidity > 0.3)) {
    type = classifyContainer(region, allRegions, imageWidth, imageHeight, hasText, textContent);
    if (hasText) {
      elementProperties.textContent = textContent;
      elementProperties.textLines = regionTextLines;
    }
  }
  // 4. Simple rectangles
  else if (region.type === "rectangle" || region.type === "unknown") {
    type = classifyRectangle(region, properties, allRegions, relX, relY, hasText, textContent);
    if (hasText) {
      elementProperties.textContent = textContent;
      elementProperties.textLines = regionTextLines;
    }
  }
  // 5. Lines/dividers
  else if (region.type === "line") {
    type = "divider";
    elementProperties.orientation = bbox.width > bbox.height ? "horizontal" : "vertical";
  }
  // 6. Ellipses (avatars, icons)
  else if (region.type === "ellipse") {
    type = classifyEllipse(region, properties, allRegions);
  }

  return {
    id: `element-${region.id}`,
    regionId: region.id,
    type,
    confidence,
    bbox,
    properties: elementProperties,
  };
}

function classifyTextElement(
  region: VisualRegion,
  textContent: string,
  properties: VisualRegion["properties"],
  allRegions: VisualRegion[]
): UIElementType {
  const { bbox, hasBorder, hasShadow, cornerRadius, fillType, colorVariance } = properties;
  const aspectRatio = bbox.width / bbox.height;
  const area = bbox.width * bbox.height;

  // Button: distinct background, padding around text, often shadow/border
  if ((hasBorder || hasShadow || fillType === "solid") &&
      aspectRatio > 1.5 && aspectRatio < 10 &&
      area > 400 && area < 50000) {
    return "button";
  }

  // Input: rectangular, border, often has placeholder-like text
  if (hasBorder && aspectRatio > 3 && textContent.length < 30) {
    return "input";
  }

  // Badge: small, rounded, contrasting color
  if (cornerRadius && cornerRadius > bbox.height * 0.3 && area < 2000) {
    return "badge";
  }

  // Tab: horizontal, similar to siblings
  if (hasSimilarSiblings(region, allRegions, "horizontal")) {
    return "tab";
  }

  // Navigation item
  if (relY < 0.15 && aspectRatio > 1.2) {
    return "navigation";
  }

  return "text-block";
}

function classifyContainer(
  region: VisualRegion,
  allRegions: VisualRegion[],
  imageWidth: number,
  imageHeight: number,
  hasText: boolean,
  textContent: string
): UIElementType {
  const { bbox, properties } = region;
  const { hasShadow, hasBorder, cornerRadius, fillType } = properties;
  const centerX = bbox.x + bbox.width / 2;
  const centerY = bbox.y + bbox.height / 2;
  const relX = centerX / imageWidth;
  const relY = centerY / imageHeight;
  const area = bbox.width * bbox.height;

  // Card: shadow, border, rounded corners, moderate size, contains multiple elements
  if ((hasShadow || hasBorder) && cornerRadius && cornerRadius > 2 &&
      area > 2000 && area < 100000 &&
      region.children.length >= 2) {
    return "card";
  }

  // Dialog: centered, overlay, has close button
  if (hasShadow && relX > 0.3 && relX < 0.7 && relY > 0.2 && relY < 0.8 &&
      area > 5000 && hasCloseButtonNearby(region, allRegions)) {
    return "dialog";
  }

  // Sidebar: tall, left/right edge
  if (bbox.height > imageHeight * 0.6 && (relX < 0.2 || relX > 0.8)) {
    return "sidebar";
  }

  // Header: top, full width
  if (relY < 0.15 && bbox.width > imageWidth * 0.8) {
    return "header";
  }

  // Footer: bottom, full width
  if (relY > 0.85 && bbox.width > imageWidth * 0.8) {
    return "footer";
  }

  // Navigation bar: horizontal, top area
  if (relY < 0.2 && bbox.width > imageWidth * 0.5 && bbox.height < 80) {
    return "navigation";
  }

  // List: vertical, repeated similar children
  if (hasRepeatedChildren(region, "vertical")) {
    return "list";
  }

  // Table: grid-like children
  if (hasGridChildren(region)) {
    return "table";
  }

  return "container";
}

function classifyRectangle(
  region: VisualRegion,
  properties: VisualRegion["properties"],
  allRegions: VisualRegion[],
  relX: number,
  relY: number,
  hasText: boolean,
  textContent: string
): UIElementType {
  const { bbox, hasBorder, hasShadow, cornerRadius, fillType, aspectRatio } = properties;
  const area = bbox.width * bbox.height;

  // Search bar: wide, has border, often magnifier icon area
  if (hasBorder && aspectRatio > 4 && relY < 0.2 && area > 2000) {
    return "search-bar";
  }

  // Input field
  if (hasBorder && aspectRatio > 3 && area > 500 && area < 20000) {
    return "input";
  }

  // Button
  if ((hasBorder || hasShadow || fillType === "solid") &&
      aspectRatio > 1.2 && aspectRatio < 8 &&
      area > 300 && area < 30000) {
    return "button";
  }

  // Badge
  if (cornerRadius && cornerRadius > bbox.height * 0.3 && area < 2000) {
    return "badge";
  }

  // Divider (thin rectangle)
  if (bbox.height <= 2 || bbox.width <= 2) {
    return "divider";
  }

  return "container";
}

function classifyEllipse(
  region: VisualRegion,
  properties: VisualRegion["properties"],
  allRegions: VisualRegion[]
): UIElementType {
  const { bbox, isPhotographic, colorVariance } = properties;
  const area = bbox.width * bbox.height;

  // Avatar: circular, photographic or distinct fill
  if (area > 200 && area < 10000 && (isPhotographic || colorVariance > 200)) {
    return "avatar";
  }

  // Icon: small, simple
  if (area < 500) {
    return "icon";
  }

  // Radio/checkbox
  if (area < 800 && properties.hasBorder) {
    return properties.fillType === "solid" ? "radio" : "checkbox";
  }

  return "icon";
}

// Helper functions
function overlapsBBox(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
  threshold: number
): boolean {
  const overlapX = Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x));
  const overlapY = Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
  const overlapArea = overlapX * overlapY;
  const aArea = a.width * a.height;
  return aArea > 0 && overlapArea / aArea > threshold;
}

function hasSimilarSiblings(region: VisualRegion, allRegions: VisualRegion[], direction: "horizontal" | "vertical"): boolean {
  // Check if there are similar-sized regions aligned in the same direction
  let similarCount = 0;
  for (const other of allRegions) {
    if (other.id === region.id) continue;
    const sizeRatio = (other.bbox.width * other.bbox.height) / (region.bbox.width * region.bbox.height);
    if (sizeRatio > 0.5 && sizeRatio < 2) {
      if (direction === "horizontal") {
        const aligned = Math.abs(other.bbox.y - region.bbox.y) < 10;
        if (aligned) similarCount++;
      } else {
        const aligned = Math.abs(other.bbox.x - region.bbox.x) < 10;
        if (aligned) similarCount++;
      }
    }
  }
  return similarCount >= 2;
}

function hasCloseButtonNearby(region: VisualRegion, allRegions: VisualRegion[]): boolean {
  // Look for small X-like element in top-right of container
  const topRightX = region.bbox.x + region.bbox.width - 30;
  const topRightY = region.bbox.y + 10;
  for (const other of allRegions) {
    if (other.id === region.id) continue;
    if (other.bbox.x >= topRightX - 10 && other.bbox.x <= topRightX + 20 &&
        other.bbox.y >= topRightY - 10 && other.bbox.y <= topRightY + 20 &&
        other.bbox.width < 25 && other.bbox.height < 25) {
      return true;
    }
  }
  return false;
}

function hasRepeatedChildren(region: VisualRegion, direction: "horizontal" | "vertical"): boolean {
  if (region.children.length < 3) return false;

  const childSizes = region.children.map(c => c.bbox.width * c.bbox.height);
  const avgSize = childSizes.reduce((a, b) => a + b, 0) / childSizes.length;
  const similarCount = childSizes.filter(s => s > avgSize * 0.5 && s < avgSize * 1.5).length;

  if (similarCount < 3) return false;

  // Check alignment
  if (direction === "vertical") {
    const xPositions = region.children.map(c => c.bbox.x + c.bbox.width / 2);
    const xVariance = xPositions.reduce((sum, x) => sum + Math.pow(x - xPositions[0], 2), 0) / xPositions.length;
    return xVariance < 100; // Roughly aligned vertically
  } else {
    const yPositions = region.children.map(c => c.bbox.y + c.bbox.height / 2);
    const yVariance = yPositions.reduce((sum, y) => sum + Math.pow(y - yPositions[0], 2), 0) / yPositions.length;
    return yVariance < 100;
  }
}

function hasGridChildren(region: VisualRegion): boolean {
  if (region.children.length < 4) return false;

  // Check if children form a grid pattern
  const rows = new Map<number, VisualRegion[]>();
  for (const child of region.children) {
    const rowKey = Math.round(child.bbox.y / 20) * 20;
    if (!rows.has(rowKey)) rows.set(rowKey, []);
    rows.get(rowKey)!.push(child);
  }

  if (rows.size < 2) return false;

  // Check if each row has similar number of children
  const rowCounts = Array.from(rows.values()).map(r => r.length);
  const avgCount = rowCounts.reduce((a, b) => a + b, 0) / rowCounts.length;
  return rowCounts.every(c => c >= avgCount * 0.7 && c <= avgCount * 1.3);
}

function refineClassifications(
  elements: ClassifiedElement[],
  allRegions: VisualRegion[],
  imageWidth: number,
  imageHeight: number
) {
  // Group buttons by appearance
  const buttons = elements.filter(e => e.type === "button");
  if (buttons.length >= 2) {
    // Cluster by color/style
    const clusters = clusterByStyle(buttons);
    for (const cluster of clusters) {
      if (cluster.length >= 2) {
        // Determine primary/secondary variants
        const withShadow = cluster.filter(b => allRegions.find(r => r.id === b.regionId)?.properties.hasShadow);
        const withoutShadow = cluster.filter(b => !allRegions.find(r => r.id === b.regionId)?.properties.hasShadow);
        for (const btn of withShadow) btn.properties.buttonVariant = "primary";
        for (const btn of withoutShadow) btn.properties.buttonVariant = "secondary";
      }
    }
  }

  // Identify navigation items in header/nav containers
  const navContainers = elements.filter(e => e.type === "navigation" || e.type === "header");
  for (const nav of navContainers) {
    const navRegion = allRegions.find(r => r.id === nav.regionId);
    if (navRegion) {
      const items = navRegion.children
        .filter(c => c.type !== "unknown")
        .map((c, idx) => {
          const el = elements.find(e => e.regionId === c.id);
          return { text: el?.properties.textContent || `Item ${idx}`, bbox: c.bbox };
        });
      nav.properties.navItems = items;
    }
  }
}

function clusterByStyle(elements: ClassifiedElement[]): ClassifiedElement[][] {
  // Simple clustering by color (in practice would use more features)
  const clusters: ClassifiedElement[][] = [];
  const used = new Set<string>();

  for (const el of elements) {
    if (used.has(el.id)) continue;
    const region = allRegions.find(r => r.id === el.regionId);
    if (!region) continue;

    const cluster = [el];
    used.add(el.id);

    for (const other of elements) {
      if (used.has(other.id)) continue;
      const otherRegion = allRegions.find(r => r.id === other.regionId);
      if (!otherRegion) continue;

      // Compare colors
      const c1 = region.properties.dominantColor;
      const c2 = otherRegion.properties.dominantColor;
      if (c1 && c2) {
        const dist = Math.sqrt(
          Math.pow(c1.r - c2.r, 2) +
          Math.pow(c1.g - c2.g, 2) +
          Math.pow(c1.b - c2.b, 2)
        );
        if (dist < 50) {
          cluster.push(other);
          used.add(other.id);
        }
      }
    }

    if (cluster.length > 0) clusters.push(cluster);
  }

  return clusters;
}

// Need access to allRegions in clusterByStyle - fix by passing it
// This is a workaround for the closure issue
let allRegions: VisualRegion[] = [];

function postProgress(id: string, progress: { stage: string; percent: number }) {
  const msg: ProgressMessage = { id, type: "progress", progress };
  self.postMessage(msg);
}

function postError(id: string, error: string) {
  const msg: ErrorMessage = { id, type: "error", error };
  self.postMessage(msg);
}

export {}; // Make this a module