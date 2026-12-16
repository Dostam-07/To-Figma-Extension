// Plan Assembly Worker
// Assembles the final reconstruction plan from all pipeline stages

import type {
  PlanAssembleTask,
  PlanAssembleResult,
  PreprocessResult,
  OCRResult,
  TextLine,
  TextWord,
  FontEstimate,
  RegionDetectResult,
  VisualRegion,
  ClassifyResult,
  ClassifiedElement,
  LayoutInferResult,
  LayoutNode,
  StyleExtractResult,
  DesignSystemTokens,
  ColorToken,
  TypographyToken,
  SpacingToken,
  RadiusToken,
  EffectToken,
  ComponentToken,
  ElementStyle,
  ImageAsset,
  ReconstructionPlan,
  PlanNode,
  PlanAsset,
  PlanDesignSystem,
  PlanColorToken,
  PlanTypographyToken,
  PlanSpacingToken,
  PlanRadiusToken,
  PlanEffectToken,
  PlanComponentToken,
  PlanFill,
  PlanStroke,
  PlanEffect,
  PlanTextStyle,
  ProgressMessage,
  ErrorMessage,
} from "../../shared/image-reconstruction";
  text: string;
  bbox: { x: number; y: number; width: number; height: number };
  confidence: number;
  lineIndex: number;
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

interface RegionDetectResult {
  regions: VisualRegion[];
}

interface VisualRegion {
  id: string;
  bbox: { x: number; y: number; width: number; height: number };
  type: string;
  confidence: number;
  children: VisualRegion[];
  properties: any;
}

interface ClassifyResult {
  elements: ClassifiedElement[];
}

interface ClassifiedElement {
  id: string;
  regionId: string;
  type: string;
  confidence: number;
  bbox: { x: number; y: number; width: number; height: number };
  properties: any;
}

interface LayoutInferResult {
  layoutTree: LayoutNode;
}

interface LayoutNode {
  id: string;
  elementId: string;
  type: string;
  name: string;
  bbox: { x: number; y: number; width: number; height: number };
  autoLayout?: any;
  styleRefs?: any;
  textContent?: string;
  textStyleRef?: string;
  componentId?: string;
  children: LayoutNode[];
  confidence: number;
  warnings?: string[];
}

interface StyleExtractResult {
  designSystem: DesignSystemTokens;
  elementStyles: Map<string, ElementStyle>;
  assets: ImageAsset[];
}

interface DesignSystemTokens {
  colors: ColorToken[];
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
  usage: string;
  confidence: number;
  elementIds: string[];
}

interface TypographyToken {
  id: string;
  name: string;
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  lineHeight: number;
  letterSpacing: number;
  textAlign: string;
  textColor: { r: number; g: number; b: number; a: number };
  confidence: number;
  elementIds: string[];
}

interface SpacingToken {
  id: string;
  name: string;
  value: number;
  usage: string;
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
  type: string;
  value: any;
  confidence: number;
  elementIds: string[];
}

interface ComponentToken {
  id: string;
  name: string;
  description: string;
  elementId: string;
  confidence: number;
}

interface ElementStyle {
  fills: any[];
  strokes: any[];
  effects: any[];
  cornerRadius: any;
  opacity: number;
  textStyle?: any;
}

interface ImageAsset {
  id: string;
  elementId: string;
  mimeType: string;
  width: number;
  height: number;
  data: string;
}

interface ReconstructionPlan {
  version: 1;
  metadata: {
    sourceWidth: number;
    sourceHeight: number;
    processingTimeMs: number;
    mode: "smart-auto-layout" | "visual-fidelity" | "design-system-only";
    warnings: string[];
  };
  nodes: PlanNode[];
  assets: PlanAsset[];
  designSystem?: PlanDesignSystem;
  confidence: {
    overall: number;
    textRecognition: number;
    layoutInference: number;
    componentDetection: number;
    styleExtraction: number;
  };
}

interface PlanNode {
  id: string;
  type: "frame" | "text" | "rectangle" | "ellipse" | "vector" | "component";
  name: string;
  bounds: { x: number; y: number; width: number; height: number };
  autoLayout?: {
    direction: "horizontal" | "vertical" | "wrap";
    padding: { top: number; right: number; bottom: number; left: number };
    itemSpacing: number;
    counterAxisSpacing?: number;
    alignment: "start" | "center" | "end" | "space-between";
    primaryAxisSizing: "fixed" | "hug" | "fill";
    counterAxisSizing: "fixed" | "hug" | "fill";
  };
  fills?: PlanFill[];
  strokes?: PlanStroke[];
  effects?: PlanEffect[];
  cornerRadius?: number | { tl: number; tr: number; br: number; bl: number };
  opacity?: number;
  textContent?: string;
  textStyle?: PlanTextStyle;
  componentId?: string;
  children: PlanNode[];
  confidence: number;
  source: "ocr" | "detection" | "inference" | "asset";
  warnings?: string[];
}

interface PlanAsset {
  id: string;
  type: "image" | "vector";
  mimeType: string;
  width: number;
  height: number;
  data: string;
}

interface PlanFill {
  type: "solid" | "gradient" | "image";
  color?: { r: number; g: number; b: number; a: number };
  gradient?: any;
  imageAssetId?: string;
  scaleMode?: "fill" | "fit" | "crop" | "tile";
}

interface PlanStroke {
  width: number;
  color: { r: number; g: number; b: number; a: number };
  alignment: "inside" | "outside" | "center";
}

interface PlanEffect {
  type: "dropShadow" | "innerShadow" | "layerBlur" | "backgroundBlur";
  color?: { r: number; g: number; b: number; a: number };
  offset?: { x: number; y: number };
  radius?: number;
  spread?: number;
  visible?: boolean;
}

interface PlanTextStyle {
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  lineHeight: number;
  letterSpacing: number;
  textAlign: "left" | "center" | "right" | "justified";
  textColor: { r: number; g: number; b: number; a: number };
  paragraphSpacing?: number;
}

interface PlanDesignSystem {
  colors: PlanColorToken[];
  typography: PlanTypographyToken[];
  spacing: PlanSpacingToken[];
  radii: PlanRadiusToken[];
  effects: PlanEffectToken[];
  components: PlanComponentToken[];
}

interface PlanColorToken {
  name: string;
  value: { r: number; g: number; b: number; a: number };
  usage: string;
  confidence: number;
}

interface PlanTypographyToken {
  name: string;
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  lineHeight: number;
  letterSpacing: number;
  confidence: number;
}

interface PlanSpacingToken {
  name: string;
  value: number;
  usage: string;
  confidence: number;
}

interface PlanRadiusToken {
  name: string;
  value: number;
  confidence: number;
}

interface PlanEffectToken {
  name: string;
  effect: PlanEffect;
  confidence: number;
}

interface PlanComponentToken {
  name: string;
  nodeId: string;
  description: string;
  confidence: number;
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

type WorkerMessage = PlanAssembleTask;
type WorkerResponse = PlanAssembleResult | ProgressMessage | ErrorMessage;

self.onmessage = async (event: MessageEvent<WorkerMessage>) => {
  const task = event.data;

  if (task.type !== "assemble-plan") {
    postError(task.id, "Unknown task type");
    return;
  }

  const {
    preprocess,
    ocr,
    regions,
    classification,
    layout,
    styles,
    mode,
    imageWidth,
    imageHeight,
  } = task.payload;
  const { signal } = task.options;

  const startTime = Date.now();

  try {
    postProgress(task.id, { stage: "merge", percent: 10 });

    if (signal.aborted) throw new Error("Cancelled");

    // Merge layout tree with element styles and classification
    const planNodes = convertLayoutTreeToPlanNodes(
      layout.layoutTree,
      classification.elements,
      styles.elementStyles,
      styles.assets,
      mode
    );

    postProgress(task.id, { stage: "design-system", percent: 40 });

    if (signal.aborted) throw new Error("Cancelled");

    // Convert design system tokens
    const planDesignSystem = convertDesignSystem(styles.designSystem);

    postProgress(task.id, { stage: "assets", percent: 60 });

    if (signal.aborted) throw new Error("Cancelled");

    // Convert assets
    const planAssets = convertAssets(styles.assets);

    postProgress(task.id, { stage: "confidence", percent: 80 });

    if (signal.aborted) throw new Error("Cancelled");

    // Calculate overall confidence
    const confidence = calculateOverallConfidence(
      ocr,
      classification,
      layout,
      styles
    );

    // Collect warnings
    const warnings = collectWarnings(
      ocr,
      classification,
      layout,
      styles,
      mode
    );

    postProgress(task.id, { stage: "complete", percent: 100 });

    const plan: ReconstructionPlan = {
      version: 1,
      metadata: {
        sourceWidth: imageWidth,
        sourceHeight: imageHeight,
        processingTimeMs: Date.now() - startTime,
        mode,
        warnings,
      },
      nodes: planNodes,
      assets: planAssets,
      designSystem: planDesignSystem,
      confidence,
    };

    const result: PlanAssembleResult = {
      id: task.id,
      type: "result",
      result: plan,
    };

    self.postMessage(result);

  } catch (error) {
    postError(task.id, error instanceof Error ? error.message : String(error));
  }
};

function convertLayoutTreeToPlanNodes(
  layoutTree: LayoutNode,
  elements: ClassifiedElement[],
  elementStyles: Map<string, ElementStyle>,
  assets: ImageAsset[],
  mode: "smart-auto-layout" | "visual-fidelity" | "design-system-only"
): PlanNode[] {
  const elementMap = new Map(elements.map(e => [e.id, e]));
  const assetMap = new Map(assets.map(a => [a.elementId, a]));

  function convertNode(node: LayoutNode): PlanNode {
    const element = elementMap.get(node.elementId);
    const style = element ? elementStyles.get(element.id) : undefined;
    const asset = element ? assetMap.get(element.id) : undefined;

    const planNode: PlanNode = {
      id: node.id,
      type: node.type,
      name: node.name,
      bounds: { ...node.bbox },
      children: [],
      confidence: node.confidence,
      source: getSourceType(element),
      warnings: node.warnings,
    };

    // Auto Layout
    if (node.autoLayout && mode !== "visual-fidelity" && mode !== "design-system-only") {
      planNode.autoLayout = {
        direction: node.autoLayout.direction,
        padding: node.autoLayout.padding,
        itemSpacing: node.autoLayout.itemSpacing,
        counterAxisSpacing: node.autoLayout.counterAxisSpacing,
        alignment: node.autoLayout.alignment,
        primaryAxisSizing: node.autoLayout.primaryAxisSizing,
        counterAxisSizing: node.autoLayout.counterAxisSizing,
      };
    }

    // Styles
    if (style) {
      planNode.fills = convertFills(style.fills, asset);
      planNode.strokes = convertStrokes(style.strokes);
      planNode.effects = convertEffects(style.effects);
      planNode.cornerRadius = style.cornerRadius;
      planNode.opacity = style.opacity;
    }

    // Text content
    if (element && (element.type === "text-block" || element.type === "heading" || element.type === "paragraph")) {
      planNode.textContent = element.properties.textContent;
      if (style?.textStyle) {
        planNode.textStyle = convertTextStyle(style.textStyle);
      }
    }

    // Button text
    if (element && element.type === "button" && element.properties.textLines) {
      planNode.textContent = element.properties.textContent;
      if (style?.textStyle) {
        planNode.textStyle = {
          ...convertTextStyle(style.textStyle),
          textAlign: "center",
        };
      }
    }

    // Component reference
    if (element && ["button", "card", "badge", "input", "avatar", "icon", "tab"].includes(element.type)) {
      planNode.componentId = `component-${element.type}-${element.id}`;
    }

    // Children
    for (const child of node.children) {
      planNode.children.push(convertNode(child));
    }

    return planNode;
  }

  // Handle multiple roots
  if (layoutTree.id === "screen") {
    return layoutTree.children.map(convertNode);
  }

  return [convertNode(layoutTree)];
}

function getSourceType(element: ClassifiedElement | undefined): PlanNode["source"] {
  if (!element) return "inference";
  if (element.type === "text-block" || element.type === "heading" || element.type === "paragraph") return "ocr";
  if (element.type === "image") return "asset";
  return "detection";
}

function convertFills(fills: ElementStyle["fills"], asset: ImageAsset | undefined): PlanFill[] {
  return fills.map(fill => {
    if (fill.type === "image" && asset) {
      return {
        type: "image",
        imageAssetId: asset.id,
        scaleMode: fill.scaleMode || "fill",
      };
    }
    if (fill.type === "gradient" && fill.gradient) {
      return {
        type: "gradient",
        gradient: fill.gradient,
      };
    }
    return {
      type: "solid",
      color: fill.color,
    };
  });
}

function convertStrokes(strokes: ElementStyle["strokes"]): PlanStroke[] {
  return strokes.map(stroke => ({
    width: stroke.width,
    color: stroke.color,
    alignment: stroke.alignment,
  }));
}

function convertEffects(effects: ElementStyle["effects"]): PlanEffect[] {
  return effects.map(effect => ({
    type: effect.type,
    color: effect.color,
    offset: effect.offset,
    radius: effect.radius,
    spread: effect.spread,
    visible: effect.visible,
  }));
}

function convertTextStyle(textStyle: ElementStyle["textStyle"]): PlanTextStyle {
  return {
    fontFamily: textStyle.fontFamily,
    fontSize: textStyle.fontSize,
    fontWeight: textStyle.fontWeight,
    lineHeight: textStyle.lineHeight,
    letterSpacing: textStyle.letterSpacing,
    textAlign: textStyle.textAlign,
    textColor: textStyle.textColor,
    paragraphSpacing: textStyle.paragraphSpacing,
  };
}

function convertDesignSystem(designSystem: DesignSystemTokens): PlanDesignSystem {
  return {
    colors: designSystem.colors.map(c => ({
      name: c.name,
      value: c.value,
      usage: c.usage,
      confidence: c.confidence,
    })),
    typography: designSystem.typography.map(t => ({
      name: t.name,
      fontFamily: t.fontFamily,
      fontSize: t.fontSize,
      fontWeight: t.fontWeight,
      lineHeight: t.lineHeight,
      letterSpacing: t.letterSpacing,
      confidence: t.confidence,
    })),
    spacing: designSystem.spacing.map(s => ({
      name: s.name,
      value: s.value,
      usage: s.usage,
      confidence: s.confidence,
    })),
    radii: designSystem.radii.map(r => ({
      name: r.name,
      value: r.value,
      confidence: r.confidence,
    })),
    effects: designSystem.effects.map(e => ({
      name: e.name,
      effect: {
        type: e.type,
        color: e.value.color,
        offset: e.value.offset,
        radius: e.value.radius,
        spread: e.value.spread,
      },
      confidence: e.confidence,
    })),
    components: designSystem.components.map(c => ({
      name: c.name,
      nodeId: c.elementId,
      description: c.description,
      confidence: c.confidence,
    })),
  };
}

function convertAssets(assets: ImageAsset[]): PlanAsset[] {
  return assets.map(asset => ({
    id: asset.id,
    type: "image" as const,
    mimeType: asset.mimeType,
    width: asset.width,
    height: asset.height,
    data: asset.data,
  }));
}

function calculateOverallConfidence(
  ocr: OCRResult,
  classification: ClassifyResult,
  layout: LayoutInferResult,
  styles: StyleExtractResult
): ReconstructionPlan["confidence"] {
  // Weighted average
  const textRecognition = ocr.confidence;
  const componentDetection = classification.elements.length > 0
    ? classification.elements.reduce((sum, e) => sum + e.confidence, 0) / classification.elements.length
    : 0;
  const layoutInference = layout.layoutTree.confidence;
  const styleExtraction = styles.designSystem.colors.length > 0
    ? styles.designSystem.colors.reduce((sum, c) => sum + c.confidence, 0) / styles.designSystem.colors.length
    : 0.5;

  const overall = (
    textRecognition * 0.25 +
    componentDetection * 0.3 +
    layoutInference * 0.25 +
    styleExtraction * 0.2
  );

  return {
    overall: Math.round(overall * 100) / 100,
    textRecognition: Math.round(textRecognition * 100) / 100,
    layoutInference: Math.round(layoutInference * 100) / 100,
    componentDetection: Math.round(componentDetection * 100) / 100,
    styleExtraction: Math.round(styleExtraction * 100) / 100,
  };
}

function collectWarnings(
  ocr: OCRResult,
  classification: ClassifyResult,
  layout: LayoutInferResult,
  styles: StyleExtractResult,
  mode: string
): string[] {
  const warnings: string[] = [];

  if (ocr.confidence < 0.7) {
    warnings.push(`Low text recognition confidence (${Math.round(ocr.confidence * 100)}%). Some text may be inaccurate.`);
  }

  const lowConfidenceElements = classification.elements.filter(e => e.confidence < 0.6);
  if (lowConfidenceElements.length > 0) {
    warnings.push(`${lowConfidenceElements.length} elements have low detection confidence.`);
  }

  if (layout.layoutTree.warnings && layout.layoutTree.warnings.length > 0) {
    warnings.push(...layout.layoutTree.warnings);
  }

  if (styles.designSystem.colors.length === 0) {
    warnings.push("No color tokens extracted. Style reconstruction may be limited.");
  }

  if (mode === "smart-auto-layout") {
    warnings.push("Auto Layout structure is inferred from visual analysis. Original responsive behavior may differ.");
  }

  if (ocr.lines.length === 0) {
    warnings.push("No text detected in image. Text layers will not be created.");
  }

  return warnings;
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