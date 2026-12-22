import { unpack } from "../shared/schema";
import { estimateComplexity } from "../shared/complexity";
import { render, type JobState } from "./render";

figma.showUI(__html__, { width: 416, height: 640 });
let last: SceneNode | undefined;
let running = false;
let cancelled = false;
let channel: string | undefined;
let activeRequestId: string | undefined;

function reply(m: object) {
  figma.ui.postMessage({ ...m, channel, requestId: activeRequestId });
}
const progress = (status: string) => reply({ busy: true, status });

type RectBounds = { x: number; y: number; width: number; height: number };

function snapshotOccupiedBounds(exclude: Set<SceneNode> = new Set()): RectBounds[] {
  const bounds: RectBounds[] = [];
  const children = figma.currentPage.children;
  if (!Array.isArray(children)) return bounds;
  for (const child of children) {
    if (!child || child.removed || exclude.has(child)) continue;
    if (
      typeof child.x === "number" &&
      typeof child.y === "number" &&
      typeof child.width === "number" &&
      typeof child.height === "number"
    ) {
      bounds.push({
        x: child.x,
        y: child.y,
        width: child.width,
        height: child.height,
      });
    }
  }
  return bounds;
}

function findClearX(
  startX: number,
  targetY: number,
  totalWidth: number,
  groupHeight: number,
  occupied: RectBounds[],
  gap = 72,
): number {
  let cursorX = Math.round(startX);
  for (const box of [...occupied].sort((a, b) => a.x - b.x)) {
    if (box.y + box.height <= targetY || box.y >= targetY + groupHeight) continue;
    if (box.x < cursorX + totalWidth && box.x + box.width > cursorX) {
      cursorX = Math.ceil(box.x + box.width + gap);
    }
  }
  return cursorX;
}

function computeImportStatus(result: {
  jobState: string;
  report?: { layoutStatus?: string };
}): string {
  if (result.jobState === "failed") return "import failed";
  if (result.jobState === "cancelled") return "cancelled";
  if (
    result.jobState === "partial" ||
    (result.report?.layoutStatus && result.report.layoutStatus !== "validated")
  ) {
    return "import completed with warnings";
  }
  return "import completed";
}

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
      const occupied = snapshotOccupiedBounds();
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
        const targetY = Math.round(figma.viewport.center.y - h / 2);
        frame.x = findClearX(
          figma.viewport.center.x - w / 2,
          targetY,
          w,
          h,
          occupied,
        );
        frame.y = targetY;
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
        exportable: true,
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
      const mode = message.mode || "smart-auto-layout";
      const origW = Math.max(1, Number(message.originalWidth) || Number(message.width) || 400);
      const origH = Math.max(1, Number(message.originalHeight) || Number(message.height) || 300);
      const w = Math.max(1, Number(message.width) || 400);
      const h = Math.max(1, Number(message.height) || 300);
      const clamped = !!message.resampled;

      if (!message.capture || !message.capture.root) {
        throw Error("Could not analyze image pixels into structured layout.");
      }

      reply({ type: "reconProgress", reconProgress: { stage: "building", percent: 75 } });
      progress("Generating editable Figma layers from image analysis…");

      const data = unpack("TO-FIGMA/1 " + JSON.stringify(message.capture));
      const outcome = await render(data, mode !== "visual-fidelity", progress, {
        designSystem: !!message.extractDesignSystem,
        components: !!message.createComponents,
        designSystemOnly: mode === "design-system-only",
        cancel: () => cancelled,
      });
      const targets =
        "roots" in outcome && Array.isArray(outcome.roots) && outcome.roots.length
          ? outcome.roots
          : "root" in outcome && outcome.root
            ? [outcome.root]
            : [];
      if (targets.length) {
        last = targets[targets.length - 1];
        figma.currentPage.selection = targets;
        const safeZoomTargets = targets.filter(
          (n) => !n.removed && n.width <= 16384 && n.height <= 16384,
        );
        if (safeZoomTargets.length) {
          figma.viewport.scrollAndZoomIntoView(safeZoomTargets);
        }
      }
      figma.commitUndo();

      const resampleWarn = clamped
        ? `Resampled from ${origW}×${origH} to ${w}×${h} before analysis`
        : undefined;
      if (resampleWarn && outcome.report) {
        outcome.report.warnings.push(resampleWarn);
      }
      reply({ type: "reconProgress", reconProgress: { stage: "done", percent: 100 } });
      reply({
        done: true,
        exportable: targets.length > 0,
        importStatus: computeImportStatus(outcome),
        jobState: outcome.jobState,
        status: outcome.summary + (resampleWarn ? `\n${resampleWarn}` : ""),
        report: outcome.report,
      });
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
        exportable: false,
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
      preserveScroll: message.preserveScroll !== false,
      generatePrototype: message.generatePrototype !== false,
      wrapFullPageViewport: message.wrapFullPageViewport === true && message.preserveScroll !== false && message.generatePrototype !== false,
      fallbackFont: typeof message.fallbackFont === "string" ? message.fallbackFont : undefined,
    });
    const targets =
      "roots" in result && result.roots.length
        ? result.roots
        : "root" in result && result.root
          ? [result.root]
          : [];
    if (targets.length) {
      if (message.placeAfter && previous) {
        const occupied = snapshotOccupiedBounds(new Set(targets));
        const totalWidth =
          targets.reduce((sum, n) => sum + n.width, 0) +
          Math.max(0, targets.length - 1) * 72;
        const groupHeight = Math.max(0, ...targets.map((n) => n.height));
        const targetY = Math.round(previous.y);
        let nextX = findClearX(
          previous.x + previous.width + 72,
          targetY,
          totalWidth,
          groupHeight,
          occupied,
        );
        for (const node of targets) {
          node.x = nextX;
          node.y = targetY;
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
    }
    figma.commitUndo();
    reply({
      done: true,
      exportable: targets.length > 0,
      importStatus: computeImportStatus(result),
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
      importStatus: jobState === "cancelled" ? "cancelled" : "import failed",
      status: errMsg,
    });
  } finally {
    running = false;
    cancelled = false;
    activeRequestId = undefined;
  }
};
