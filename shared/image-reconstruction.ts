// Shared types for image reconstruction pipeline
// Used by both main thread and Web Workers

// ============================================================================
// Global types
// ============================================================================

export type ImageBitmap = any;
export type Image = any;
export type OffscreenCanvas = any;

// ============================================================================
// Task/Result Types for Worker Communication
// ============================================================================

export interface WorkerTaskBase {
  id: string;
  options: { signal: AbortSignal };
}

export interface ProgressMessage {
  id: string;
  type: "progress";
  progress: { stage: string; percent: number };
}

export interface ErrorMessage {
  id: string;
  type: "error";
  error: string;
}

// ---------------------------------------------------------------------------
// Preprocess
// ---------------------------------------------------------------------------
export interface ImageTile {
  x: number;
  y: number;
  width: number;
  height: number;
  bitmap: ImageBitmap;
}

export interface ImagePyramidLevel {
  scale: number;
  width: number;
  height: number;
  bitmap: ImageBitmap;
}

export interface PreprocessTask extends WorkerTaskBase {
  type: "preprocess";
  payload: { imageData: ImageBitmap; maxDimension: number };
}

export interface PreprocessResult {
  id: string;
  type: "result";
  result: {
    width: number;
    height: number;
    tiles: ImageTile[];
    pyramid: ImagePyramidLevel[];
    grayscaleData: Uint8Array;
  };
}

export type PreprocessResponse = PreprocessResult | ProgressMessage | ErrorMessage;

// ---------------------------------------------------------------------------
// OCR
// ---------------------------------------------------------------------------
export interface FontEstimate {
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  lineHeight: number;
  letterSpacing: number;
  isMonospace: boolean;
  isBold: boolean;
  isItalic: boolean;
}

export interface TextLine {
  text: string;
  bbox: { x: number; y: number; width: number; height: number };
  confidence: number;
  fontEstimate?: FontEstimate;
}

export interface TextWord {
  text: string;
  bbox: { x: number; y: number; width: number; height: number };
  confidence: number;
  lineIndex: number;
}

export interface OCRTask extends WorkerTaskBase {
  type: "ocr";
  payload: { imageData: ImageBitmap; language?: string; maxDimension?: number };
}

export interface OCRResult {
  id: string;
  type: "result";
  result: {
    lines: TextLine[];
    words: TextWord[];
    confidence: number;
  };
}

export type OCRResponse = OCRResult | ProgressMessage | ErrorMessage;

// ---------------------------------------------------------------------------
// Region Detection
// ---------------------------------------------------------------------------
export interface VisualRegion {
  id: string;
  bbox: { x: number; y: number; width: number; height: number };
  type: "container" | "rectangle" | "ellipse" | "line" | "text-block" | "image" | "unknown";
  confidence: number;
  children: VisualRegion[];
  properties: {
    dominantColor?: { r: number; g: number; b: number; a: number };
    colorVariance: number;
    isPhotographic: boolean;
    aspectRatio: number;
    solidity: number;
    circularity: number;
    hasBorder: boolean;
    borderColor?: { r: number; g: number; b: number; a: number };
    borderWidth: number;
    hasShadow: boolean;
    shadowOffset?: { x: number; y: number };
    shadowBlur: number;
    cornerRadius?: number;
    fillType: "solid" | "gradient" | "image" | "none";
  };
}

export interface RegionDetectTask extends WorkerTaskBase {
  type: "detect-regions";
  payload: {
    grayscaleData: Uint8Array;
    width: number;
    height: number;
    textLines?: Array<{ bbox: { x: number; y: number; width: number; height: number } }>;
  };
}

export interface RegionDetectResult {
  id: string;
  type: "result";
  result: { regions: VisualRegion[] };
}

export type RegionDetectResponse = RegionDetectResult | ProgressMessage | ErrorMessage;

// ---------------------------------------------------------------------------
// Classification
// ---------------------------------------------------------------------------
export type UIElementType =
  | "button" | "input" | "card" | "navigation" | "header" | "footer" | "sidebar"
  | "list" | "table" | "avatar" | "icon" | "badge" | "divider" | "dialog"
  | "tooltip" | "dropdown" | "checkbox" | "radio" | "toggle" | "tab"
  | "search-bar" | "image" | "text-block" | "heading" | "paragraph" | "container"
  | "unknown";

export interface ClassifiedElement {
  id: string;
  regionId: string;
  type: UIElementType;
  confidence: number;
  bbox: { x: number; y: number; width: number; height: number };
  properties: {
    textContent?: string;
    textLines?: TextLine[];
    buttonVariant?: "primary" | "secondary" | "ghost" | "destructive";
    inputType?: "text" | "search" | "email" | "password" | "number";
    placeholder?: string;
    hasIcon?: boolean;
    cardSections?: Array<{ type: "header" | "image" | "content" | "footer"; bbox: any }>;
    navItems?: Array<{ text: string; bbox: any }>;
    listItems?: Array<{ bbox: any; content: any }>;
    tableStructure?: { rows: number; cols: number; cells: any[] };
    isAvatar?: boolean;
    isIcon?: boolean;
    badgeText?: string;
    orientation?: "horizontal" | "vertical";
    hasOverlay?: boolean;
    hasCloseButton?: boolean;
    arrowDirection?: "top" | "bottom" | "left" | "right";
  };
}

export interface ClassifyTask extends WorkerTaskBase {
  type: "classify";
  payload: {
    regions: VisualRegion[];
    textLines: TextLine[];
    imageWidth: number;
    imageHeight: number;
  };
}

export interface ClassifyResult {
  id: string;
  type: "result";
  result: { elements: ClassifiedElement[] };
}

export type ClassifyResponse = ClassifyResult | ProgressMessage | ErrorMessage;

// ---------------------------------------------------------------------------
// Layout Inference
// ---------------------------------------------------------------------------
export interface LayoutNode {
  id: string;
  elementId: string;
  type: "frame" | "text" | "rectangle" | "ellipse" | "vector" | "component";
  name: string;
  bbox: { x: number; y: number; width: number; height: number };
  autoLayout?: {
    direction: "horizontal" | "vertical" | "wrap";
    padding: { top: number; right: number; bottom: number; left: number };
    itemSpacing: number;
    counterAxisSpacing?: number;
    alignment: "start" | "center" | "end" | "space-between";
    primaryAxisSizing: "fixed" | "hug" | "fill";
    counterAxisSizing: "fixed" | "hug" | "fill";
  };
  styleRefs?: {
    fills?: string[];
    strokes?: string[];
    effects?: string[];
    cornerRadius?: string;
  };
  textContent?: string;
  textStyleRef?: string;
  componentId?: string;
  children: LayoutNode[];
  confidence: number;
  warnings?: string[];
}

export interface LayoutInferTask extends WorkerTaskBase {
  type: "infer-layout";
  payload: {
    elements: ClassifiedElement[];
    imageWidth: number;
    imageHeight: number;
  };
}

export interface LayoutInferResult {
  id: string;
  type: "result";
  result: { layoutTree: LayoutNode };
}

export type LayoutInferResponse = LayoutInferResult | ProgressMessage | ErrorMessage;

// ---------------------------------------------------------------------------
// Style Extraction
// ---------------------------------------------------------------------------
export interface FillStyle {
  type: "solid" | "gradient" | "image";
  color?: { r: number; g: number; b: number; a: number };
  gradient?: GradientStyle;
  imageAssetId?: string;
  scaleMode?: "fill" | "fit" | "crop" | "tile";
}

export interface GradientStyle {
  type: "linear" | "radial" | "angular" | "diamond";
  stops: Array<{ position: number; color: { r: number; g: number; b: number; a: number } }>;
  angle?: number;
}

export interface StrokeStyle {
  width: number;
  color: { r: number; g: number; b: number; a: number };
  alignment: "inside" | "outside" | "center";
}

export interface EffectStyle {
  type: "dropShadow" | "innerShadow" | "layerBlur" | "backgroundBlur";
  color?: { r: number; g: number; b: number; a: number };
  offset?: { x: number; y: number };
  radius: number;
  spread?: number;
  visible: boolean;
}

export interface TextStyle {
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  lineHeight: number;
  letterSpacing: number;
  textAlign: "left" | "center" | "right" | "justified";
  textColor: { r: number; g: number; b: number; a: number };
  paragraphSpacing?: number;
}

export interface ElementStyle {
  fills: FillStyle[];
  strokes: StrokeStyle[];
  effects: EffectStyle[];
  cornerRadius: number | { tl: number; tr: number; br: number; bl: number } | undefined;
  opacity: number;
  textStyle?: TextStyle;
}

export interface ImageAsset {
  id: string;
  elementId: string;
  mimeType: string;
  width: number;
  height: number;
  data: string;
}

export interface ColorToken {
  id: string;
  name: string;
  value: { r: number; g: number; b: number; a: number };
  usage: "fill" | "stroke" | "text" | "background" | "border" | "shadow";
  confidence: number;
  elementIds: string[];
}

export interface TypographyToken {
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

export interface SpacingToken {
  id: string;
  name: string;
  value: number;
  usage: "padding" | "gap" | "margin" | "item-spacing";
  confidence: number;
  elementIds: string[];
}

export interface RadiusToken {
  id: string;
  name: string;
  value: number;
  confidence: number;
  elementIds: string[];
}

export interface EffectToken {
  id: string;
  name: string;
  type: "dropShadow" | "innerShadow" | "layerBlur" | "backgroundBlur";
  value: any;
  confidence: number;
  elementIds: string[];
}

export interface ComponentToken {
  id: string;
  name: string;
  description: string;
  elementId: string;
  confidence: number;
}

export interface DesignSystemTokens {
  colors: ColorToken[];
  typography: TypographyToken[];
  spacing: SpacingToken[];
  radii: RadiusToken[];
  effects: EffectToken[];
  components: ComponentToken[];
}

export interface StyleExtractTask extends WorkerTaskBase {
  type: "extract-styles";
  payload: {
    imageData: ImageBitmap;
    elements: ClassifiedElement[];
    layoutTree: LayoutNode;
    imageWidth: number;
    imageHeight: number;
  };
}

export interface StyleExtractResult {
  id: string;
  type: "result";
  result: {
    designSystem: DesignSystemTokens;
    elementStyles: Map<string, ElementStyle>;
    assets: ImageAsset[];
  };
}

export type StyleExtractResponse = StyleExtractResult | ProgressMessage | ErrorMessage;

// ---------------------------------------------------------------------------
// Plan Assembly
// ---------------------------------------------------------------------------
export interface PlanNode {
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

export interface PlanFill {
  type: "solid" | "gradient" | "image";
  color?: { r: number; g: number; b: number; a: number };
  gradient?: any;
  imageAssetId?: string;
  scaleMode?: "fill" | "fit" | "crop" | "tile";
}

export interface PlanStroke {
  width: number;
  color: { r: number; g: number; b: number; a: number };
  alignment: "inside" | "outside" | "center";
}

export interface PlanEffect {
  type: "dropShadow" | "innerShadow" | "layerBlur" | "backgroundBlur";
  color?: { r: number; g: number; b: number; a: number };
  offset?: { x: number; y: number };
  radius?: number;
  spread?: number;
  visible?: boolean;
}

export interface PlanTextStyle {
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  lineHeight: number;
  letterSpacing: number;
  textAlign: "left" | "center" | "right" | "justified";
  textColor: { r: number; g: number; b: number; a: number };
  paragraphSpacing?: number;
}

export interface PlanAsset {
  id: string;
  type: "image" | "vector";
  mimeType: string;
  width: number;
  height: number;
  data: string;
}

export interface PlanDesignSystem {
  colors: PlanColorToken[];
  typography: PlanTypographyToken[];
  spacing: PlanSpacingToken[];
  radii: PlanRadiusToken[];
  effects: PlanEffectToken[];
  components: PlanComponentToken[];
}

export interface PlanColorToken {
  name: string;
  value: { r: number; g: number; b: number; a: number };
  usage: string;
  confidence: number;
}

export interface PlanTypographyToken {
  name: string;
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  lineHeight: number;
  letterSpacing: number;
  confidence: number;
}

export interface PlanSpacingToken {
  name: string;
  value: number;
  usage: string;
  confidence: number;
}

export interface PlanRadiusToken {
  name: string;
  value: number;
  confidence: number;
}

export interface PlanEffectToken {
  name: string;
  effect: PlanEffect;
  confidence: number;
}

export interface PlanComponentToken {
  name: string;
  nodeId: string;
  description: string;
  confidence: number;
}

export interface ReconstructionPlan {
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

export interface PlanAssembleTask extends WorkerTaskBase {
  type: "assemble-plan";
  payload: {
    preprocess: PreprocessResult["result"];
    ocr: OCRResult["result"];
    regions: RegionDetectResult["result"];
    classification: ClassifyResult["result"];
    layout: LayoutInferResult["result"];
    styles: StyleExtractResult["result"];
    mode: "smart-auto-layout" | "visual-fidelity" | "design-system-only" | "image-only";
    imageWidth: number;
    imageHeight: number;
  };
}

export interface PlanAssembleResult {
  id: string;
  type: "result";
  result: ReconstructionPlan;
}

export type PlanAssembleResponse = PlanAssembleResult | ProgressMessage | ErrorMessage;

// ============================================================================
// Main Thread Types
// ============================================================================

export type ReconstructionMode = "smart-auto-layout" | "visual-fidelity" | "design-system-only" | "image-only";

export interface ReconstructionOptions {
  mode: ReconstructionMode;
  maxDimension: number;
  language?: string;
  onProgress?: (stage: string, percent: number, message?: string) => void;
  signal: AbortSignal;
}

export interface ReconstructionResult {
  success: boolean;
  nodesCreated: number;
  warnings: string[];
  confidence: ReconstructionPlan["confidence"];
  designSystemExtracted: boolean;
}

export interface ReconProgressMessage {
  type: "reconProgress";
  reconProgress: { stage: string; percent: number };
}