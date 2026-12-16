// Image Reconstruction Orchestrator - Minimal implementation for compilation

import type {
  ReconstructionMode,
  ReconstructionOptions,
  ReconstructionResult,
  ReconstructionPlan,
  PlanNode,
  PlanAsset,
  PlanDesignSystem,
  PreprocessTask,
  PreprocessResult,
  OCRTask,
  OCRResult,
  RegionDetectTask,
  RegionDetectResult,
  ClassifyTask,
  ClassifyResult,
  LayoutInferTask,
  LayoutInferResult,
  StyleExtractTask,
  StyleExtractResult,
  PlanAssembleTask,
  PlanAssembleResult,
  ImageBitmap,
} from "../shared/image-reconstruction";

// Use global Image constructor for loading images (available in Figma plugin environment)
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const ImageConstructor: any = (typeof globalThis !== "undefined" && (globalThis as any).Image) || class {
  src: string = "";
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
};

export class ImageReconstructor {
  private workers: Map<string, Worker> = new Map();
  private taskIdCounter = 0;

  constructor() {
    this.initializeWorkers();
  }

  private initializeWorkers() {
    const workerConfigs = [
      { name: "preprocess", path: "./workers/image-preprocess.worker.ts" },
      { name: "ocr", path: "./workers/ocr.worker.ts" },
      { name: "region-detect", path: "./workers/region-detect.worker.ts" },
      { name: "classify", path: "./workers/classify.worker.ts" },
      { name: "layout-infer", path: "./workers/layout-infer.worker.ts" },
      { name: "style-extract", path: "./workers/style-extract.worker.ts" },
      { name: "plan-assemble", path: "./workers/plan-assemble.worker.ts" },
    ];

    for (const config of workerConfigs) {
      try {
        const worker = new Worker(new URL(config.path, import.meta.url), { type: "module" });
        worker.onerror = (err) => console.error(`Worker ${config.name} error:`, err);
        this.workers.set(config.name, worker);
      } catch (err) {
        console.error(`Failed to initialize worker ${config.name}:`, err);
      }
    }
  }

  async reconstruct(
    imageFile: File | Blob,
    options: ReconstructionOptions
  ): Promise<ReconstructionResult> {
    return {
      success: false,
      nodesCreated: 0,
      warnings: ["Not yet implemented"],
      confidence: { overall: 0, textRecognition: 0, layoutInference: 0, componentDetection: 0, styleExtraction: 0 },
      designSystemExtracted: false,
    };
  }

  private nextTaskId(): string {
    return `task-${++this.taskIdCounter}-${Date.now()}`;
  }

  private async loadImage(
    file: File | Blob,
    maxDimension: number,
    signal: AbortSignal
  ): Promise<ImageBitmap> {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new ImageConstructor();
      img.onload = async () => {
        URL.revokeObjectURL(url);
        try {
          const bitmap = await createImageBitmap(img);
          resolve(bitmap);
        } catch (err) {
          reject(err);
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error("Failed to load image"));
      };
      img.src = url;
      signal.addEventListener("abort", () => {
        URL.revokeObjectURL(url);
        reject(new Error("Cancelled"));
      }, { once: true });
    });
  }

  private async runWorker<TTask extends { id: string }, TResult>(
    workerName: string,
    task: TTask,
    onProgress?: (stage: string, percent: number, message?: string) => void
  ): Promise<TResult> {
    const worker = this.workers.get(workerName);
    if (!worker) throw new Error(`Worker ${workerName} not initialized`);

    return new Promise((resolve, reject) => {
      const handler = (event: MessageEvent) => {
        const response = event.data;
        if (response.id !== task.id) return;
        if (response.type === "progress") {
          onProgress?.(response.progress.stage, response.progress.percent);
        } else if (response.type === "result") {
          worker.removeEventListener("message", handler);
          resolve(response.result);
        } else if (response.type === "error") {
          worker.removeEventListener("message", handler);
          reject(new Error(response.error));
        }
      };
      worker.addEventListener("message", handler);
      worker.postMessage(task);
    });
  }

  private async applyToFigma(
    plan: any,
    signal: AbortSignal
  ): Promise<{ nodesCreated: number }> {
    return { nodesCreated: 0 };
  }

  private collectFontFamilies(nodes: any[], set: Set<string>) {
    for (const node of nodes) {
      if (node.textStyle?.fontFamily) set.add(node.textStyle.fontFamily);
      for (const child of node.children) {
        this.collectFontFamilies([child], set);
      }
    }
  }

  private base64ToUint8Array(base64: string): Uint8Array {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }

  terminate() {
    for (const worker of this.workers.values()) {
      worker.terminate();
    }
    this.workers.clear();
  }
}

export default ImageReconstructor;