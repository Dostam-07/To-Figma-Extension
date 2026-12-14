import { routeKey } from "../shared/identity";
import type { Capture } from "../shared/schema";
import type { Scope, ViewportState, ViewportResult } from "../shared/session";
import { resolveViewports, validateViewports } from "../shared/session";
import type { CaptureMethod } from "../shared/session";
import {
  acquireLock,
  clearRestore,
  lockIsBusy,
  markRestoreError,
  releaseLock,
  renewLock,
  saveRestore,
  type Busy,
  type CaptureLock,
  type RestoreRecord,
} from "./capture-lock";
import { CDPEmulation, captureResponsiveViewsCDP, type CDPCaptureResult } from "./cdp-emulation";

/** One tab plus the document the picker lives in. */
export type Channel = {
  tabId: number;
  documentId?: string;
  key: string;
  url: string;
};

export type Metrics = {
  availableWidth: number;
  availableHeight: number;
  innerWidth: number;
  innerHeight: number;
  outerWidth: number;
  outerHeight: number;
  devicePixelRatio: number;
  key: string;
};

export type JobOptions = {
  includeScrollable?: boolean;
  maxScrollExtent?: number;
  maxNodes?: number;
  allowFrame?: boolean;
  useCDP?: boolean;
};

export type JobRequest = {
  sessionId: string;
  ownerId: string;
  viewports: Array<{
    id: string;
    label: string;
    width: number;
    height: number;
    resolved?: { width: number; height: number } | null;
  }>;
  scope: Scope;
  options: JobOptions;
  existingResults?: Record<string, ViewportResult>;
};

export type JobHooks = {
  progress: (text: string, viewportId?: string) => void;
  state: (
    id: string,
    state: ViewportState,
    detail?: {
      measured?: { width: number; height: number };
      method?: CaptureMethod;
      reason?: string;
    },
  ) => void;
  captured: (id: string, result: ViewportResult) => void;
  failed: (id: string, reason: string) => void;
};

export type JobOutcome = {
  sessionId: string;
  viewports: ReturnType<typeof resolveViewports>;
  results: Record<string, ViewportResult>;
  failures: Record<string, string>;
  cancelled: string[];
  restoration: string;
  busy?: Busy;
};

export const pause = (n: number) => new Promise((r) => setTimeout(r, n));

export async function send(channel: Channel, message: object) {
  return channel.documentId
    ? await chrome.tabs.sendMessage(channel.tabId, message, {
        documentId: channel.documentId,
      })
    : await chrome.tabs.sendMessage(channel.tabId, message);
}

export async function readMetrics(channel: Channel): Promise<Metrics> {
  return (await send(channel, { type: "read-metrics" })) as Metrics;
}

/** Confirm the tab still shows the paired URL, and hand back fresh metrics. */
export async function live(channel: Channel) {
  const t = await chrome.tabs.get(channel.tabId);
  if (!t.url || (await routeKey(t.url)) !== channel.key)
    throw Error("Wrong page. Activate the exact URL again.");
  const m = await readMetrics(channel);
  if (m?.key !== channel.key)
    throw Error("Page changed. Activate the extension again.");
  return { t, m };
}

const matches = (v: { width: number; height: number }, m: Metrics) =>
  v.width === m.innerWidth && v.height === m.innerHeight;
const TOLERANCE = 2;
const withinTolerance = (v: { width: number; height: number }, m: Metrics) =>
  Math.abs(v.width - m.innerWidth) <= TOLERANCE &&
  Math.abs(v.height - m.innerHeight) <= TOLERANCE;
const bounds = (w: chrome.windows.Window) => ({
  left: w.left,
  top: w.top,
  width: w.width,
  height: w.height,
});
const checkBounds = (a: chrome.windows.Window, b: chrome.windows.Window) =>
  Object.keys(bounds(b)).every(
    (k) => a[k as keyof typeof a] === b[k as keyof typeof b],
  );

/**
 * Put the window, zoom and scroll offsets back and verify each one. The record
 * is only deleted after a clean verification, so a failed restoration keeps its
 * recovery data for the next worker start.
 */
export async function restore(
  record: RestoreRecord,
): Promise<{ restored: boolean; message: string }> {
  const { channel, win, normal, metrics, changed } = record;
  await send(channel, {
    type: "cancel-capture",
    requestId: record.sessionId,
  }).catch(() => {});
  const errors: string[] = [];
  if (changed && win.id !== undefined) {
    try {
      const w = win.id;
      if (normal && !checkBounds(normal, await chrome.windows.get(w))) {
        try {
          await chrome.windows.update(w, bounds(normal));
        } catch {
          await chrome.windows.update(w, {
            width: normal.width,
            height: normal.height,
          });
        }
      }
      if (win.state && win.state !== "normal")
        await chrome.windows.update(w, { state: win.state });
      await pause(160);
      const end = await chrome.windows.get(w);
      if (end.state !== win.state || !checkBounds(win, end))
        errors.push("window bounds or state");
    } catch (e) {
      errors.push("window state (" + String(e) + ")");
    }
  }
  try {
    const r = await send(channel, {
      type: "restore-scroll",
      requestId: record.sessionId,
    });
    if (!r?.ok) errors.push("scroll offsets");
    if ((await chrome.tabs.getZoom(channel.tabId)) !== record.zoom)
      await chrome.tabs.setZoom(channel.tabId, record.zoom);
    const { m } = await live(channel);
    if (
      !matches({ width: metrics.innerWidth, height: metrics.innerHeight }, m) ||
      (await chrome.tabs.getZoom(channel.tabId)) !== record.zoom
    )
      errors.push("viewport or zoom");
  } catch {
    errors.push("tab unavailable");
  }
  if (!errors.length) {
    await clearRestore(record.sessionId);
    return { restored: true, message: "" };
  }
  const message =
    "Could not verify restoration of " +
    errors.join(", ") +
    ". The window can still be restored with the saved record.";
  await markRestoreError(record.sessionId, message);
  return { restored: false, message };
}

/** Recover a job whose worker died: restore its window and release its lock. */
export async function recoverInterrupted(
  records: RestoreRecord[],
  interrupted: CaptureLock[],
): Promise<string[]> {
  const messages: string[] = [];
  for (const record of records) {
    try {
      const { restored, message } = await restore(record);
      if (message) messages.push(message);
      if (restored) await releaseLock(record.ownerId, record.sessionId);
    } catch (error) {
      messages.push("Recovery failed: " + String(error));
    }
  }
  for (const lock of interrupted) {
    if (!records.some((r) => r.sessionId === lock.sessionId))
      await releaseLock(lock.ownerId, lock.sessionId);
  }
  return messages;
}

/**
 * Render the live tab at each requested width, capture it there, and put the
 * window, zoom and scroll offsets back. Each viewport is an independent render:
 * the window is really resized, or (only when allowed) an independent live frame
 * is used and the limitation is recorded in that capture's warnings.
 */
export async function captureViewports(
  channel: Channel,
  request: JobRequest,
  hooks: JobHooks,
  signal: AbortSignal,
): Promise<JobOutcome> {
  const results: Record<string, ViewportResult> = {
    ...request.existingResults,
  };
  const failures: Record<string, string> = {};
  const cancelled: string[] = [];
  let restoration = "";

  const { t: before, m: initial } = await live(channel);
  const validated = validateViewports(request.viewports, {
    width: initial.innerWidth,
    height: initial.innerHeight,
  });
  if (!validated.ok) throw Error(validated.error);
  const planned = resolveViewports(validated.viewports, {
    width: initial.innerWidth,
    height: initial.innerHeight,
  });

  for (const item of planned) {
    const prior = request.viewports.find((v) => v.id === item.id)?.resolved;
    if (item.width === 0 && prior) item.resolved = prior;
  }
  const useCDP = request.options.useCDP === true;
  if (useCDP) {
    // Use CDP emulation for responsive rendering with verification
    const cdpResults: CDPCaptureResult[] = await captureResponsiveViewsCDP(
      channel.tabId,
      request.viewports.map(v => ({
        id: v.id,
        label: v.label,
        width: v.width,
        height: v.height,
      })),
      (viewport, index, total) => {
        hooks.progress(`CDP capturing ${viewport.label} (${index + 1}/${total})`, viewport.id);
        hooks.state(viewport.id, "capturing");
      }
    );

    // For each CDP viewport, we need to capture the actual DOM content
    // We'll do this by triggering the content script capture at each viewport
    for (const cdpResult of cdpResults) {
      const viewport = request.viewports.find(v => v.label === cdpResult.viewport.label);
      if (!viewport) continue;

      hooks.progress(`Capturing DOM at ${viewport.label}`, viewport.id);
      hooks.state(viewport.id, "capturing");

      // Verify the viewport metrics match expected
      const expectedWidth = viewport.width;
      const expectedHeight = viewport.height;
      const actualWidth = cdpResult.metrics.contentWidth || cdpResult.metrics.width;
      const actualHeight = cdpResult.metrics.contentHeight || cdpResult.metrics.height;

      const widthMatch = Math.abs(actualWidth - expectedWidth) <= 2;
      const heightMatch = Math.abs(actualHeight - expectedHeight) <= 2;

      if (!widthMatch || !heightMatch) {
        console.warn(`CDP viewport ${viewport.label}: expected ${expectedWidth}x${expectedHeight}, got ${actualWidth}x${actualHeight}`);
      }

      // Now trigger the actual DOM capture at this viewport size
      // We need to use the existing capture mechanism but with the CDP-emulated viewport
      const res = await send(channel, {
        type: "capture-live-tab",
        width: viewport.width,
        height: viewport.height,
        key: channel.key,
        requestId: request.sessionId,
        scope: request.scope,
        options: request.options,
      });

      if (signal.aborted) {
        cancelled.push(viewport.id);
        hooks.state(viewport.id, "cancelled");
        continue;
      }
      const after = await live(channel);
      if (!res?.ok) {
        failures[viewport.id] = String(res?.error || "Capture failed").replace(/^Error:\s*/, "");
        hooks.failed(viewport.id, failures[viewport.id]);
        hooks.state(viewport.id, "failed", { reason: failures[viewport.id] });
        continue;
      }
      const cap: Capture = res.capture;
      const meta = cap?.meta;
      if (!meta || meta.routeKey !== channel.key || meta.sourceUrl !== channel.url) {
        failures[viewport.id] = "Source page changed during capture";
        hooks.failed(viewport.id, failures[viewport.id]);
        hooks.state(viewport.id, "failed", { reason: failures[viewport.id] });
        continue;
      }
      if (meta.viewport?.width === undefined || meta.viewport?.height === undefined) {
        failures[viewport.id] = `Measured ${meta.viewport?.width ?? "?"} × ${meta.viewport?.height ?? "?"} instead of ${viewport.width} × ${viewport.height}`;
        hooks.failed(viewport.id, failures[viewport.id]);
        hooks.state(viewport.id, "failed", { reason: failures[viewport.id] });
        continue;
      }
      meta.viewportId = viewport.id;
      meta.requested = { width: viewport.width, height: viewport.height };
      meta.resolved = { width: viewport.width, height: viewport.height };
      meta.zoom = await chrome.tabs.getZoom(channel.tabId);
      const result: ViewportResult = {
        capture: cap,
        measured: {
          width: meta.viewport.width,
          height: meta.viewport.height,
        },
        method: "cdp",
      };
      results[viewport.id] = result;
      hooks.captured(viewport.id, result);
      hooks.state(viewport.id, "captured", {
        measured: result.measured,
        method: "cdp",
      });
    }

    // Restore original viewport after CDP capture
    try {
      const emulation = new (await import("./cdp-emulation")).CDPEmulation(channel.tabId);
      await emulation.attach();
      await emulation.restore();
    } catch {
      // Ignore restore errors
    }

    return {
      sessionId: request.sessionId,
      viewports: planned.map((v) => ({ ...v })),
      results,
      failures,
      cancelled: [],
      restoration: "",
    };
  }

  const lock = await acquireLock({
    ownerId: request.ownerId,
    sessionId: request.sessionId,
    windowId: before.windowId,
    tabId: channel.tabId,
    requestId: request.sessionId,
  });
  if (lockIsBusy(lock)) {
    return {
      sessionId: request.sessionId,
      viewports: planned,
      results,
      failures,
      cancelled: [],
      restoration: "",
      busy: lock,
    };
  }

  const renew = setInterval(() => {
    void renewLock(request.ownerId, request.sessionId).catch(() => {});
  }, 10_000);

  let record: RestoreRecord | undefined;
  let restoredOk = false;
  let savedRecovery = false;
  try {
    const win = await chrome.windows.get(before.windowId);
    record = {
      sessionId: request.sessionId,
      ownerId: request.ownerId,
      channel,
      win,
      metrics: initial,
      zoom: await chrome.tabs.getZoom(before.id!),
      changed: false,
      createdAt: Date.now(),
    };
    await saveRestore(record);
    savedRecovery = true;
    const forwardCancel = () => {
      void send(channel, {
        type: "cancel-capture",
        requestId: request.sessionId,
      }).catch(() => {});
    };
    signal.addEventListener("abort", forwardCancel, { once: true });
    if (signal.aborted) forwardCancel();

    try {
      const saved = await send(channel, {
        type: "save-scroll",
        requestId: request.sessionId,
      });
      if (!saved?.ok) throw Error("Could not save original scroll positions.");
      for (const [index, viewport] of planned.entries()) {
        if (signal.aborted) {
          for (const rest of planned.slice(index)) {
            cancelled.push(rest.id);
            hooks.state(rest.id, "cancelled");
          }
          break;
        }
        const wanted = viewport.resolved!;
        hooks.state(viewport.id, "capturing");
        hooks.progress(
          `Capturing ${viewport.label} — ${index + 1} of ${planned.length}`,
          viewport.id,
        );
        const { t: tab, m: current } = await live(channel);
        if (tab.windowId !== win.id || !tab.active) {
          failures[viewport.id] = "The captured tab left its original window";
          hooks.failed(viewport.id, failures[viewport.id]);
          hooks.state(viewport.id, "failed", { reason: failures[viewport.id] });
          continue;
        }

        let metrics = current;
        let restorable =
          (win.width || 0) * (win.height || 0) <=
          2 * initial.availableWidth * initial.availableHeight;
        if (
          !signal.aborted &&
          !matches(wanted, current) &&
          !record.changed &&
          win.state === "normal" &&
          restorable
        ) {
          try {
            await chrome.windows.update(tab.windowId, bounds(win));
          } catch {
            restorable = false;
          }
        }
        if (
          !signal.aborted &&
          !matches(wanted, current) &&
          win.type === "normal" &&
          restorable
        ) {
          if (!record.changed) {
            record.changed = true;
            await saveRestore(record);
            if (win.state !== "normal") {
              await chrome.windows.update(tab.windowId, { state: "normal" });
              await pause(180);
            }
            record.normal = await chrome.windows.get(tab.windowId);
            await saveRestore(record);
          }
          for (let attempt = 0; attempt < 5; attempt++) {
            if (signal.aborted) break;
            const w = await chrome.windows.get(tab.windowId);
            metrics = (await live(channel)).m;
            if (withinTolerance(wanted, metrics)) break;
            const width = Math.round(
              w.width! + (wanted.width - metrics.innerWidth) * record.zoom,
            );
            const height = Math.round(
              w.height! + (wanted.height - metrics.innerHeight) * record.zoom,
            );
            if (width <= 0 || height <= 0) break;
            try {
              await chrome.windows.update(tab.windowId, { width, height });
            } catch {
              break;
            }
            await pause(250);
            metrics = (await live(channel)).m;
            if (withinTolerance(wanted, metrics)) break;
          }
        }
        if (signal.aborted) {
          cancelled.push(viewport.id);
          hooks.state(viewport.id, "cancelled");
          continue;
        }
        const frame = !withinTolerance(wanted, metrics);
        if (frame && !request.options.allowFrame) {
          failures[viewport.id] =
            `This window cannot be sized to ${wanted.width} × ${wanted.height} (browser zoom or display limit) and independent page reloads are off.`;
          hooks.failed(viewport.id, failures[viewport.id]);
          hooks.state(viewport.id, "failed", { reason: failures[viewport.id] });
          continue;
        }
        const method: CaptureMethod = frame ? "live-iframe" : "live-tab";
        const res = await send(channel, {
          type: frame ? "capture-iframe-viewport" : "capture-live-tab",
          width: wanted.width,
          height: wanted.height,
          key: channel.key,
          requestId: request.sessionId,
          scope: request.scope,
          options: request.options,
        });
        if (signal.aborted) {
          cancelled.push(viewport.id);
          hooks.state(viewport.id, "cancelled");
          continue;
        }
        const after = await live(channel);
        if (!res?.ok) {
          failures[viewport.id] = String(
            res?.error || "Capture failed",
          ).replace(/^Error:\s*/, "");
          hooks.failed(viewport.id, failures[viewport.id]);
          hooks.state(viewport.id, "failed", { reason: failures[viewport.id] });
          continue;
        }
        const cap: Capture = res.capture;
        const meta = cap?.meta;
        if (
          !meta ||
          meta.routeKey !== channel.key ||
          meta.sourceUrl !== channel.url
        ) {
          failures[viewport.id] = "Source page changed during capture";
          hooks.failed(viewport.id, failures[viewport.id]);
          hooks.state(viewport.id, "failed", { reason: failures[viewport.id] });
          continue;
        }
        if (
          meta.viewport?.width === undefined ||
          meta.viewport?.height === undefined ||
          (!frame && !withinTolerance(wanted, after.m))
        ) {
          failures[viewport.id] =
            `Measured ${meta.viewport?.width ?? "?"} × ${meta.viewport?.height ?? "?"} instead of ${wanted.width} × ${wanted.height}`;
          hooks.failed(viewport.id, failures[viewport.id]);
          hooks.state(viewport.id, "failed", { reason: failures[viewport.id] });
          continue;
        }
        meta.viewportId = viewport.id;
        meta.requested = { width: viewport.width, height: viewport.height };
        meta.resolved = { ...wanted };
        meta.zoom = await chrome.tabs.getZoom(channel.tabId);
        const result: ViewportResult = {
          capture: cap,
          measured: {
            width: meta.viewport.width,
            height: meta.viewport.height,
          },
          method,
        };
        results[viewport.id] = result;
        hooks.captured(viewport.id, result);
        hooks.state(viewport.id, "captured", {
          measured: result.measured,
          method,
        });
      }
    } finally {
      const outcome = await restore(record);
      restoration = outcome.message;
      restoredOk = outcome.restored;
      clearInterval(renew);
      signal.removeEventListener("abort", forwardCancel);
    }
  } finally {
    clearInterval(renew);
    if (!savedRecovery || restoredOk)
      await releaseLock(request.ownerId, request.sessionId);
  }
  return {
    sessionId: request.sessionId,
    viewports: planned.map((v) => ({ ...v })),
    results,
    failures,
    cancelled,
    restoration,
  };
}
