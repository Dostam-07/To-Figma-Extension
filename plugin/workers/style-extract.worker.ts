// Style Extraction Worker
// Extracts colors, typography, spacing, shadows, and other design tokens from images

import type {
  StyleExtractTask,
  StyleExtractResult,
  ClassifiedElement,
  LayoutNode,
  DesignSystemTokens,
  ColorToken,
  TypographyToken,
  SpacingToken,
  RadiusToken,
  EffectToken,
  ComponentToken,
  ElementStyle,
  ImageAsset,
  FillStyle,
  GradientStyle,
  StrokeStyle,
  EffectStyle,
  TextStyle,
  ProgressMessage,
  ErrorMessage,
} from "../../shared/image-reconstruction";
  typography: TypographyToken[];
  spacing: SpacingToken[];
  radii: RadiusToken[];
  effects: EffectToken[];
  components: ComponentToken[];
}

interface ColorToken {
  id: string;
  name: string;
  value: { r: number; g: number; b: number; a: number };
  usage: "fill" | "stroke" | "text" | "background" | "border" | "shadow";
  confidence: number;
  elementIds: string[]; // which elements use this color
}

interface TypographyToken {
  id: string;
  name: string;
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  lineHeight: number;
  letterSpacing: number;
  textAlign: "left" | "center" | "right" | "justified";
  textColor: { r: number; g: number; b: number; a: number };
  confidence: number;
  elementIds: string[];
}

interface SpacingToken {
  id: string;
  name: string;
  value: number;
  usage: "padding" | "gap" | "margin" | "item-spacing";
  confidence: number;
  elementIds: string[];
}

interface RadiusToken {
  id: string;
  name: string;
  value: number;
  confidence: number;
  elementIds: string[];
}

interface EffectToken {
  id: string;
  name: string;
  type: "dropShadow" | "innerShadow" | "layerBlur" | "backgroundBlur";
  value: any; // effect parameters
  confidence: number;
  elementIds: string[];
}

interface ComponentToken {
  id: string;
  name: string;
  description: string;
  elementId: string; // reference to the representative element
  confidence: number;
}

interface ElementStyle {
  fills: FillStyle[];
  strokes: StrokeStyle[];
  effects: EffectStyle[];
  cornerRadius: number | { tl: number; tr: number; br: number; bl: number } | undefined;
  opacity: number;
  textStyle?: TextStyle | undefined;
}

interface FillStyle {
  type: "solid" | "gradient" | "image";
  color?: { r: number; g: number; b: number; a: number };
  gradient?: GradientStyle;
  imageAssetId?: string;
  scaleMode?: "fill" | "fit" | "crop" | "tile";
}

interface GradientStyle {
  type: "linear" | "radial" | "angular" | "diamond";
  stops: Array<{ position: number; color: { r: number; g: number; b: number; a: number } }>;
  angle?: number;
}

interface StrokeStyle {
  width: number;
  color: { r: number; g: number; b: number; a: number };
  alignment: "inside" | "outside" | "center";
}

interface EffectStyle {
  type: "dropShadow" | "innerShadow" | "layerBlur" | "backgroundBlur";
  color?: { r: number; g: number; b: number; a: number };
  offset?: { x: number; y: number };
  radius: number;
  spread?: number;
  visible: boolean;
}

interface TextStyle {
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  lineHeight: number;
  letterSpacing: number;
  textAlign: "left" | "center" | "right" | "justified";
  textColor: { r: number; g: number; b: number; a: number };
  paragraphSpacing?: number;
}

interface ImageAsset {
  id: string;
  elementId: string;
  mimeType: string;
  width: number;
  height: number;
  data: string; // base64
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

type WorkerMessage = StyleExtractTask;
type WorkerResponse = StyleExtractResult | ProgressMessage | ErrorMessage;

self.onmessage = async (event: MessageEvent<WorkerMessage>) => {
  const task = event.data;

  if (task.type !== "extract-styles") {
    postError(task.id, "Unknown task type");
    return;
  }

  const { imageData, elements, layoutTree, imageWidth, imageHeight } = task.payload;
  const { signal } = task.options;

  try {
    postProgress(task.id, { stage: "colors", percent: 10 });

    if (signal.aborted) throw new Error("Cancelled");

    // Convert image to analyzable format
    const { rgbData, grayscaleData } = await imageToAnalysisData(imageData, signal);

    postProgress(task.id, { stage: "colors", percent: 25 });

    if (signal.aborted) throw new Error("Cancelled");

    // Extract colors
    const colorTokens = extractColorTokens(elements, rgbData, imageWidth, imageHeight);

    postProgress(task.id, { stage: "typography", percent: 40 });

    if (signal.aborted) throw new Error("Cancelled");

    // Extract typography
    const typographyTokens = extractTypographyTokens(elements);

    postProgress(task.id, { stage: "spacing", percent: 55 });

    if (signal.aborted) throw new Error("Cancelled");

    // Extract spacing
    const spacingTokens = extractSpacingTokens(layoutTree, elements);

    postProgress(task.id, { stage: "radii", percent: 65 });

    if (signal.aborted) throw new Error("Cancelled");

    // Extract radii
    const radiusTokens = extractRadiusTokens(elements);

    postProgress(task.id, { stage: "effects", percent: 75 });

    if (signal.aborted) throw new Error("Cancelled");

    // Extract effects (shadows, blurs)
    const effectTokens = extractEffectTokens(elements, grayscaleData, imageWidth, imageHeight);

    postProgress(task.id, { stage: "components", percent: 85 });

    if (signal.aborted) throw new Error("Cancelled");

    // Extract component tokens
    const componentTokens = extractComponentTokens(elements, layoutTree);

    postProgress(task.id, { stage: "element-styles", percent: 90 });

    if (signal.aborted) throw new Error("Cancelled");

    // Build element styles map
    const elementStyles = buildElementStyles(
      elements,
      layoutTree,
      colorTokens,
      typographyTokens,
      spacingTokens,
      radiusTokens,
      effectTokens,
      rgbData,
      imageWidth,
      imageHeight
    );

    postProgress(task.id, { stage: "assets", percent: 95 });

    if (signal.aborted) throw new Error("Cancelled");

    // Extract image assets
    const assets = await extractImageAssets(elements, imageData, rgbData, imageWidth, imageHeight);

    postProgress(task.id, { stage: "complete", percent: 100 });

    const designSystem: DesignSystemTokens = {
      colors: colorTokens,
      typography: typographyTokens,
      spacing: spacingTokens,
      radii: radiusTokens,
      effects: effectTokens,
      components: componentTokens,
    };

    const result: StyleExtractResult = {
      id: task.id,
      type: "result",
      result: {
        designSystem,
        elementStyles,
        assets,
      },
    };

    self.postMessage(result);

  } catch (error) {
    postError(task.id, error instanceof Error ? error.message : String(error));
  }
};

async function imageToAnalysisData(
  imageData: ImageBitmap,
  signal: AbortSignal
): Promise<{ rgbData: Uint8Array; grayscaleData: Uint8Array }> {
  const width = imageData.width;
  const height = imageData.height;

  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(imageData, 0, 0);

  const imageData_rgba = ctx.getImageData(0, 0, width, height);
  const rgbData = new Uint8Array(width * height * 3);
  const grayscaleData = new Uint8Array(width * height);

  const src = imageData_rgba.data;
  for (let i = 0, j = 0, k = 0; i < src.length; i += 4, j += 3, k++) {
    const r = src[i];
    const g = src[i + 1];
    const b = src[i + 2];
    const a = src[i + 3];

    // Premultiply alpha for accurate color analysis
    const alpha = a / 255;
    rgbData[j] = Math.round(r * alpha);
    rgbData[j + 1] = Math.round(g * alpha);
    rgbData[j + 2] = Math.round(b * alpha);

    // Grayscale (luminance)
    grayscaleData[k] = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
  }

  return { rgbData, grayscaleData };
}

function extractColorTokens(
  elements: ClassifiedElement[],
  rgbData: Uint8Array,
  width: number,
  height: number
): ColorToken[] {
  const colorSamples: Array<{
    color: { r: number; g: number; b: number; a: number };
    usage: ColorToken["usage"];
    elementId: string;
    confidence: number;
  }> = [];

  // Sample colors from each element
  for (const el of elements) {
    const { bbox, type, properties } = el;

    // Get element's visual properties
    const elementColors = sampleElementColors(el, rgbData, width, height);

    for (const sample of elementColors) {
      colorSamples.push({
        color: sample.color,
        usage: sample.usage,
        elementId: el.id,
        confidence: el.confidence * sample.confidence,
      });
    }
  }

  // Cluster similar colors
  const clusters = clusterColors(colorSamples);

  // Create tokens from clusters
  const tokens: ColorToken[] = [];
  for (let i = 0; i < clusters.length; i++) {
    const cluster = clusters[i];
    const avgColor = averageColor(cluster.map(s => s.color));
    const usages = [...new Set(cluster.map(s => s.usage))];
    const elementIds = [...new Set(cluster.map(s => s.elementId))];
    const avgConfidence = cluster.reduce((sum, s) => sum + s.confidence, 0) / cluster.length;

    // Generate semantic name
    const name = generateColorName(avgColor, usages[0], i);

    tokens.push({
      id: `color-${i}`,
      name,
      value: avgColor,
      usage: usages[0],
      confidence: avgConfidence,
      elementIds,
    });
  }

  return tokens;
}

function sampleElementColors(
  el: ClassifiedElement,
  rgbData: Uint8Array,
  width: number,
  height: number
): Array<{ color: { r: number; g: number; b: number; a: number }; usage: ColorToken["usage"]; confidence: number }> {
  const { bbox, type, properties } = el;
  const results: Array<{ color: { r: number; g: number; b: number; a: number }; usage: ColorToken["usage"]; confidence: number }> = [];

  // Sample points within the element
  const samples: Array<{ x: number; y: number; usage: ColorToken["usage"] }> = [];

  // Interior samples (fill)
  const stepX = Math.max(1, Math.floor(bbox.width / 5));
  const stepY = Math.max(1, Math.floor(bbox.height / 5));
  for (let y = bbox.y + stepY; y < bbox.y + bbox.height - stepY; y += stepY) {
    for (let x = bbox.x + stepX; x < bbox.x + bbox.width - stepX; x += stepX) {
      samples.push({ x, y, usage: "fill" });
    }
  }

  // Border samples
  if (properties.hasBorder) {
    for (let x = bbox.x; x < bbox.x + bbox.width; x += Math.max(1, Math.floor(bbox.width / 10))) {
      samples.push({ x, y: bbox.y, usage: "border" });
      samples.push({ x, y: bbox.y + bbox.height - 1, usage: "border" });
    }
    for (let y = bbox.y; y < bbox.y + bbox.height; y += Math.max(1, Math.floor(bbox.height / 10))) {
      samples.push({ x: bbox.x, y, usage: "border" });
      samples.push({ x: bbox.x + bbox.width - 1, y, usage: "border" });
    }
  }

  // Text color samples (if text element)
  if (type === "text-block" || type === "heading" || type === "paragraph" || type === "button") {
    for (let y = bbox.y; y < bbox.y + bbox.height; y += Math.max(1, Math.floor(bbox.height / 5))) {
      for (let x = bbox.x; x < bbox.x + bbox.width; x += Math.max(1, Math.floor(bbox.width / 10))) {
        samples.push({ x, y, usage: "text" });
      }
    }
  }

  // Sample colors at each point
  for (const sample of samples) {
    if (sample.x < 0 || sample.x >= width || sample.y < 0 || sample.y >= height) continue;
    const idx = (sample.y * width + sample.x) * 3;
    if (idx + 2 >= rgbData.length) continue;

    results.push({
      color: {
        r: rgbData[idx],
        g: rgbData[idx + 1],
        b: rgbData[idx + 2],
        a: 1,
      },
      usage: sample.usage,
      confidence: 0.8,
    });
  }

  return results;
}

function clusterColors(
  samples: Array<{
    color: { r: number; g: number; b: number; a: number };
    usage: ColorToken["usage"];
    elementId: string;
    confidence: number;
  }>
): Array<Array<{
  color: { r: number; g: number; b: number; a: number };
  usage: ColorToken["usage"];
  elementId: string;
  confidence: number;
}>> {
  // Simple clustering by color distance
  const clusters: typeof samples = [];
  const used = new Set<number>();

  for (let i = 0; i < samples.length; i++) {
    if (used.has(i)) continue;

    const cluster = [samples[i]];
    used.add(i);

    for (let j = i + 1; j < samples.length; j++) {
      if (used.has(j)) continue;

      const dist = colorDistance(samples[i].color, samples[j].color);
      if (dist < 30) { // Threshold for similar colors
        cluster.push(samples[j]);
        used.add(j);
      }
    }

    clusters.push(cluster);
  }

  return clusters;
}

function colorDistance(
  a: { r: number; g: number; b: number; a: number },
  b: { r: number; g: number; b: number; a: number }
): number {
  return Math.sqrt(
    Math.pow(a.r - b.r, 2) +
    Math.pow(a.g - b.g, 2) +
    Math.pow(a.b - b.b, 2)
  );
}

function averageColor(
  colors: Array<{ r: number; g: number; b: number; a: number }>
): { r: number; g: number; b: number; a: number } {
  if (colors.length === 0) return { r: 128, g: 128, b: 128, a: 1 };

  const sum = colors.reduce(
    (acc, c) => ({
      r: acc.r + c.r,
      g: acc.g + c.g,
      b: acc.b + c.b,
      a: acc.a + c.a,
    }),
    { r: 0, g: 0, b: 0, a: 0 }
  );

  return {
    r: Math.round(sum.r / colors.length),
    g: Math.round(sum.g / colors.length),
    b: Math.round(sum.b / colors.length),
    a: Math.round(sum.a / colors.length),
  };
}

function generateColorName(
  color: { r: number; g: number; b: number; a: number },
  usage: ColorToken["usage"],
  index: number
): string {
  // Simple heuristic naming
  const { r, g, b } = color;
  const isDark = (r * 0.299 + g * 0.587 + b * 0.114) < 128;
  const isGray = Math.abs(r - g) < 15 && Math.abs(g - b) < 15 && Math.abs(r - b) < 15;

  if (isGray) {
    const lightness = Math.round((r + g + b) / 3 / 255 * 100);
    return `${usage}/${isDark ? "dark" : "light"}/${lightness}`;
  }

  // Dominant hue
  let hueName = "color";
  if (r > g && r > b) hueName = "red";
  else if (g > r && g > b) hueName = "green";
  else if (b > r && b > g) hueName = "blue";
  else if (r > 200 && g > 200 && b < 100) hueName = "yellow";
  else if (r > 200 && g < 100 && b > 200) hueName = "purple";
  else if (r < 100 && g > 200 && b > 200) hueName = "cyan";

  return `${usage}/${hueName}/${index + 1}`;
}

function extractTypographyTokens(elements: ClassifiedElement[]): TypographyToken[] {
  const textElements = elements.filter(el =>
    el.type === "text-block" || el.type === "heading" || el.type === "paragraph" ||
    el.type === "button" || el.type === "input" || el.type === "badge" ||
    el.type === "tab" || el.type === "heading"
  );

  const styleGroups = new Map<string, {
    elements: ClassifiedElement[];
    fontFamily: string;
    fontSize: number;
    fontWeight: number;
    lineHeight: number;
    letterSpacing: number;
    textAlign: "left" | "center" | "right" | "justified";
    textColor: { r: number; g: number; b: number; a: number };
  }>();

  for (const el of textElements) {
    const fontEstimate = el.properties.textLines?.[0]?.fontEstimate;
    if (!fontEstimate) continue;

    const key = `${fontEstimate.fontFamily}-${fontEstimate.fontSize}-${fontEstimate.fontWeight}-${Math.round(fontEstimate.lineHeight)}`;

    if (!styleGroups.has(key)) {
      styleGroups.set(key, {
        elements: [],
        fontFamily: fontEstimate.fontFamily,
        fontSize: fontEstimate.fontSize,
        fontWeight: fontEstimate.fontWeight,
        lineHeight: fontEstimate.lineHeight,
        letterSpacing: fontEstimate.letterSpacing,
        textAlign: "left",
        textColor: { r: 0, g: 0, b: 0, a: 1 },
      });
    }

    styleGroups.get(key)!.elements.push(el);
  }

  const tokens: TypographyToken[] = [];
  let index = 0;
  for (const [, group] of styleGroups) {
    const elementIds = group.elements.map(e => e.id);
    const avgConfidence = group.elements.reduce((sum, e) => sum + e.confidence, 0) / group.elements.length;

    // Determine semantic name
    let name = `text/${index + 1}`;
    if (group.fontSize >= 24 && group.fontWeight >= 600) name = "heading/large";
    else if (group.fontSize >= 18 && group.fontWeight >= 600) name = "heading/medium";
    else if (group.fontSize >= 14 && group.fontWeight >= 600) name = "heading/small";
    else if (group.fontSize >= 16) name = "body/large";
    else if (group.fontSize >= 13) name = "body/medium";
    else name = "body/small";

    if (group.fontEstimate?.isMonospace) name = `code/${name}`;

    tokens.push({
      id: `typography-${index}`,
      name,
      fontFamily: group.fontFamily,
      fontSize: group.fontSize,
      fontWeight: group.fontWeight,
      lineHeight: group.lineHeight,
      letterSpacing: group.letterSpacing,
      textAlign: group.textAlign,
      textColor: group.textColor,
      confidence: avgConfidence,
      elementIds,
    });
    index++;
  }

  return tokens;
}

function extractSpacingTokens(
  layoutTree: LayoutNode,
  elements: ClassifiedElement[]
): SpacingToken[] {
  const spacings: Array<{ value: number; usage: SpacingToken["usage"]; elementIds: string[]; confidence: number }> = [];

  // Extract from Auto Layout configs
  function traverse(node: LayoutNode) {
    if (node.autoLayout) {
      const { padding, itemSpacing, counterAxisSpacing } = node.autoLayout;
      const elementIds = getElementIdsFromSubtree(node);

      if (padding.top > 0 || padding.right > 0 || padding.bottom > 0 || padding.left > 0) {
        const avgPadding = (padding.top + padding.right + padding.bottom + padding.left) / 4;
        spacings.push({
          value: Math.round(avgPadding),
          usage: "padding",
          elementIds,
          confidence: 0.8,
        });
      }

      if (itemSpacing > 0) {
        spacings.push({
          value: Math.round(itemSpacing),
          usage: "gap",
          elementIds,
          confidence: 0.85,
        });
      }

      if (counterAxisSpacing && counterAxisSpacing > 0) {
        spacings.push({
          value: Math.round(counterAxisSpacing),
          usage: "item-spacing",
          elementIds,
          confidence: 0.7,
        });
      }
    }

    for (const child of node.children) {
      traverse(child);
    }
  }

  traverse(layoutTree);

  // Also extract from element positions
  for (const el of elements) {
    // Check spacing to siblings
    // (This would require more context about siblings)
  }

  // Cluster similar spacing values
  const clusters = clusterNumbers(
    spacings.map(s => s.value),
    4 // tolerance
  );

  const tokens: SpacingToken[] = [];
  for (let i = 0; i < clusters.length; i++) {
    const cluster = clusters[i];
    const avgValue = Math.round(cluster.reduce((a, b) => a + b, 0) / cluster.length);

    // Find associated element IDs
    const relatedSpacings = spacings.filter(s =>
      cluster.some(c => Math.abs(c - s.value) <= 4)
    );
    const elementIds = [...new Set(relatedSpacings.flatMap(s => s.elementIds))];
    const usages = [...new Set(relatedSpacings.map(s => s.usage))];
    const avgConfidence = relatedSpacings.reduce((sum, s) => sum + s.confidence, 0) / relatedSpacings.length;

    let name = `spacing/${avgValue}`;
    if (avgValue <= 4) name = "spacing/xs";
    else if (avgValue <= 8) name = "spacing/sm";
    else if (avgValue <= 16) name = "spacing/md";
    else if (avgValue <= 24) name = "spacing/lg";
    else if (avgValue <= 32) name = "spacing/xl";
    else name = "spacing/2xl";

    tokens.push({
      id: `spacing-${i}`,
      name,
      value: avgValue,
      usage: usages[0],
      confidence: avgConfidence,
      elementIds,
    });
  }

  return tokens;
}

function clusterNumbers(values: number[], tolerance: number): number[][] {
  const sorted = [...values].sort((a, b) => a - b);
  const clusters: number[][] = [];
  let currentCluster: number[] = [];

  for (const val of sorted) {
    if (currentCluster.length === 0) {
      currentCluster = [val];
    } else if (val - currentCluster[currentCluster.length - 1] <= tolerance) {
      currentCluster.push(val);
    } else {
      clusters.push(currentCluster);
      currentCluster = [val];
    }
  }

  if (currentCluster.length > 0) clusters.push(currentCluster);
  return clusters;
}

function extractRadiusTokens(elements: ClassifiedElement[]): RadiusToken[] {
  const radii: Array<{ value: number; elementIds: string[]; confidence: number }> = [];

  for (const el of elements) {
    const cornerRadius = el.properties.cornerRadius;
    if (cornerRadius && typeof cornerRadius === "number" && cornerRadius > 0) {
      radii.push({
        value: Math.round(cornerRadius),
        elementIds: [el.id],
        confidence: el.confidence * 0.8,
      });
    }
  }

  // Cluster
  const clusters = clusterNumbers(
    radii.map(r => r.value),
    2
  );

  const tokens: RadiusToken[] = [];
  for (let i = 0; i < clusters.length; i++) {
    const cluster = clusters[i];
    const avgValue = Math.round(cluster.reduce((a, b) => a + b, 0) / cluster.length);

    const related = radii.filter(r => cluster.some(c => Math.abs(c - r.value) <= 2));
    const elementIds = [...new Set(related.flatMap(r => r.elementIds))];
    const avgConfidence = related.reduce((sum, r) => sum + r.confidence, 0) / related.length;

    let name = `radius/${avgValue}`;
    if (avgValue <= 2) name = "radius/none";
    else if (avgValue <= 4) name = "radius/xs";
    else if (avgValue <= 8) name = "radius/sm";
    else if (avgValue <= 12) name = "radius/md";
    else if (avgValue <= 16) name = "radius/lg";
    else if (avgValue <= 24) name = "radius/xl";
    else name = "radius/full";

    tokens.push({
      id: `radius-${i}`,
      name,
      value: avgValue,
      confidence: avgConfidence,
      elementIds,
    });
  }

  return tokens;
}

function extractEffectTokens(
  elements: ClassifiedElement[],
  grayscaleData: Uint8Array,
  width: number,
  height: number
): EffectToken[] {
  const effects: Array<{
    type: EffectToken["type"];
    value: any;
    elementId: string;
    confidence: number;
  }> = [];

  for (const el of elements) {
    if (el.properties.hasShadow) {
      effects.push({
        type: "dropShadow",
        value: {
          offset: el.properties.shadowOffset || { x: 0, y: 4 },
          radius: el.properties.shadowBlur || 8,
          color: { r: 0, g: 0, b: 0, a: 0.15 },
        },
        elementId: el.id,
        confidence: el.confidence * 0.7,
      });
    }
  }

  // Cluster similar effects
  const tokens: EffectToken[] = [];
  for (let i = 0; i < effects.length; i++) {
    const effect = effects[i];
    tokens.push({
      id: `effect-${i}`,
      name: `shadow/${effect.value.offset.x}/${effect.value.offset.y}/${effect.value.radius}`,
      type: effect.type,
      value: effect.value,
      confidence: effect.confidence,
      elementIds: [effect.elementId],
    });
  }

  return tokens;
}

function extractComponentTokens(
  elements: ClassifiedElement[],
  layoutTree: LayoutNode
): ComponentToken[] {
  const tokens: ComponentToken[] = [];

  // Find repeated component patterns
  const componentTypes = ["button", "card", "badge", "input", "avatar", "icon", "tab"];

  for (const type of componentTypes) {
    const instances = elements.filter(el => el.type === type);
    if (instances.length < 2) continue;

    // Check if they share similar structure/style
    const representative = instances[0];
    const similar = instances.filter(el =>
      el.type === type &&
      Math.abs(el.bbox.width - representative.bbox.width) < representative.bbox.width * 0.3 &&
      Math.abs(el.bbox.height - representative.bbox.height) < representative.bbox.height * 0.3
    );

    if (similar.length >= 2) {
      tokens.push({
        id: `component-${type}`,
        name: type.charAt(0).toUpperCase() + type.slice(1),
        description: `${similar.length} similar ${type} instances detected`,
        elementId: representative.id,
        confidence: 0.7,
      });
    }
  }

  return tokens;
}

function buildElementStyles(
  elements: ClassifiedElement[],
  layoutTree: LayoutNode,
  colorTokens: ColorToken[],
  typographyTokens: TypographyToken[],
  spacingTokens: SpacingToken[],
  radiusTokens: RadiusToken[],
  effectTokens: EffectToken[],
  rgbData: Uint8Array,
  width: number,
  height: number
): Map<string, ElementStyle> {
  const styles = new Map<string, ElementStyle>();

  for (const el of elements) {
    const style: ElementStyle = {
      fills: [],
      strokes: [],
      effects: [],
      cornerRadius: undefined,
      opacity: 1,
    };

    // Fills - find matching color token
    const fillColor = findMatchingColorToken(el, "fill", colorTokens);
    if (fillColor) {
      style.fills.push({
        type: "solid",
        color: fillColor.value,
      });
    }

    // Strokes
    const strokeColor = findMatchingColorToken(el, "border", colorTokens);
    if (strokeColor && el.properties.hasBorder) {
      style.strokes.push({
        width: el.properties.borderWidth || 1,
        color: strokeColor.value,
        alignment: "inside",
      });
    }

    // Effects
    const effectToken = effectTokens.find(et => et.elementIds.includes(el.id));
    if (effectToken) {
      style.effects.push({
        type: effectToken.type,
        color: effectToken.value.color,
        offset: effectToken.value.offset,
        radius: effectToken.value.radius,
        spread: effectToken.value.spread,
        visible: true,
      });
    }

    // Corner radius
    const radiusToken = radiusTokens.find(rt => rt.elementIds.includes(el.id));
    if (radiusToken) {
      style.cornerRadius = radiusToken.value;
    } else if (el.properties.cornerRadius) {
      style.cornerRadius = el.properties.cornerRadius;
    }

    // Text style
    if (el.type === "text-block" || el.type === "heading" || el.type === "paragraph") {
      const typographyToken = typographyTokens.find(tt => tt.elementIds.includes(el.id));
      if (typographyToken) {
        style.textStyle = {
          fontFamily: typographyToken.fontFamily,
          fontSize: typographyToken.fontSize,
          fontWeight: typographyToken.fontWeight,
          lineHeight: typographyToken.lineHeight,
          letterSpacing: typographyToken.letterSpacing,
          textAlign: typographyToken.textAlign,
          textColor: typographyToken.textColor,
        };
      }
    }

    // Button text style
    if (el.type === "button" && el.properties.textLines) {
      const typographyToken = typographyTokens.find(tt => tt.elementIds.includes(el.id));
      if (typographyToken) {
        style.textStyle = {
          fontFamily: typographyToken.fontFamily,
          fontSize: typographyToken.fontSize,
          fontWeight: typographyToken.fontWeight,
          lineHeight: typographyToken.lineHeight,
          letterSpacing: typographyToken.letterSpacing,
          textAlign: "center",
          textColor: typographyToken.textColor,
        };
      }
    }

    styles.set(el.id, style);
  }

  return styles;
}

function findMatchingColorToken(
  el: ClassifiedElement,
  usage: ColorToken["usage"],
  tokens: ColorToken[]
): ColorToken | undefined {
  const candidates = tokens.filter(t => t.usage === usage && t.elementIds.includes(el.id));
  if (candidates.length === 0) return undefined;

  // Return highest confidence
  return candidates.reduce((best, current) =>
    current.confidence > best.confidence ? current : best
  );
}

async function extractImageAssets(
  elements: ClassifiedElement[],
  imageData: ImageBitmap,
  rgbData: Uint8Array,
  width: number,
  height: number
): Promise<ImageAsset[]> {
  const assets: ImageAsset[] = [];

  for (const el of elements) {
    if (el.type !== "image" && !el.properties.isPhotographic) continue;

    const { bbox } = el;

    // Crop the image region
    const canvas = new OffscreenCanvas(bbox.width, bbox.height);
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(
      imageData,
      bbox.x, bbox.y, bbox.width, bbox.height,
      0, 0, bbox.width, bbox.height
    );

    const blob = await canvas.convertToBlob({ type: "image/png" });
    const arrayBuffer = await blob.arrayBuffer();
    const base64 = arrayBufferToBase64(arrayBuffer);

    assets.push({
      id: `asset-${el.id}`,
      elementId: el.id,
      mimeType: "image/png",
      width: bbox.width,
      height: bbox.height,
      data: base64,
    });
  }

  return assets;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunkSize = 8192;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function getElementIdsFromSubtree(node: LayoutNode): string[] {
  const ids: string[] = [];
  if (node.elementId) ids.push(node.elementId);
  for (const child of node.children) {
    ids.push(...getElementIdsFromSubtree(child));
  }
  return ids;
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