import { unpack } from "../shared/schema";
import { estimateComplexity } from "../shared/complexity";
import { render, type JobState } from "./render";
import ImageReconstructor from "./image-reconstruction";
import type { ReconstructionMode, ReconstructionOptions, ReconstructionResult, ReconProgressMessage } from "../shared/image-reconstruction";

figma.showUI(__html__, { width: 416, height: 640 });
let last: SceneNode | undefined;
let running = false;
let cancelled = false;
let channel: string | undefined;
let activeRequestId: string | undefined;
let reconstructor: ImageReconstructor | undefined;

function reply(m: object) {
  figma.ui.postMessage({ ...m, channel, requestId: activeRequestId });
}
const progress = (status: string) => reply({ busy: true, status });

function hasSupportedImageSignature(bytes: Uint8Array): boolean {
  if (bytes.length < 12) return false;
  // PNG
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return true;
  }
  // JPEG
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return true;
  }
  // GIF
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) {
    return true;
  }
  return false;
}

figma.ui.onmessage = async (message) => {
  if (message?.type === "cancel") {
    if (!message.requestId || message.requestId === activeRequestId) {
      cancelled = true;
    }
    return;
  }
  if (running) return;
  running = true;
  cancelled = false;
  channel = message.channel;
  activeRequestId =
    typeof message.requestId === "string" ? message.requestId : undefined;
  try {
    if (message.type === "import-image") {
      const rawBytes = message.bytes;
      const origW = Math.max(1, Number(message.originalWidth) || Number(message.width) || 400);
      const origH = Math.max(1, Number(message.originalHeight) || Number(message.height) || 300);
      let w = Math.max(1, Number(message.width) || 400);
      let h = Math.max(1, Number(message.height) || 300);
      const scale = Math.min(1, 4096 / Math.max(1, w, h));
      const clamped = scale < 1 || !!message.resampled;
      w = Math.max(1, Math.round(w * scale));
      h = Math.max(1, Math.round(h * scale));
      if (!ArrayBuffer.isView(rawBytes) || !rawBytes.byteLength) {
        throw Error("Provide a valid PNG, JPEG, or GIF image.");
      }
      const bytes =
        rawBytes instanceof Uint8Array
          ? rawBytes
          : new Uint8Array(rawBytes.buffer, rawBytes.byteOffset, rawBytes.byteLength);
      if (!hasSupportedImageSignature(bytes)) {
        throw Error("Unsupported or corrupted image bytes (PNG, JPEG, or GIF required).");
      }
      if (cancelled) throw Error("Import cancelled.");
      progress("Importing image reference…");

      let frame: FrameNode | undefined;
      let rect: RectangleNode | undefined;
      try {
        const handle = figma.createImage(bytes);
        if (cancelled) throw Error("Import cancelled.");
        frame = figma.createFrame();
        frame.name =
          (typeof message.name === "string" && message.name.trim()) ||
          "Image Reference";
        frame.resize(w, h);
        frame.fills = [];
        rect = figma.createRectangle();
        rect.name = "Raster reference";
        rect.resize(w, h);
        rect.fills = [{ type: "IMAGE", imageHash: handle.hash, scaleMode: "FILL" }];
        frame.appendChild(rect);
        frame.x = Math.round(figma.viewport.center.x - w / 2);
        frame.y = Math.round(figma.viewport.center.y - h / 2);
        last = frame;
        figma.currentPage.selection = [frame];
        if (w <= 16384 && h <= 16384) {
          figma.viewport.scrollAndZoomIntoView([frame]);
        }
        figma.commitUndo();
      } catch (err) {
        try {
          if (rect && !rect.removed) rect.remove();
        } catch {
          /* ignore */
        }
        try {
          if (frame && !frame.removed) frame.remove();
        } catch {
          /* ignore */
        }
        throw err;
      }

      const resampleWarn = clamped
        ? `Resampled from ${origW}×${origH} to ${w}×${h} (4096 px limit)`
        : undefined;
      reply({
        done: true,
        jobState: "completed" satisfies JobState,
        status:
          `Imported raster image reference (${w}×${h}).\nPipeline B · Raster image reference only; use Website/URL/Clipboard capture for editable DOM layers.` +
          (resampleWarn ? `\n${resampleWarn}` : ""),
        report: {
          jobState: "completed",
          name: frame.name,
          requestedViewports: [`${w}×${h}`],
          viewports: [`${w}×${h}`],
          succeededViewports: [`${w}×${h}`],
          failedViewports: [],
          cancelledViewports: [],
          skippedViewports: [],
          viewport: { width: w, height: h },
          breakpoints: [],
          layers: 2,
          texts: 0,
          layouts: 0,
          containers: 0,
          coverage: 0,
          vectors: 0,
          stylesCreated: 0,
          variablesCreated: 0,
          componentsCreated: 0,
          instancesCreated: 0,
          assetsUsed: 1,
          assetsTotal: 1,
          maxError: 0,
          scrolls: [],
          substitutions: [],
          warnings: [
            "Pipeline B · Raster image reference (not editable DOM layers)",
            ...(resampleWarn ? [resampleWarn] : []),
          ],
        },
      });
      return;
    }

    if (message.type === "reconstruct-image") {
      if (!reconstructor) {
        reconstructor = new ImageReconstructor();
      }
      const mode = message.mode || "smart-auto-layout";
      const maxDimension = message.maxDimension || 4096;
      const language = message.language || "eng";

      // Convert bytes to blob
      const rawBytes = message.bytes;
      if (!ArrayBuffer.isView(rawBytes) || !rawBytes.byteLength) {
        throw Error("Provide a valid image.");
      }
      const bytes =
        rawBytes instanceof Uint8Array
          ? rawBytes
          : new Uint8Array(rawBytes.buffer, rawBytes.byteOffset, rawBytes.byteLength);
      if (!hasSupportedImageSignature(bytes)) {
        throw Error("Unsupported or corrupted image bytes (PNG, JPEG, or GIF required).");
      }

      const blob = new Blob([bytes as any], { type: message.mimeType || "image/png" });
      const fileName = message.name || "Image Reference";
      const origW = Math.max(1, Number(message.originalWidth) || Number(message.width) || 400);
      const origH = Math.max(1, Number(message.originalHeight) || Number(message.height) || 300);
      let w = Math.max(1, Number(message.width) || 400);
      let h = Math.max(1, Number(message.height) || 300);
      const scale = Math.min(1, 4096 / Math.max(1, w, h));
      const clamped = scale < 1 || !!message.resampled;
      w = Math.max(1, Math.round(w * scale));
      h = Math.max(1, Math.round(h * scale));

      progress("Starting image reconstruction…");

      const controller = new AbortController();
      if (cancelled) controller.abort();

      try {
        const result = await reconstructor.reconstruct(blob, {
          mode,
          maxDimension,
          language,
          signal: controller.signal,
          onProgress: (stage, percent, message) => {
            progress(`${message || stage} (${percent}%)`);
            reply({ type: "reconProgress", reconProgress: { stage, percent } });
          },
        });

        if (cancelled) throw Error("Import cancelled.");

        const status = result.success
          ? `Reconstructed image into ${result.nodesCreated} editable layers.\nConfidence: ${Math.round(result.confidence.overall * 100)}% (Text: ${Math.round(result.confidence.textRecognition * 100)}%, Layout: ${Math.round(result.confidence.layoutInference * 100)}%, Components: ${Math.round(result.confidence.componentDetection * 100)}%, Styles: ${Math.round(result.confidence.styleExtraction * 100)}%)${result.designSystemExtracted ? "\nDesign system extracted." : ""}`
          : `Reconstruction ${result.warnings.includes("cancelled") ? "cancelled" : "failed"}.`;

        const resampleWarn = clamped
          ? `Resampled from ${origW}×${origH} to ${w}×${h} (4096 px limit)`
          : undefined;

        reply({
          done: true,
          jobState: result.success ? "completed" : "failed",
          status,
          report: {
            jobState: result.success ? "completed" : "failed",
            name: fileName,
            requestedViewports: [`${w}×${h}`],
            viewports: [`${w}×${h}`],
            succeededViewports: result.success ? [`${w}×${h}`] : [],
            failedViewports: result.success ? [] : [`${w}×${h}`],
            cancelledViewports: [],
            skippedViewports: [],
            viewport: { width: w, height: h },
            breakpoints: [],
            layers: result.nodesCreated,
            texts: 0,
            layouts: 0,
            containers: 0,
            coverage: 0,
            vectors: 0,
            stylesCreated: 0,
            variablesCreated: 0,
            componentsCreated: 0,
            instancesCreated: 0,
            assetsUsed: 0,
            assetsTotal: 0,
            maxError: 0,
            scrolls: [],
            substitutions: [],
            warnings: [...result.warnings, ...(resampleWarn ? [resampleWarn] : [])],
          },
        });
      } catch (err) {
        if (err instanceof Error && err.message === "Cancelled") {
          reply({ jobState: "cancelled", status: "Reconstruction cancelled." });
        } else {
          throw err;
        }
      }
      return;
    }

    if (message.type === "import-ds") {
      const capture = unpack(message.raw);
      const estimate = estimateComplexity(capture);
      if (estimate.risk === "high" && !message.confirmed && !message.test) {
        reply({
          confirmNeeded: true,
          estimate,
          status:
            "High complexity capture detected (may slow rendering or WebGL):\n" +
            estimate.reasons.join("\n"),
        });
        return;
      }
      progress("Extracting design system…");
      const result = await render(capture, false, progress, {
        designSystem: !!message.options?.designSystem,
        components: !!message.options?.components,
        designSystemOnly: true,
        cancel: () => cancelled,
        selectedViewportIndices: undefined, // use all viewports for DS
      });
      reply({
        done: true,
        jobState: result.jobState,
        status: result.summary,
        report: "report" in result ? result.report : undefined,
      });
      return;
    }

    if (message.type === "export") {
      if (!last || last.removed) throw Error("Import a component first.");
      const png = await last.exportAsync({
        format: "PNG",
        useAbsoluteBounds: true,
        constraint: { type: "SCALE", value: 1 },
      });
      reply({ png });
      return;
    }

    if (message.type !== "import" || typeof message.raw !== "string") {
      throw Error("Unrecognized capture.");
    }
    const capture = unpack(message.raw);
    const estimate = estimateComplexity(capture);
    if (estimate.risk === "high" && !message.confirmed && !message.test) {
      reply({
        confirmNeeded: true,
        estimate,
        status:
          "High complexity capture detected (may slow rendering or WebGL):\n" +
          estimate.reasons.join("\n"),
      });
      return;
    }
    progress("Preparing fonts and images…");
    const previous = last && !last.removed ? last : undefined;
    const result = await render(capture, message.mode !== "fixed", progress, {
      designSystem: !!message.designSystem,
      components: !!message.components,
      cancel: () => cancelled,
      selectedViewportIndices: message.selectedViewportIndices,
    });
    const targets =
      "roots" in result && result.roots.length ? result.roots : [result.root];
    if (message.placeAfter && previous) {
      let nextX = Math.round(previous.x + previous.width + 72);
      for (const node of targets) {
        node.x = nextX;
        node.y = Math.round(previous.y);
        nextX += Math.round(node.width) + 72;
      }
    }
    last = targets[targets.length - 1];
    figma.currentPage.selection = targets;
    const safeZoomTargets = targets.filter(
      (n) => !n.removed && n.width <= 16384 && n.height <= 16384,
    );
    if (safeZoomTargets.length) {
      figma.viewport.scrollAndZoomIntoView(safeZoomTargets);
    }
    figma.commitUndo();
    reply({
      done: true,
      jobState: result.jobState,
      status: result.summary,
      report: "report" in result ? result.report : undefined,
    });
  } catch (e) {
    const errMsg = e instanceof Error ? e.message : String(e);
    const jobState: JobState =
      cancelled || errMsg === "Import cancelled." ? "cancelled" : "failed";
    reply({
      jobState,
      status: errMsg,
    });
  } finally {
    running = false;
    cancelled = false;
    activeRequestId = undefined;
  }
};
