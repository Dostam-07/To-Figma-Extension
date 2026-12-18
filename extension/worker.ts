import { sanitizeSourceUrl } from "../shared/schema";
import { routeKey, loopback, isLocalhost } from "../shared/identity";
import {
  applyResults,
  capturedCount,
  failedViewports,
  newSession,
  sessionBundle,
  validateViewports,
  type CaptureConfig,
  type CaptureSession,
  type Scope,
} from "../shared/session";
import { chunkText, payloadHeader } from "../shared/transfer";
import { api, execute, live, restore, type Pair } from "./controller";
import {
  captureViewports,
  readMetrics,
  recoverInterrupted,
  surfaceJobs,
  type Channel,
} from "./viewport-job";
import { cropSurfacePng, validSurfaceCrop } from "./surface-worker";
import {
  interruptedLocks,
  pendingRestoreRecords,
  releaseInterruptedLock,
} from "./capture-lock";

chrome.action.onClicked.addListener(async (tab) => {
  if (tab.id === undefined) return;
  const tabId = tab.id;
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ["picker.js"],
    });
    await chrome.action.setBadgeText({ tabId, text: "" });
    await chrome.action.setTitle({ tabId, title: "Select an element" });
  } catch {
    await chrome.action.setBadgeText({ tabId, text: "!" });
    await chrome.action.setTitle({
      tabId,
      title:
        tab.url?.startsWith("file:") ||
        (!(await chrome.extension.isAllowedFileSchemeAccess()) && !tab.url)
          ? "For local HTML files, open chrome://extensions or edge://extensions, click Details on To Figma · Local, and enable Allow access to file URLs. Browsers also block restricted internal pages."
          : "Browser blocked selection. Choose a permitted HTTP, HTTPS, localhost, or local file tab.",
    });
  }
});

function toBase64(bytes: Uint8Array) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

async function readFileImage(
  rawUrl: string,
  sender: chrome.runtime.MessageSender,
) {
  if (
    sender.id !== chrome.runtime.id ||
    sender.frameId !== 0 ||
    !sender.tab?.url?.startsWith("file:") ||
    !(await chrome.extension.isAllowedFileSchemeAccess())
  ) {
    return null;
  }
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }
  if (
    url.protocol !== "file:" ||
    url.host ||
    url.username ||
    url.password ||
    !/\.(png|jpe?g|gif|webp|avif|svg)$/i.test(url.pathname)
  )
    return null;
  try {
    const response = await fetch(url.href);
    if (!response.ok) return null;
    const blob = await response.blob();
    if (
      !/^image\/(png|jpeg|webp|avif|gif|svg\+xml)\b/i.test(blob.type) ||
      blob.size > 25 * 1024 * 1024
    ) {
      return null;
    }
    const bytes = new Uint8Array(await blob.arrayBuffer());
    return { dataUrl: `data:${blob.type};base64,${toBase64(bytes)}` };
  } catch {
    return null;
  }
}

let pair: Pair | undefined;
let controller = new AbortController(),
  polling = false;
let status = "Not paired. Use the token from the bridge window.";
const alarm = "bridge";
const browser = /Edg\//.test(navigator.userAgent)
  ? "Edge"
  : /HeadlessChrome/.test(navigator.userAgent)
    ? "Chromium"
    : "Chrome";
const heartbeat = (p: Pair, tabs: object[], disconnect = false) =>
  api(p, "/api/extension/heartbeat", { tabs, browser, disconnect });
async function reset(reason: string) {
  controller.abort();
  controller = new AbortController();
  const old = pair;
  pair = undefined;
  status = reason;
  await chrome.storage.session.remove("pair");
  await chrome.alarms.clear(alarm);
  if (old) void heartbeat(old, [], true).catch(() => {});
}
async function poll() {
  const current = pair;
  if (!current || polling) return;
  polling = true;
  try {
    const { t } = await live(current).catch(() => {
      throw Error("Tab closed or changed. Pair the correct page again.");
    });
    if (current !== pair) return;
    const { jobs } = await heartbeat(
      current,
      t.active ? [{ tabId: t.id, url: current.url, key: current.key }] : [],
    );
    if (current !== pair) return;
    status = t.active
      ? "Paired. Keep the picker open and import in Figma."
      : "Activate the paired tab.";
    if (jobs?.length) await execute(current, jobs[0], controller.signal);
  } catch (e) {
    if (current !== pair) return;
    status = e instanceof Error ? e.message : "Bridge disconnected.";
    if (/expired|token|closed or changed/i.test(status)) await reset(status);
  } finally {
    polling = false;
  }
}
const ready = (async () => {
  const state: { pair?: Pair; restore?: Parameters<typeof restore>[0] } =
    await chrome.storage.session.get(["pair", "restore"]);
  if (state.restore?.channel) {
    const outcome = await restore(state.restore);
    if (outcome.message) status = outcome.message;
  } else if (state.restore) {
    // A record from an older worker build has no request-scoped shape.
    await chrome.storage.session.remove("restore");
  }
  const interrupted = await pendingRestoreRecords();
  const recovery = await recoverInterrupted(
    interrupted,
    await interruptedLocks(),
  );
  if (recovery.length) status = recovery.join(" ");
  if (state.pair) {
    pair = state.pair;
    await chrome.alarms.create(alarm, { periodInMinutes: 0.5 });
    void poll();
  }
})();
chrome.alarms.onAlarm.addListener((a) => {
  if (a.name === alarm) void ready.then(poll);
});
setInterval(() => void ready.then(poll), 1400);
chrome.tabs.onRemoved.addListener(
  (id) =>
    void ready.then(() => {
      if (pair?.tabId === id) return reset("Tab closed.");
    }),
);
chrome.tabs.onUpdated.addListener((id, change) => {
  if (change.url || change.status === "loading")
    void ready.then(() => {
      if (pair?.tabId === id) return reset("Page changed. Pair again.");
    });
});
chrome.tabs.onActivated.addListener(() => void ready.then(poll));
async function pairing(m: any, s: chrome.runtime.MessageSender) {
  await ready;
  if (s.frameId === 0 && s.tab?.id !== undefined) {
    if (m.type === "tab-inactive" && pair?.documentId === s.documentId)
      await reset("Picker closed.");
    if (m.type === "open-pair") {
      await chrome.windows.create({
        type: "popup",
        url: chrome.runtime.getURL("pair.html") + "#" + s.tab.id,
        width: 460,
        height: 460,
        focused: true,
      });
      return { ok: true };
    }
  }
  if (
    !s.url?.startsWith(chrome.runtime.getURL("pair.html") + "#") ||
    s.url.split("#")[1] !== String(m.tabId)
  )
    return;
  if (m.type === "unpair-bridge") {
    await reset("Disconnected.");
    return { status };
  }
  const tab = await chrome.tabs.get(m.tabId);
  if (!tab.url || !/^https?:/.test(tab.url))
    throw Error(
      "No active tab permission. Click the extension on an HTTP(S) page.",
    );
  const url = sanitizeSourceUrl(tab.url);
  if (m.type === "pair-status")
    return {
      url,
      status:
        pair && pair.tabId !== tab.id
          ? "A different tab is paired. Pairing here replaces it."
          : status,
    };
  if (m.type !== "pair-bridge") return;
  // Bridge pairing is only allowed for localhost/loopback URLs
  if (!isLocalhost(tab.url)) {
    throw Error("Bridge pairing is only supported for localhost URLs. For published websites, use guided clipboard capture from the browser extension directly.");
  }
  const endpoint = loopback(m.bridgeUrl);
  if (!endpoint || !m.token)
    throw Error("Enter only a loopback bridge URL and token.");
  const [result] = await chrome.scripting.executeScript({
    target: { tabId: m.tabId },
    func: () => !!document.querySelector("[data-to-figma-overlay]"),
  });
  if (!result?.result || !result.documentId)
    throw Error("Reopen the picker on the target tab.");
  const next: Pair = {
    endpoint,
    token: m.token,
    workerId: crypto.randomUUID(),
    tabId: m.tabId,
    documentId: result.documentId,
    url,
    key: await routeKey(tab.url),
  };
  await live(next);
  if (
    (await heartbeat(next, [{ key: next.key, tabId: next.tabId, url }]))
      .protocol !== 2
  )
    throw Error("Bridge version mismatch. Update the launcher.");
  await reset("Reconnecting");
  pair = next;
  await chrome.storage.session.set({ pair });
  await chrome.alarms.create(alarm, { periodInMinutes: 0.5 });
  status = "Paired. Close this window and leave the picker open.";
  void poll();
  return { status };
}
/** Sessions live in the worker; the picker only renders their state. */
type SessionEntry = {
  session: CaptureSession;
  nodeId: string;
  documentId?: string;
  tabId: number;
  touched: number;
};
const sessions = new Map<string, SessionEntry>();
const SESSION_TTL = 15 * 60 * 1000;
function sweep() {
  const now = Date.now();
  for (const [id, entry] of sessions)
    if (now - entry.touched > SESSION_TTL) sessions.delete(id);
}
function describeSession(entry: SessionEntry) {
  return entry.session.viewports.map((v) => ({
    id: v.id,
    label: v.label,
    state: v.state,
    resolved: v.resolved,
    ...(v.measured ? { measured: v.measured } : {}),
    ...(v.method ? { method: v.method } : {}),
    ...(v.reason ? { reason: v.reason } : {}),
  }));
}

/**
 * The picker's own responsive job. It uses the same engine, lock and
 * request-scoped restoration record as the bridge job, and keeps one session so a
 * retry replaces a single viewport instead of discarding the finished ones.
 */
async function runSessionJob(
  port: chrome.runtime.Port,
  msg: any,
  sender: chrome.runtime.MessageSender,
  signal: AbortSignal,
) {
  const post = (data: object) => {
    try {
      port.postMessage(data);
    } catch {
      /*port closed*/
    }
  };
  const tabId = sender.tab!.id!,
    url = sender.tab!.url!;
  try {
    sweep();
    await ready;
    const channel: Channel = {
      tabId,
      documentId: sender.documentId,
      key: await routeKey(url),
      url: sanitizeSourceUrl(url),
    };
    const sessionId = String(msg.sessionId || "");
    if (!sessionId) throw Error("Missing capture session identifier.");
    let entry = sessions.get(sessionId);
    if (msg.type === "start") {
      if (entry && Object.keys(entry.session.results).length)
        throw Error(
          "That capture session already finished. Start a new capture.",
        );
      const metrics = await readMetrics(channel);
      const current = {
        width: metrics.innerWidth,
        height: metrics.innerHeight,
      };
      const validated = validateViewports(
        Array.isArray(msg.viewports) ? msg.viewports : [],
        current,
      );
      if (!validated.ok) throw Error(validated.error);
      const scope: Scope =
        msg.scope && typeof msg.scope === "object"
          ? msg.scope
          : { mode: "full", targets: [] };
      const options = msg.options || {};
      const config: CaptureConfig = {
        sessionId,
        documentId: sender.documentId,
        sourceUrl: sanitizeSourceUrl(url),
        routeKey: channel.key,
        scope,
        includeScrollable: options.includeScrollable !== false,
        ...(options.depth === "quick" || options.depth === "deep" ? { depth: options.depth } : {}),
        ...(typeof options.deepCapture === "boolean" ? { deepCapture: options.deepCapture } : {}),
        ...(typeof options.includeHorizontalScrollables === "boolean"
          ? { includeHorizontalScrollables: options.includeHorizontalScrollables }
          : {}),
        ...(typeof options.includeVerticalScrollables === "boolean"
          ? { includeVerticalScrollables: options.includeVerticalScrollables }
          : {}),
        ...(typeof options.loadLazyContent === "boolean" ? { loadLazyContent: options.loadLazyContent } : {}),
        ...(typeof options.generatePrototype === "boolean"
          ? { generatePrototype: options.generatePrototype }
          : {}),
        ...(typeof options.preserveScroll === "boolean"
          ? { preserveScroll: options.preserveScroll }
          : {}),
        ...(Number(options.maxScrollSteps) > 0 ? { maxScrollSteps: Number(options.maxScrollSteps) } : {}),
        ...(Number(options.maxScrollDurationMs) > 0
          ? { maxScrollDurationMs: Number(options.maxScrollDurationMs) }
          : {}),
        ...(Number(options.maxScrollItems) > 0 ? { maxScrollItems: Number(options.maxScrollItems) } : {}),
        maxScrollExtent: Math.max(
          400,
          Number(options.maxScrollExtent) || 12000,
        ),
        maxNodes: Math.max(50, Number(options.maxNodes) || 2500),
        allowFrame: !!options.allowFrame,
        ...(options.captureMapStates ? { captureMapStates: true } : {}),
        ...(Number(options.maxMapStates) > 0
          ? { maxMapStates: Number(options.maxMapStates) }
          : {}),
        ...(options.privacy ? { privacy: options.privacy } : {}),
        viewports: validated.viewports,
        multiPage: options.multiPage,
      };
      entry = {
        session: newSession(config, current),
        nodeId: String(msg.ownerId || sessionId),
        documentId: sender.documentId,
        tabId,
        touched: Date.now(),
      };
      sessions.set(sessionId, entry);
    } else if (!entry) {
      post({
        type: "error",
        message: "The capture session expired. Start a new capture.",
      });
      return;
    }
    if (
      entry.tabId !== tabId ||
      entry.documentId !== sender.documentId ||
      entry.session.config.routeKey !== channel.key
    )
      throw Error("Source document changed. Start a new capture.");
    const session = entry.session;
    const retryAll = msg.type === "start";
    const wantedIds = retryAll
      ? session.viewports.map((v) => v.id)
      : Array.isArray(msg.ids)
        ? msg.ids.map(String)
        : [];
    const plan = session.viewports.filter(
      (v) => wantedIds.includes(v.id) && (retryAll || !session.results[v.id]),
    );
    if (!plan.length) {
      post({ type: "error", message: "Nothing left to capture." });
      return;
    }
    post({ type: "session", viewports: describeSession(entry) });
    const outcome = await captureViewports(
      channel,
      {
        sessionId,
        ownerId: entry.nodeId,
        viewports: plan.map((v) => ({
          id: v.id,
          label: v.label,
          width: v.width,
          height: v.height,
          resolved: v.resolved,
        })),
        scope: session.config.scope,
        options: {
          includeScrollable: session.config.includeScrollable,
          ...(session.config.depth ? { depth: session.config.depth } : {}),
          ...(typeof session.config.deepCapture === "boolean"
            ? { deepCapture: session.config.deepCapture }
            : {}),
          ...(typeof session.config.includeHorizontalScrollables === "boolean"
            ? { includeHorizontalScrollables: session.config.includeHorizontalScrollables }
            : {}),
          ...(typeof session.config.includeVerticalScrollables === "boolean"
            ? { includeVerticalScrollables: session.config.includeVerticalScrollables }
            : {}),
          ...(typeof session.config.loadLazyContent === "boolean"
            ? { loadLazyContent: session.config.loadLazyContent }
            : {}),
          ...(typeof session.config.generatePrototype === "boolean"
            ? { generatePrototype: session.config.generatePrototype }
            : {}),
          ...(typeof session.config.preserveScroll === "boolean"
            ? { preserveScroll: session.config.preserveScroll }
            : {}),
          ...(session.config.maxScrollSteps ? { maxScrollSteps: session.config.maxScrollSteps } : {}),
          ...(session.config.maxScrollDurationMs
            ? { maxScrollDurationMs: session.config.maxScrollDurationMs }
            : {}),
          ...(session.config.maxScrollItems ? { maxScrollItems: session.config.maxScrollItems } : {}),
          maxScrollExtent: session.config.maxScrollExtent,
          maxNodes: session.config.maxNodes,
          allowFrame: session.config.allowFrame,
          captureMapStates: session.config.captureMapStates,
          maxMapStates: session.config.maxMapStates,
          ...(session.config.privacy ? { privacy: session.config.privacy } : {}),
        },
        existingResults: session.results,
      },
      {
        progress: (text, id) =>
          post({ type: "progress", text, ...(id ? { id } : {}) }),
        state: (id, state, detail) =>
          post({ type: "state", id, state, ...(detail || {}) }),
        captured: (id, result) => {
          entry!.session = applyResults(
            entry!.session,
            { [id]: result },
            {},
            [],
          );
          entry!.touched = Date.now();
          post({ type: "session", viewports: describeSession(entry!) });
        },
        failed: (id, reason) =>
          post({ type: "state", id, state: "failed", reason }),
      },
      signal,
    );
    if (outcome.busy) {
      post({ type: "busy", message: outcome.busy.message });
      return;
    }
    entry.session = applyResults(
      entry.session,
      outcome.results,
      outcome.failures,
      outcome.cancelled,
    );
    entry.session.restoration = outcome.restoration;
    entry.touched = Date.now();
    const raw = sessionBundle(entry.session);
    if (!raw) {
      post({
        type: "done",
        sessionId,
        bytes: 0,
        viewports: describeSession(entry),
        failed: failedViewports(entry.session).map(
          (v) => `${v.label} — ${v.reason ?? "failed"}`,
        ),
        cancelled: outcome.cancelled,
        restoration: outcome.restoration,
      });
      return;
    }
    const header = payloadHeader(raw);
    post({ type: "payload-start", ...header });
    // The transfer continues even after a cancel: results that finished are not lost.
    for (const chunk of chunkText(raw, 1024 * 1024)) {
      post({ type: "payload-chunk", data: chunk });
      await new Promise((r) => setTimeout(r, 0));
    }
    post({
      type: "done",
      sessionId,
      ...header,
      captured: capturedCount(entry.session),
      viewports: describeSession(entry),
      failed: failedViewports(entry.session).map(
        (v) => `${v.label} — ${v.reason ?? "failed"}`,
      ),
      cancelled: outcome.cancelled,
      restoration: outcome.restoration,
    });
  } catch (e) {
    post({
      type: "error",
      message:
        (e instanceof Error ? e.message : String(e)) +
        (signal.aborted ? " Capture cancelled." : ""),
    });
  } finally {
    try {
      port.disconnect();
    } catch {
      /*already gone*/
    }
  }
}

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== "viewport-job") return;
  const sender = port.sender;
  if (
    sender?.id !== chrome.runtime.id ||
    sender.frameId !== 0 ||
    sender.tab?.id === undefined ||
    !sender.tab.url ||
    !/^(https?|file):/.test(sender.tab.url)
  ) {
    port.disconnect();
    return;
  }
  const controller = new AbortController();
  let started = false;
  let activeSession: string | undefined;
  port.onDisconnect.addListener(() => controller.abort());
  port.onMessage.addListener((message: any) => {
    if (message?.type === "cancel") {
      if (message.sessionId === activeSession) controller.abort();
      return;
    }
    if (message?.type === "discard") {
      if (typeof message.sessionId === "string")
        sessions.delete(message.sessionId);
      return;
    }
    if (!["start", "retry"].includes(message?.type) || started) return;
    started = true;
    activeSession = message.sessionId;
    void runSessionJob(port, message, sender, controller.signal);
  });
});

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id !== chrome.runtime.id) return;
  if (message?.type === "read-rendered-surface") {
    void readRenderedSurface(message, sender).then(reply, () => reply(null));
    return true;
  }
  if (
    [
      "pair-status",
      "pair-bridge",
      "unpair-bridge",
      "open-pair",
      "tab-inactive",
    ].includes(message?.type)
  ) {
    void pairing(message, sender).then(reply, (e) =>
      reply({ status: e instanceof Error ? e.message : "Pairing failed" }),
    );
    return true;
  }
  if (message?.type === "read-file-image" && typeof message.url === "string") {
    void readFileImage(message.url, sender).then(reply, () => reply(null));
    return true;
  }

  if (
    message?.type !== "open-copy" ||
    !/^\d+(?:-\d+){3}$/.test(message.nonce) ||
    sender.frameId !== 0 ||
    sender.tab?.id === undefined
  ) {
    return;
  }
  const rawContext = message.context && typeof message.context === "object" ? message.context : {};
  const context = {
    title: typeof rawContext.title === "string" ? rawContext.title.slice(0, 120) : "",
    route:
      rawContext.route === "quick" || rawContext.route === "plugin"
        ? rawContext.route
        : undefined,
  };
  chrome.windows
    .create({
      url:
        chrome.runtime.getURL("copy.html") +
        "#" +
        sender.tab.id +
        "/" +
        message.nonce +
        "/" +
        encodeURIComponent(JSON.stringify(context)),
      type: "popup",
      width: 425,
      height: 292,
      focused: true,
    })
    .then(
      () => reply(true),
      () => reply(false),
    );
  return true;
});

let surfaceQueue: Promise<unknown> = Promise.resolve();
let lastScreenshot = -Infinity;
const tabActivity = new Map<number, object>();
chrome.tabs.onActivated.addListener(({ windowId }) => tabActivity.set(windowId, {}));
chrome.windows.onRemoved.addListener((id) => tabActivity.delete(id));

function readRenderedSurface(message: { requestId: string; crop: unknown }, sender: chrome.runtime.MessageSender) {
  const tab = sender.tab;
  const job = tab?.id === undefined ? undefined : surfaceJobs.get(tab.id);
  if (!tab || tab.id === undefined || !job || sender.frameId !== 0 || !sender.documentId ||
      (job.channel.documentId && job.channel.documentId !== sender.documentId) ||
      job.requestId !== message.requestId || job.signal.aborted ||
      !validSurfaceCrop(message.crop as Parameters<typeof validSurfaceCrop>[0])) return Promise.resolve(null);
  const crop = message.crop as Parameters<typeof cropSurfacePng>[1];
  const current = async () => {
    if (job.signal.aborted || surfaceJobs.get(tab.id!) !== job) return false;
    const [active] = await chrome.tabs.query({ active: true, windowId: tab.windowId });
    return active?.id === tab.id && !!active.url && /^(https?|file):/.test(active.url) &&
      (await routeKey(active.url)) === job.channel.key;
  };
  const task = surfaceQueue.then(async () => {
    const delay = 550 - (performance.now() - lastScreenshot);
    if (delay > 0) await new Promise((done) => setTimeout(done, delay));
    const activity = tabActivity.get(tab.windowId);
    if (!(await current()) || activity !== tabActivity.get(tab.windowId)) return null;
    lastScreenshot = performance.now();
    const png = await chrome.tabs.captureVisibleTab(tab.windowId, { format: "png" });
    if (!(await current()) || activity !== tabActivity.get(tab.windowId)) return null;
    const live = await chrome.tabs.sendMessage(tab.id!, {
      type: "confirm-rendered-surface",
      requestId: job.requestId,
    }, { documentId: sender.documentId });
    if (!live?.ok || job.signal.aborted) return null;
    const bytes = await cropSurfacePng(png, crop);
    return bytes && !job.signal.aborted ? toBase64(bytes) : null;
  });
  surfaceQueue = task.catch(() => {});
  return task;
}
