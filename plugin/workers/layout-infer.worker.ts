// Layout Inference Worker
// Infers Auto Layout structure from classified elements

import type {
  LayoutInferTask,
  LayoutInferResult,
  ClassifiedElement,
  LayoutNode,
  ProgressMessage,
  ErrorMessage,
} from "../../shared/image-reconstruction";

  // Style references (to be filled by style extraction)
  styleRefs?: {
    fills?: string[]; // references to style IDs
    strokes?: string[];
    effects?: string[];
    cornerRadius?: string;
  };

  // Text content
  textContent?: string;
  textStyleRef?: string;

  // Component reference
  componentId?: string;

  // Hierarchy
  children: LayoutNode[];

  // Confidence
  confidence: number;
  warnings?: string[];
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

type WorkerMessage = LayoutInferTask;
type WorkerResponse = LayoutInferResult | ProgressMessage | ErrorMessage;

self.onmessage = async (event: MessageEvent<WorkerMessage>) => {
  const task = event.data;

  if (task.type !== "infer-layout") {
    postError(task.id, "Unknown task type");
    return;
  }

  const { elements, imageWidth, imageHeight } = task.payload;
  const { signal } = task.options;

  try {
    postProgress(task.id, { stage: "analyze", percent: 10 });

    if (signal.aborted) throw new Error("Cancelled");

    // Step 1: Build containment hierarchy from bboxes
    const hierarchy = buildContainmentHierarchy(elements);

    postProgress(task.id, { stage: "layout", percent: 30 });

    if (signal.aborted) throw new Error("Cancelled");

    // Step 2: Infer Auto Layout for each container
    const layoutTree = inferLayoutRecursive(hierarchy, elements, imageWidth, imageHeight, signal);

    postProgress(task.id, { stage: "sizing", percent: 60 });

    if (signal.aborted) throw new Error("Cancelled");

    // Step 3: Determine Hug/Fill/Fixed sizing
    determineSizing(layoutTree, elements);

    postProgress(task.id, { stage: "align", percent: 80 });

    if (signal.aborted) throw new Error("Cancelled");

    // Step 4: Refine alignment and spacing
    refineAlignment(layoutTree);

    postProgress(task.id, { stage: "complete", percent: 100 });

    const result: LayoutInferResult = {
      id: task.id,
      type: "result",
      result: { layoutTree },
    };

    self.postMessage(result);

  } catch (error) {
    postError(task.id, error instanceof Error ? error.message : String(error));
  }
};

function buildContainmentHierarchy(elements: ClassifiedElement[]): LayoutNode[] {
  // Sort by area (largest first)
  const sorted = [...elements].sort((a, b) =>
    b.bbox.width * b.bbox.height - a.bbox.width * a.bbox.height
  );

  const nodeMap = new Map<string, LayoutNode>();
  const roots: LayoutNode[] = [];

  // Create layout nodes for all elements
  for (const el of sorted) {
    const node = createLayoutNode(el);
    nodeMap.set(el.id, node);
  }

  // Build parent-child relationships
  for (const el of sorted) {
    const node = nodeMap.get(el.id)!;
    let placed = false;

    // Find the smallest container that contains this element
    for (const potentialParent of sorted) {
      if (potentialParent.id === el.id) continue;
      if (!isContainerType(potentialParent.type)) continue;

      if (contains(potentialParent.bbox, el.bbox)) {
        const parentNode = nodeMap.get(potentialParent.id)!;
        // Check if should be direct child or nested deeper
        let directParent = parentNode;
        for (const child of parentNode.children) {
          if (contains(child.bbox, el.bbox)) {
            directParent = child;
            break;
          }
        }
        directParent.children.push(node);
        placed = true;
        break;
      }
    }

    if (!placed) {
      roots.push(node);
    }
  }

  // If no roots, create a screen root
  if (roots.length === 0) {
    const screenNode: LayoutNode = {
      id: "screen",
      elementId: "",
      type: "frame",
      name: "Screen",
      bbox: { x: 0, y: 0, width: imageWidth, height: imageHeight },
      autoLayout: {
        direction: "vertical",
        padding: { top: 0, right: 0, bottom: 0, left: 0 },
        itemSpacing: 0,
        alignment: "start",
        primaryAxisSizing: "fixed",
        counterAxisSizing: "fixed",
      },
      children: [],
      confidence: 1,
    };
    for (const root of sorted) {
      screenNode.children.push(nodeMap.get(root.id)!);
    }
    return [screenNode];
  }

  return roots;
}

function isContainerType(type: string): boolean {
  return [
    "container", "card", "header", "footer", "sidebar",
    "navigation", "list", "table", "dialog", "tooltip",
    "dropdown", "button", "input", "search-bar", "screen"
  ].includes(type);
}

function contains(
  parent: { x: number; y: number; width: number; height: number },
  child: { x: number; y: number; width: number; height: number }
): boolean {
  return (
    child.x >= parent.x - 2 &&
    child.y >= parent.y - 2 &&
    child.x + child.width <= parent.x + parent.width + 2 &&
    child.y + child.height <= parent.y + parent.height + 2
  );
}

function createLayoutNode(el: ClassifiedElement): LayoutNode {
  const typeMap: Record<string, LayoutNode["type"]> = {
    "button": "frame",
    "input": "frame",
    "card": "frame",
    "navigation": "frame",
    "header": "frame",
    "footer": "frame",
    "sidebar": "frame",
    "list": "frame",
    "table": "frame",
    "avatar": "ellipse",
    "icon": "vector",
    "badge": "frame",
    "divider": "rectangle",
    "dialog": "frame",
    "tooltip": "frame",
    "dropdown": "frame",
    "checkbox": "frame",
    "radio": "frame",
    "toggle": "frame",
    "tab": "frame",
    "search-bar": "frame",
    "image": "rectangle",
    "text-block": "text",
    "heading": "text",
    "paragraph": "text",
    "container": "frame",
    "unknown": "frame",
  };

  const nameMap: Record<string, string> = {
    "button": "Button",
    "input": "Input",
    "card": "Card",
    "navigation": "Navigation",
    "header": "Header",
    "footer": "Footer",
    "sidebar": "Sidebar",
    "list": "List",
    "table": "Table",
    "avatar": "Avatar",
    "icon": "Icon",
    "badge": "Badge",
    "divider": "Divider",
    "dialog": "Dialog",
    "tooltip": "Tooltip",
    "dropdown": "Dropdown",
    "checkbox": "Checkbox",
    "radio": "Radio",
    "toggle": "Toggle",
    "tab": "Tab",
    "search-bar": "Search Bar",
    "image": "Image",
    "text-block": "Text",
    "heading": "Heading",
    "paragraph": "Paragraph",
    "container": "Container",
    "unknown": "Element",
  };

  return {
    id: `node-${el.id}`,
    elementId: el.id,
    type: typeMap[el.type] || "frame",
    name: el.properties.textContent?.slice(0, 30) || nameMap[el.type] || "Element",
    bbox: { ...el.bbox },
    children: [],
    confidence: el.confidence,
  };
}

function inferLayoutRecursive(
  nodes: LayoutNode[],
  elements: ClassifiedElement[],
  imageWidth: number,
  imageHeight: number,
  signal: AbortSignal
): LayoutNode {
  // If single root, return it; otherwise wrap in screen
  if (nodes.length === 1) return inferLayoutForNode(nodes[0], elements, signal);

  const screenNode: LayoutNode = {
    id: "screen",
    elementId: "",
    type: "frame",
    name: "Screen",
    bbox: { x: 0, y: 0, width: imageWidth, height: imageHeight },
    autoLayout: {
      direction: "vertical",
      padding: { top: 0, right: 0, bottom: 0, left: 0 },
      itemSpacing: 0,
      alignment: "start",
      primaryAxisSizing: "fixed",
      counterAxisSizing: "fixed",
    },
    children: [],
    confidence: 1,
  };

  for (const node of nodes) {
    screenNode.children.push(inferLayoutForNode(node, elements, signal));
  }

  return screenNode;
}

function inferLayoutForNode(
  node: LayoutNode,
  elements: ClassifiedElement[],
  signal: AbortSignal
): LayoutNode {
  if (signal.aborted) throw new Error("Cancelled");

  const element = elements.find(e => e.id === node.elementId);
  if (!element) return node;

  // Recursively process children first
  for (let i = 0; i < node.children.length; i++) {
    node.children[i] = inferLayoutForNode(node.children[i], elements, signal);
  }

  // If no children, no Auto Layout needed
  if (node.children.length === 0) return node;

  // Infer layout direction from children arrangement
  const direction = inferDirection(node.children);

  // Calculate spacing
  const { itemSpacing, counterAxisSpacing } = calculateSpacing(node.children, direction);

  // Calculate padding
  const padding = calculatePadding(node, node.children);

  // Infer alignment
  const alignment = inferAlignment(node.children, direction);

  // Determine sizing (will be refined later)
  const primaryAxisSizing = "hug" as const;
  const counterAxisSizing = "hug" as const;

  node.autoLayout = {
    direction,
    padding,
    itemSpacing,
    counterAxisSpacing,
    alignment,
    primaryAxisSizing,
    counterAxisSizing,
  };

  return node;
}

function inferDirection(children: LayoutNode[]): "horizontal" | "vertical" | "wrap" {
  if (children.length < 2) return "vertical";

  // Check horizontal alignment (similar Y centers)
  const yCenters = children.map(c => c.bbox.y + c.bbox.height / 2);
  const yVariance = variance(yCenters);

  // Check vertical alignment (similar X centers)
  const xCenters = children.map(c => c.bbox.x + c.bbox.width / 2);
  const xVariance = variance(xCenters);

  const avgHeight = children.reduce((sum, c) => sum + c.bbox.height, 0) / children.length;
  const avgWidth = children.reduce((sum, c) => sum + c.bbox.width, 0) / children.length;

  // Horizontal if Y centers are aligned (low variance) and X centers are spread
  const horizontalScore = (1 / (1 + yVariance / 100)) * (xVariance / 1000);
  // Vertical if X centers are aligned and Y centers are spread
  const verticalScore = (1 / (1 + xVariance / 100)) * (yVariance / 1000);

  // Check for wrap (multiple rows/columns)
  const hasMultipleRows = yVariance > avgHeight * 1.5;
  const hasMultipleCols = xVariance > avgWidth * 1.5;

  if (hasMultipleRows && hasMultipleCols) return "wrap";
  if (horizontalScore > verticalScore) return "horizontal";
  return "vertical";
}

function variance(values: number[]): number {
  if (values.length === 0) return 0;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  return values.reduce((sum, v) => sum + Math.pow(v - mean, 2), 0) / values.length;
}

function calculateSpacing(
  children: LayoutNode[],
  direction: "horizontal" | "vertical" | "wrap"
): { itemSpacing: number; counterAxisSpacing?: number } {
  if (children.length < 2) return { itemSpacing: 8 };

  if (direction === "horizontal") {
    // Sort by X
    const sorted = [...children].sort((a, b) => a.bbox.x - b.bbox.x);
    const gaps: number[] = [];
    for (let i = 1; i < sorted.length; i++) {
      const gap = sorted[i].bbox.x - (sorted[i - 1].bbox.x + sorted[i - 1].bbox.width);
      if (gap > 0) gaps.push(gap);
    }
    const itemSpacing = gaps.length > 0
      ? Math.round(gaps.reduce((a, b) => a + b, 0) / gaps.length)
      : 8;

    // Counter-axis spacing (vertical)
    const yCenters = children.map(c => c.bbox.y + c.bbox.height / 2);
    const counterAxisSpacing = Math.round(variance(yCenters) > 100 ? 16 : 8);

    return { itemSpacing, counterAxisSpacing };
  } else if (direction === "vertical") {
    // Sort by Y
    const sorted = [...children].sort((a, b) => a.bbox.y - b.bbox.y);
    const gaps: number[] = [];
    for (let i = 1; i < sorted.length; i++) {
      const gap = sorted[i].bbox.y - (sorted[i - 1].bbox.y + sorted[i - 1].bbox.height);
      if (gap > 0) gaps.push(gap);
    }
    const itemSpacing = gaps.length > 0
      ? Math.round(gaps.reduce((a, b) => a + b, 0) / gaps.length)
      : 8;

    // Counter-axis spacing (horizontal)
    const xCenters = children.map(c => c.bbox.x + c.bbox.width / 2);
    const counterAxisSpacing = Math.round(variance(xCenters) > 100 ? 16 : 8);

    return { itemSpacing, counterAxisSpacing };
  } else {
    // Wrap: estimate both
    return { itemSpacing: 16, counterAxisSpacing: 16 };
  }
}

function calculatePadding(
  parent: LayoutNode,
  children: LayoutNode[]
): { top: number; right: number; bottom: number; left: number } {
  if (children.length === 0) return { top: 0, right: 0, bottom: 0, left: 0 };

  const minX = Math.min(...children.map(c => c.bbox.x));
  const minY = Math.min(...children.map(c => c.bbox.y));
  const maxX = Math.max(...children.map(c => c.bbox.x + c.bbox.width));
  const maxY = Math.max(...children.map(c => c.bbox.y + c.bbox.height));

  return {
    top: Math.max(0, Math.round(minY - parent.bbox.y)),
    right: Math.max(0, Math.round(parent.bbox.x + parent.bbox.width - maxX)),
    bottom: Math.max(0, Math.round(parent.bbox.y + parent.bbox.height - maxY)),
    left: Math.max(0, Math.round(minX - parent.bbox.x)),
  };
}

function inferAlignment(
  children: LayoutNode[],
  direction: "horizontal" | "vertical" | "wrap"
): "start" | "center" | "end" | "space-between" {
  if (children.length < 2) return "start";

  if (direction === "horizontal") {
    // Check Y alignment
    const tops = children.map(c => c.bbox.y);
    const centers = children.map(c => c.bbox.y + c.bbox.height / 2);
    const bottoms = children.map(c => c.bbox.y + c.bbox.height);

    const topVariance = variance(tops);
    const centerVariance = variance(centers);
    const bottomVariance = variance(bottoms);

    const minVar = Math.min(topVariance, centerVariance, bottomVariance);
    if (minVar === topVariance) return "start";
    if (minVar === centerVariance) return "center";
    return "end";
  } else if (direction === "vertical") {
    // Check X alignment
    const lefts = children.map(c => c.bbox.x);
    const centers = children.map(c => c.bbox.x + c.bbox.width / 2);
    const rights = children.map(c => c.bbox.x + c.bbox.width);

    const leftVariance = variance(lefts);
    const centerVariance = variance(centers);
    const rightVariance = variance(rights);

    const minVar = Math.min(leftVariance, centerVariance, rightVariance);
    if (minVar === leftVariance) return "start";
    if (minVar === centerVariance) return "center";
    return "end";
  }

  return "start";
}

function determineSizing(
  node: LayoutNode,
  elements: ClassifiedElement[]
): void {
  // Recursively determine sizing for children
  for (const child of node.children) {
    determineSizing(child, elements);
  }

  if (!node.autoLayout || node.children.length === 0) return;

  const element = elements.find(e => e.id === node.elementId);
  if (!element) return;

  // Determine primary axis sizing
  // Fill: element spans full container in primary direction
  // Hug: element sized to content with padding
  // Fixed: explicit size

  const primaryDir = node.autoLayout.direction;
  const childrenBBox = getChildrenBounds(node.children);

  if (primaryDir === "horizontal") {
    const containerWidth = node.bbox.width;
    const contentWidth = childrenBBox.width;
    const padding = node.autoLayout.padding.left + node.autoLayout.padding.right;

    if (containerWidth - padding >= contentWidth * 0.95) {
      node.autoLayout.primaryAxisSizing = "fill";
    } else if (containerWidth - padding <= contentWidth * 1.05) {
      node.autoLayout.primaryAxisSizing = "hug";
    } else {
      node.autoLayout.primaryAxisSizing = "fixed";
    }

    // Counter axis
    const containerHeight = node.bbox.height;
    const contentHeight = childrenBBox.height;
    const counterPadding = node.autoLayout.padding.top + node.autoLayout.padding.bottom;

    if (containerHeight - counterPadding >= contentHeight * 0.95) {
      node.autoLayout.counterAxisSizing = "fill";
    } else if (containerHeight - counterPadding <= contentHeight * 1.05) {
      node.autoLayout.counterAxisSizing = "hug";
    } else {
      node.autoLayout.counterAxisSizing = "fixed";
    }
  } else if (primaryDir === "vertical") {
    const containerHeight = node.bbox.height;
    const contentHeight = childrenBBox.height;
    const padding = node.autoLayout.padding.top + node.autoLayout.padding.bottom;

    if (containerHeight - padding >= contentHeight * 0.95) {
      node.autoLayout.primaryAxisSizing = "fill";
    } else if (containerHeight - padding <= contentHeight * 1.05) {
      node.autoLayout.primaryAxisSizing = "hug";
    } else {
      node.autoLayout.primaryAxisSizing = "fixed";
    }

    // Counter axis
    const containerWidth = node.bbox.width;
    const contentWidth = childrenBBox.width;
    const counterPadding = node.autoLayout.padding.left + node.autoLayout.padding.right;

    if (containerWidth - counterPadding >= contentWidth * 0.95) {
      node.autoLayout.counterAxisSizing = "fill";
    } else if (containerWidth - counterPadding <= contentWidth * 1.05) {
      node.autoLayout.counterAxisSizing = "hug";
    } else {
      node.autoLayout.counterAxisSizing = "fixed";
    }
  } else {
    // Wrap: default to hug
    node.autoLayout.primaryAxisSizing = "hug";
    node.autoLayout.counterAxisSizing = "hug";
  }
}

function getChildrenBounds(children: LayoutNode[]): { x: number; y: number; width: number; height: number } {
  if (children.length === 0) return { x: 0, y: 0, width: 0, height: 0 };

  const minX = Math.min(...children.map(c => c.bbox.x));
  const minY = Math.min(...children.map(c => c.bbox.y));
  const maxX = Math.max(...children.map(c => c.bbox.x + c.bbox.width));
  const maxY = Math.max(...children.map(c => c.bbox.y + c.bbox.height));

  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

function refineAlignment(node: LayoutNode): void {
  for (const child of node.children) {
    refineAlignment(child);
  }

  if (!node.autoLayout || node.children.length === 0) return;

  // Check if alignment should be space-between
  if (node.children.length >= 3) {
    const dir = node.autoLayout.direction;
    if (dir === "horizontal" || dir === "vertical") {
      const positions = dir === "horizontal"
        ? node.children.map(c => c.bbox.x + c.bbox.width / 2)
        : node.children.map(c => c.bbox.y + c.bbox.height / 2);

      // Check for even distribution
      const sorted = [...positions].sort((a, b) => a - b);
      const gaps = [];
      for (let i = 1; i < sorted.length; i++) {
        gaps.push(sorted[i] - sorted[i - 1]);
      }

      const avgGap = gaps.reduce((a, b) => a + b, 0) / gaps.length;
      const gapVariance = gaps.reduce((sum, g) => sum + Math.pow(g - avgGap, 2), 0) / gaps.length;

      if (gapVariance < avgGap * 0.1 && avgGap > 0) {
        node.autoLayout.alignment = "space-between";
      }
    }
  }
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