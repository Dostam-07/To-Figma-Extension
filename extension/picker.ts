import { routeKey } from "../shared/identity";
import { copyCapture, copyQuickToFigma, type TransferResult } from "./transfer";
import type { FigmaClipboardResult } from "../shared/figma-kiwi";
import {
  estimateQuickCopyBudget,
  formatCopyCta,
  transferRouteForSizes,
  type CopySessionState,
} from "../shared/copy-cta";
import { renderDockTemplate, attachDockChrome } from "./ui/dock";
import {
  createToastController,
  readableElementLabel,
  renderAssetsPanel,
  renderColorsPanel,
  renderCopySizeChips,
  renderInspectorContent,
  renderResponsiveCards,
  renderWarningsDetails,
} from "./ui/panels";
import type { LengthUnit } from "./toolkit/inspector";
import { computeDistanceGuides, getBoxRegion } from "./toolkit/measure";
import { formatTokensExport, type ColorTokenInventory } from "./toolkit/tokens";
import { triggerAssetDownload, type PageAsset } from "./toolkit/assets";
import { inspectElementAnimations } from "./toolkit/animation";
import {
  generateCodeSnippet,
  type CodeExportFormat,
} from "./toolkit/code-export";
import {
  clearNonFavoriteHistory,
  DEFAULT_SHORTCUTS,
  deleteHistoryEntry,
  loadHistory,
  loadOnboardingSeen,
  loadShortcuts,
  markOnboardingSeen,
  saveHistoryEntry,
  saveShortcuts,
  toggleHistoryFavorite,
  type CaptureHistoryEntry,
  type ShortcutConfig,
} from "./toolkit/history";
import {
  captureSelection,
  discoverBreakpoints,
  type CaptureOptions,
} from "./capture";
import { combineCaptureVariants } from "../shared/bundle";
import { captureViewportInIframe } from "./responsive-frame";
import {
  unpack,
  sanitizeSourceUrl,
  type Capture,
  type Layer,
} from "../shared/schema";
import {
  payloadBytes,
  prefix,
  transferRoute,
  verifyPayload,
  type PayloadHeader,
} from "../shared/transfer";
import {
  DEFAULT_CAPTURE_VIEWPORTS,
  VIEWPORT_PRESETS,
  viewportRequest,
  viewportSummary,
  type ViewportRequest,
} from "../shared/viewports";
import { resolveTarget, targetRef } from "./element-target";
import {
  configKey,
  requestOptions,
  type CaptureConfig,
  type Scope,
  type TargetRef,
} from "../shared/session";

const scope = globalThis as typeof globalThis & { stopPicker?: () => void };
scope.stopPicker?.();

const host = document.createElement("div");
host.setAttribute("data-to-figma-overlay", "");
host.style.cssText =
  "all:initial!important;position:fixed!important;inset:0!important;pointer-events:none!important;z-index:2147483647!important";
host.setAttribute("data-theme", "dark");
const shadow = host.attachShadow({ mode: "closed" });
shadow.innerHTML = renderDockTemplate();
document.documentElement.append(host);

const get = <T extends HTMLElement = HTMLElement>(selector: string) =>
  shadow.querySelector<T>(selector)!;
const btn = (id: string) => get<HTMLButtonElement>(`#${id}`);

const toast = createToastController(shadow);
const box = get("#box");
const hoverBox = get("#hover-box");
const parentBox = get("#parent-box");
const multiBox = get("#multi");
const hud = get("#hud");
const scrollTag = get("#scroll-tag");
const bpInfo = get("#bp-info");
const scrollOpt = get<HTMLInputElement>("#scroll-opt");
const maxScrollEl = get<HTMLInputElement>("#max-scroll");
const maxNodesEl = get<HTMLInputElement>("#max-nodes");
const allowFrameInput = get<HTMLInputElement>("#allow-frame");
const mapStatesInput = get<HTMLInputElement>("#map-states");
const hiddenOpacityInput = get<HTMLInputElement>("#opt-hidden-opacity0");
const copyPrimary = btn("copy-primary");
const copyChevron = btn("copy-chevron");
const retryFailedButton = btn("retry-failed");
const frameRetryButton = btn("frame-retry");
const recaptureButton = btn("recapture");
const discardButton = btn("discard");
const downloadButton = btn("download");

let target: Element | undefined;
let hovered: Element | undefined;
let locked = false;
let selectMode = true;
let measureMode = false;
let inspectorTab: "el" | "page" = "el";
let inspectorUnit: LengthUnit = "px";
let assetFilter: "all" | "img" | "svg" | "background" = "all";
let colorInventory: ColorTokenInventory | undefined;
let discoveredAssets: PageAsset[] = [];
let activeCodeFormat: CodeExportFormat = "html-css";
let activeShortcuts: ShortcutConfig = { ...DEFAULT_SHORTCUTS };
let cachedHistory: CaptureHistoryEntry[] = [];
let lastFailedTransfer: "quick" | "bundle" | null = null;
let pointerX = 0;
let pointerY = 0;
let drawQueued = false;

let payload = "";
let lastData: Capture | undefined;
let lastKiwiResult: FigmaClipboardResult | undefined;
let lastTransferSucceeded = false;
let activeViewportIndex = 1;
let quickKey = "";
let lastSurfacePending = false;
let assetRevision = 0;
let job: AbortController | undefined;
let transferAbort: AbortController | undefined;
let running = false;
let sessionPort: chrome.runtime.Port | undefined;
let sessionCancelHook: (() => void) | undefined;
let retryIds: string[] = [];

const extras: Element[] = [];
const history: Element[] = [];
const lifetime = new AbortController();

type RecordingVariant = {
  id: string;
  label: string;
  state: string;
  capture: Capture;
  layers: Map<Element, Layer>;
  signature: string;
};
type RecordingTransition = {
  fromVariant: number;
  variant: number;
  layerPath: number[];
  trigger: "ON_CLICK" | "ON_HOVER" | "ON_PRESS" | "ON_FOCUS";
  action: "NAVIGATE";
  state?: string;
  label: string;
  delayMs?: number;
};
type RecordAction = {
  trigger: "ON_CLICK" | "ON_HOVER" | "ON_PRESS" | "ON_FOCUS";
  sourceVariant: number;
  layerPath: number[] | undefined;
  label: string;
  target: Element;
  delayMs?: number;
};
let recording = false;
let recordingReady = false;
let recordingBusy = false;
let recordingTarget: Element | undefined;
let recordingScope: ScopeMode = "element";
let recordingBase: Capture | undefined;
let recordingBaseLayers: Map<Element, Layer> | undefined;
let recordingBaseSignature = "";
let recordingVariants: RecordingVariant[] = [];
let recordingTransitions: RecordingTransition[] = [];
let recordingCurrent:
  | {
      variant: number;
      capture: Capture;
      layers: Map<Element, Layer>;
      signature: string;
    }
  | undefined;
const recordingSigToVariant = new Map<string, number>();
let recordingPrevSelectMode = true;
let recordingSeq = 0;
let recordingCaptureAbort: AbortController | undefined;
let pendingClickAction: RecordAction | undefined;
let pendingHoverAction: RecordAction | undefined;
let clickRecordTimer: ReturnType<typeof setTimeout> | undefined;
let hoverRecordTimer: ReturnType<typeof setTimeout> | undefined;
let pendingAfterBusy: RecordAction | undefined;
let safetyNoticeShown = false;

const makeId = () =>
  typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : Array.from(crypto.getRandomValues(new Uint32Array(4))).join("-");
const ownerId = makeId();

type ScopeMode = "element" | "full" | "visible";
type CopyMode = "plugin" | "quick";
type Prefs = {
  selected: string[];
  sizes: Record<string, [number, number]>;
  custom: { on: boolean; width: number; height: number };
  scope: ScopeMode;
  copyMode: CopyMode;
  fontMode: "original" | "arial";
  fontModeExplicit: boolean;
  includeHiddenOpacity0: boolean;
  includeScrollable: boolean;
  includeHorizontalScrollables: boolean;
  includeVerticalScrollables: boolean;
  loadLazyContent: boolean;
  generatePrototype: boolean;
  preserveScroll: boolean;
  maxScrollExtent: number;
  maxNodes: number;
  maxScrollSteps: number;
  maxScrollDurationMs: number;
  maxScrollItems: number;
  allowFrame: boolean;
  mapStates: boolean;
  clipboardMB: number;
  showAllViewports: boolean;
  theme: "dark" | "light" | "system";
  prefsVersion?: number;
};

const prefs: Prefs = {
  selected: [...DEFAULT_CAPTURE_VIEWPORTS],
  sizes: Object.fromEntries(
    VIEWPORT_PRESETS.map((p) => [
      p.id,
      [p.width, p.height] as [number, number],
    ]),
  ),
  custom: { on: false, width: 1024, height: 1366 },
  scope: "element",
  copyMode: "quick",
  fontMode: "arial",
  fontModeExplicit: false,
  includeHiddenOpacity0: false,
  includeScrollable: true,
  includeHorizontalScrollables: true,
  includeVerticalScrollables: true,
  loadLazyContent: true,
  generatePrototype: true,
  preserveScroll: true,
  maxScrollExtent: 16000,
  maxNodes: 2500,
  maxScrollSteps: 64,
  maxScrollDurationMs: 45000,
  maxScrollItems: 500,
  // Multi-size captures use an independent live frame whenever the browser
  // window cannot reach a requested size; requiring an explicit opt-in made
  // every smaller display fail the first attempt.
  allowFrame: true,
  mapStates: false,
  clipboardMB: 24,
  showAllViewports: false,
  theme: "dark",
  prefsVersion: 3,
};

const breakpoints = discoverBreakpoints();
bpInfo.textContent = breakpoints.length
  ? `CSS Breakpoints: ${breakpoints.join("px, ")}px`
  : "CSS Breakpoints: none detected";

let saveTimer: ReturnType<typeof setTimeout> | undefined;
function flushPrefsNow() {
  if (!saveTimer || typeof chrome === "undefined" || !chrome.storage?.local)
    return;
  clearTimeout(saveTimer);
  saveTimer = undefined;
  const { scope: _nonPersistedScope, ...persisted } = prefs;
  void _nonPersistedScope;
  void chrome.storage.local.set({ capturePrefs: persisted }).catch(() => {});
}
function savePrefs() {
  if (typeof chrome === "undefined" || !chrome.storage?.local) return;
  clearTimeout(saveTimer);
  const { scope: _nonPersistedScope, ...persisted } = prefs;
  void _nonPersistedScope;
  saveTimer = setTimeout(() => {
    saveTimer = undefined;
    void chrome.storage.local
      .set({ capturePrefs: { ...persisted, prefsVersion: 3 } })
      .catch(() => {});
  }, 180);
}

// Single-popover coordinator
const POPOVER_BUTTONS: Record<string, string | null> = {
  "#popover-capture": "dock-brand",
  "#popover-copy": "copy-chevron",
  "#popover-responsive": "tool-responsive",
  "#popover-warnings": null,
  "#panel-inspector": "inspect",
  "#popover-colors": "tool-colors",
  "#popover-assets": "tool-assets",
  "#popover-more": "more-btn",
};

function closeAllPopovers(exceptSelector?: string) {
  for (const [popSel, triggerId] of Object.entries(POPOVER_BUTTONS)) {
    if (popSel === exceptSelector) continue;
    get(popSel).classList.remove("open");
    if (!triggerId) continue;
    const trigger = btn(triggerId);
    if (trigger.hasAttribute("aria-expanded"))
      trigger.setAttribute("aria-expanded", "false");
    else trigger.setAttribute("aria-pressed", "false");
  }
}

function positionFloatingPanels() {
  const dock = get("#to-figma-dock").getBoundingClientRect();
  if (!dock.width || !dock.height) return;
  const panels = Array.from(
    shadow.querySelectorAll<HTMLElement>(".popover.open:not(#panel-inspector)"),
  );
  const onboard = get("#onboard-bar");
  if (!onboard.hidden) panels.push(onboard);
  for (const panel of panels) {
    if (!panel.offsetWidth) continue;
    const gap = 8;
    const width = panel.offsetWidth;
    const left = Math.max(
      8,
      Math.min(
        window.innerWidth - width - 8,
        dock.left + dock.width / 2 - width / 2,
      ),
    );
    const spaceAbove = Math.max(0, dock.top - 16);
    const spaceBelow = Math.max(0, window.innerHeight - dock.bottom - 16);
    const below = spaceAbove < 160 && spaceBelow > spaceAbove;
    panel.style.left = `${Math.round(left)}px`;
    panel.style.transform = "none";
    if (below) {
      panel.style.top = `${Math.round(dock.bottom + gap)}px`;
      panel.style.bottom = "auto";
      panel.style.maxHeight = `${Math.max(100, Math.floor(spaceBelow))}px`;
    } else {
      panel.style.top = "auto";
      panel.style.bottom = `${Math.max(gap, Math.round(window.innerHeight - dock.top + gap))}px`;
      panel.style.maxHeight = `${Math.max(100, Math.floor(spaceAbove))}px`;
    }
  }
}

function togglePopover(popSel: string, triggerId: string | null): boolean {
  closeAllPopovers(popSel);
  const el = get(popSel);
  const open = el.classList.toggle("open");
  if (triggerId) {
    const trigger = btn(triggerId);
    if (trigger.hasAttribute("aria-expanded"))
      trigger.setAttribute("aria-expanded", String(open));
    else trigger.setAttribute("aria-pressed", String(open));
  }
  if (open) {
    positionFloatingPanels();
    requestAnimationFrame(positionFloatingPanels);
  }
  return open;
}

attachDockChrome(
  shadow,
  () => closeAllPopovers(),
  lifetime.signal,
  positionFloatingPanels,
);

function syncCopyModeMenu() {
  btn("quick-font-orig").setAttribute(
    "aria-pressed",
    String(prefs.fontMode === "original"),
  );
  btn("quick-font-arial").setAttribute(
    "aria-pressed",
    String(prefs.fontMode === "arial"),
  );
  const note = shadow.querySelector<HTMLElement>("#quick-font-note");
  if (note) {
    note.textContent =
      prefs.fontMode === "arial"
        ? "Arial is installed on Windows and macOS, so editable text pastes visibly in Figma."
        : "Keep original keeps site fonts; Figma may hide those text layers until you replace missing fonts.";
  }
}

function selectedViewports(): ViewportRequest[] {
  const list: ViewportRequest[] = [];
  if (prefs.selected.includes("current"))
    list.push(viewportRequest("current", "Current viewport", 0, 0));
  for (const preset of VIEWPORT_PRESETS) {
    if (!prefs.selected.includes(preset.id)) continue;
    const [w, h] = prefs.sizes[preset.id] ?? [preset.width, preset.height];
    list.push(viewportRequest(preset.id, preset.label, w, h));
  }
  if (prefs.selected.includes("custom") && prefs.custom.on)
    list.push(
      viewportRequest(
        "custom",
        "Custom",
        prefs.custom.width,
        prefs.custom.height,
      ),
    );
  return list;
}

type SessionViewState = {
  id: string;
  label: string;
  state: import("../shared/session").ViewportState;
  resolved?: { width: number; height: number };
  measured?: { width: number; height: number };
  method?: string;
  reason?: string;
};
type CaptureState = {
  id: string;
  key: string;
  ownerId: string;
  viewports: SessionViewState[];
  bundle: string;
  bytes: number;
  failed: string[];
  cancelled: string[];
  restoration: string;
  complete: boolean;
};
let captureState: CaptureState | undefined;

function scopeOf(): Scope {
  const refs: TargetRef[] = [];
  const all = [target, ...extras].filter(
    (el): el is Element => !!el && el.isConnected,
  );
  if (prefs.scope === "element" || prefs.scope === "visible")
    for (const el of all) refs.push(targetRef(el));
  if (prefs.scope === "visible") refs.length = 0;
  return { mode: refs.length > 1 ? "multi" : prefs.scope, targets: refs };
}

function effectiveCopyMode(): CopyMode {
  return transferRouteForSizes(prefs.copyMode, selectedViewports().length);
}

function captureDepth(): "quick" | "deep" {
  return effectiveCopyMode() === "plugin" ? "deep" : "quick";
}

function privacyOptions() {
  return {
    redactEmails: get<HTMLInputElement>("#priv-emails").checked,
    redactTokens: get<HTMLInputElement>("#priv-tokens").checked,
  };
}

function captureRootsForScope(): Element[] {
  if (prefs.scope === "visible" || prefs.scope === "full") {
    return [document.body || document.documentElement];
  }
  return [target, ...extras].filter(
    (el): el is Element => !!el && el.isConnected,
  );
}

/** A real component selection, not the body placeholder used for page scopes. */
function componentTarget(): Element | undefined {
  return target &&
    target.isConnected &&
    target !== document.body &&
    target !== document.documentElement
    ? target
    : undefined;
}

function captureOptionsForScope(
  extra: Partial<CaptureOptions> = {},
): CaptureOptions {
  const request = configSnapshot(makeId());
  return Object.freeze({
    ...requestOptions(request),
    visible: request.scope.mode === "visible",
    requestId: request.sessionId,
    ...extra,
  });
}

function configSnapshot(
  sessionId = captureState?.id ?? makeId(),
): CaptureConfig {
  const viewports = selectedViewports();
  const deep = captureDepth() === "deep";
  return Object.freeze({
    sessionId,
    sourceUrl: sanitizeSourceUrl(location.href),
    routeKey: location.href,
    documentId: ownerId,
    assetRevision,
    scope: scopeOf(),
    includeScrollable: deep && prefs.includeScrollable,
    depth: deep ? "deep" : "quick",
    deepCapture: deep,
    includeHorizontalScrollables: deep && prefs.includeHorizontalScrollables,
    includeVerticalScrollables: deep && prefs.includeVerticalScrollables,
    loadLazyContent: deep && prefs.loadLazyContent,
    ...(deep
      ? {
          generatePrototype: prefs.generatePrototype,
          preserveScroll: prefs.preserveScroll,
        }
      : {}),
    maxScrollSteps: prefs.maxScrollSteps,
    maxScrollDurationMs: prefs.maxScrollDurationMs,
    maxScrollItems: prefs.maxScrollItems,
    maxScrollExtent: prefs.maxScrollExtent,
    maxNodes: prefs.maxNodes,
    allowFrame: prefs.allowFrame,
    captureMapStates: deep && prefs.mapStates,
    privacy: privacyOptions(),
    viewports: viewports.map((v) => ({
      id: v.id,
      label: v.label,
      width: v.width,
      height: v.height,
    })),
    // Capture settings
    fullPage: prefs.scope === "full",
    includeHiddenOpacity0: prefs.includeHiddenOpacity0,
    nestedScrollables:
      prefs.scope !== "visible" && deep && prefs.includeScrollable,
  });
}
const configFingerprint = () => configKey(configSnapshot());
const freshSession = () =>
  !!captureState && captureState.key === configFingerprint();
const capturedStates = () =>
  (captureState?.viewports ?? []).filter(
    (v) => v.state === "captured" || v.state === "partial" || v.state === "truncated",
  );

function deriveCopySessionState(): CopySessionState {
  if (running) return "capturing";
  const vps = selectedViewports();
  if (!vps.length) return "disabled";
  if (captureState) {
    const captured = capturedStates().length;
    const failedCount = captureState.viewports.filter(
      (v) => v.state === "failed",
    ).length;
    const cancelledCount = captureState.viewports.filter(
      (v) => v.state === "cancelled",
    ).length;
    const missingCount = failedCount + cancelledCount;
    if (!freshSession()) return "stale";
    if (
      captureState.viewports.some(
        (v) => v.state === "partial" || v.state === "truncated",
      ) ||
      (captured > 0 && missingCount > 0)
    )
      return "partial";
    if (captured === 0 && failedCount > 0) return "failed";
    if (captured === 0 && cancelledCount > 0) return "cancelled";
    if (lastTransferSucceeded) return "done";
    return "idle";
  }
  if (lastTransferSucceeded && freshSession()) return "done";
  if (prefs.scope === "element" && !componentTarget()) return "disabled";
  return "idle";
}

function updateDockStatus(ctaEffectiveRoute: CopyMode) {
  const statusEl = shadow.querySelector<HTMLElement>("#dock-status");
  if (!statusEl) return;
  let targetPart = "";
  if (prefs.scope === "full") {
    targetPart = `<strong>Selected: Full page</strong> (${document.documentElement.scrollWidth}×${document.documentElement.scrollHeight})`;
  } else if (prefs.scope === "visible") {
    targetPart = `<strong>Selected: Visible area</strong> (${window.innerWidth}×${window.innerHeight})`;
  } else if (target && target.isConnected) {
    const r = target.getBoundingClientRect();
    targetPart = `<strong>Selected: ${readableElementLabel(target)}</strong> · ${Math.round(r.width)}×${Math.round(r.height)}`;
  } else {
    targetPart = "<strong>Nothing selected:</strong> click an element";
  }
  const nextStep =
    ctaEffectiveRoute === "quick"
      ? "Quick Copy, then Ctrl/Cmd+V in Figma"
      : "Copy to Figma, then paste in To Figma plugin";
  statusEl.innerHTML = `${targetPart} · ${nextStep}`;
}

function toggleCopyChip(id: string) {
  if (running) return;
  clearRecordedStates(true);
  const idx = prefs.selected.indexOf(id);
  if (idx >= 0) prefs.selected.splice(idx, 1);
  else prefs.selected.push(id);
  if (id === "custom") {
    prefs.custom.on = prefs.selected.includes("custom");
    const customCheck = shadow.querySelector<HTMLInputElement>("#vp-custom-on");
    if (customCheck) customCheck.checked = prefs.custom.on;
  }
  savePrefs();
  renderViewportPopover();
}

function updateCopyControls() {
  const vps = selectedViewports();
  const currentTarget = componentTarget();
  const hasSelection = !!currentTarget;
  const state = deriveCopySessionState();
  const failedLabels = (captureState?.viewports ?? [])
    .filter((v) => v.state === "failed" || v.state === "cancelled")
    .map((v) => v.label);
  const cta = formatCopyCta({
    route: prefs.copyMode,
    scope: prefs.scope,
    viewportCount: vps.length,
    hasSelection,
    state,
    capturedCount: capturedStates().length,
    activeIndex: activeViewportIndex,
    failedLabels,
    hasBundle: !!(captureState?.bundle || payload),
  });

  const labelSpan = copyPrimary.querySelector("span")!;
  const runningLabel = "Capturing…";
  labelSpan.textContent = running ? runningLabel : cta.primaryLabel;
  copyPrimary.disabled = cta.primaryDisabled;
  copyPrimary.dataset.tip = `${running ? runningLabel : cta.primaryLabel} (Q)`;

  const panelGo = btn("copy-panel-go");
  panelGo.textContent = running ? runningLabel : cta.primaryLabel;
  panelGo.disabled = cta.primaryDisabled;

  // Step 1: scope controls
  btn("scope-element").setAttribute(
    "aria-checked",
    String(prefs.scope === "element"),
  );
  btn("scope-full").setAttribute(
    "aria-checked",
    String(prefs.scope === "full"),
  );
  btn("scope-visible").setAttribute(
    "aria-checked",
    String(prefs.scope === "visible"),
  );
  btn("scope-element").disabled = !hasSelection;
  const scopeHint = get("#copy-scope-hint");
  if (prefs.scope === "element") {
    if (currentTarget) {
      const r = currentTarget.getBoundingClientRect();
      scopeHint.textContent = `Component: ${readableElementLabel(currentTarget)} (${Math.round(r.width)}×${Math.round(r.height)})`;
    } else {
      scopeHint.textContent =
        "Click an element on the page to enable Component copy.";
    }
  } else if (prefs.scope === "full") {
    scopeHint.textContent = "Entire scrollable page will be captured.";
  } else {
    scopeHint.textContent = vps.length === 1 && vps[0].id === "current"
      ? `Current viewport (${window.innerWidth}×${window.innerHeight}) will be captured.`
      : "Captures the visible area at each selected size.";
  }

  // Step 2: route cards & sub-options
  const quickCard = get("#route-card-quick");
  const pluginCard = get("#route-card-plugin");
  const quickBtn = btn("mode-quick");
  const pluginBtn = btn("mode-plugin");
  quickCard.dataset.selected = String(cta.effectiveRoute === "quick");
  quickCard.dataset.disabled = String(cta.quickDisabled);
  quickBtn.disabled = cta.quickDisabled;
  quickBtn.setAttribute("aria-checked", String(cta.effectiveRoute === "quick"));
  const reasonEl = get("#quick-disabled-reason");
  reasonEl.hidden = !cta.quickDisabledReason;
  reasonEl.textContent = cta.quickDisabledReason ?? "";
  get("#quick-sub").hidden = cta.effectiveRoute !== "quick";

  pluginCard.dataset.selected = String(cta.effectiveRoute === "plugin");
  pluginBtn.setAttribute(
    "aria-checked",
    String(cta.effectiveRoute === "plugin"),
  );
  get("#adv-sub").hidden = !cta.sizeChipsVisible;
  if (cta.sizeChipsVisible) {
    renderCopySizeChips(
      shadow,
      prefs.selected,
      prefs.sizes,
      prefs.custom,
      toggleCopyChip,
    );
  }

  // P1-7: Upfront Full Page Quick Copy size estimate
  const budgetNote = get("#quick-budget-note");
  const budgetText = get("#quick-budget-text");
  const switchAdvBtn = btn("quick-switch-adv");
  if (cta.effectiveRoute === "quick" && prefs.scope === "full") {
    const domCount = document.body
      ? document.body.querySelectorAll("*").length
      : 0;
    const mediaCount = document.body
      ? document.body.querySelectorAll("img,svg,canvas").length
      : 0;
    const approxBytes = domCount * 1150 + mediaCount * 18000;
    const est = estimateQuickCopyBudget(
      domCount,
      approxBytes,
      prefs.maxNodes,
      prefs.clipboardMB * 1024 * 1024,
    );
    budgetNote.hidden = false;
    budgetNote.classList.toggle("warn", est.exceeds);
    budgetText.textContent =
      est.exceeds && est.reason
        ? `${est.label} · ${est.reason}`
        : `Full page estimate: ${est.label} (limit ${prefs.maxNodes.toLocaleString()} nodes / ${prefs.clipboardMB} MB)`;
    switchAdvBtn.hidden = !est.exceeds;
  } else {
    budgetNote.hidden = true;
    budgetNote.classList.remove("warn");
    switchAdvBtn.hidden = true;
  }

  get("#copy-panel-status").textContent = cta.panelStatus;
  updateRecordUi();
  updateDockStatus(cta.effectiveRoute);
  renderCaptureMenu();
}

type DeviceChoice = "desktop" | "tablet" | "mobile" | "current";

function currentDeviceChoice(): DeviceChoice | null {
  if (prefs.selected.length !== 1) return null;
  const id = prefs.selected[0];
  if (id === "current") return "current";
  if (id === "desktop") return "desktop";
  if (id === "tablet-portrait") return "tablet";
  if (id === "mobile") return "mobile";
  return null;
}

function renderCaptureMenu() {
  const pageChoice = btn("capture-page");
  const componentChoice = btn("capture-component");
  const currentTarget = componentTarget();
  const hasSelection = !!currentTarget;
  pageChoice.setAttribute("aria-pressed", String(prefs.scope === "full"));
  componentChoice.setAttribute(
    "aria-pressed",
    String(prefs.scope === "element" && hasSelection),
  );
  get("#capture-component-sub").textContent =
    prefs.scope === "element" && currentTarget
      ? `Selected: ${readableElementLabel(currentTarget).slice(0, 28)}`
      : "Pick an element on the page";

  const activeDevice = currentDeviceChoice();
  for (const [choice, id, presetId, fallback] of [
    ["desktop", "device-desktop", "desktop", [1920, 1080]],
    ["tablet", "device-tablet", "tablet-portrait", [768, 1024]],
    ["mobile", "device-mobile", "mobile", [390, 844]],
  ] as const) {
    const deviceBtn = btn(id);
    deviceBtn.setAttribute("aria-checked", String(activeDevice === choice));
    const small = deviceBtn.querySelector("small");
    if (small) {
      const [w, h] = prefs.sizes[presetId] ?? fallback;
      small.textContent = `${w}×${h}`;
    }
  }
  btn("device-current").setAttribute(
    "aria-pressed",
    String(activeDevice === "current"),
  );

  const vps = selectedViewports();
  const scopeText =
    prefs.scope === "full"
      ? "Full page"
      : prefs.scope === "visible"
        ? "Visible area"
        : hasSelection
          ? "Component"
          : "Nothing selected";
  const deviceText =
    vps.length === 1
      ? vps[0].id === "current"
        ? "Current viewport"
        : viewportSummary(vps[0])
      : vps.length > 1
        ? `${vps.length} screen sizes`
        : "No screen size";
  get("#capture-menu-summary").textContent = `${scopeText} · ${deviceText}`;
  get("#capture-device-summary").textContent =
    vps.length === 1
      ? vps[0].id === "current"
        ? `Current viewport · ${window.innerWidth}×${window.innerHeight}`
        : `${vps[0].label} · ${vps[0].width}×${vps[0].height}`
      : vps.length > 1
        ? `${vps.length} screen sizes selected`
        : "No screen size selected";

  const go = btn("capture-menu-go") as HTMLButtonElement;
  const needsElement = prefs.scope === "element" && !hasSelection;
  const label = copyPrimary.querySelector("span")?.textContent || "Copy";
  go.textContent = needsElement ? "Select an element first" : label;
  go.disabled = needsElement || copyPrimary.disabled;
}

function setDeviceChoice(device: DeviceChoice) {
  if (running) return;
  clearRecordedStates(true);
  const id =
    device === "desktop"
      ? "desktop"
      : device === "tablet"
        ? "tablet-portrait"
        : device === "mobile"
          ? "mobile"
          : "current";
  prefs.selected.splice(0, prefs.selected.length, id);
  prefs.custom.on = false;
  lastTransferSucceeded = false;
  savePrefs();
  renderViewportPopover();
  renderCaptureMenu();
  requestAnimationFrame(positionFloatingPanels);
}

function chooseCaptureScope(choice: "page" | "component") {
  if (running) return;
  if (choice === "page") {
    clearRecordedStates();
    prefs.scope = "full";
    extras.length = 0;
    history.length = 0;
    lastTransferSucceeded = false;
    updateCopyControls();
    void select(document.body || document.documentElement, false, true);
    renderCaptureMenu();
    requestAnimationFrame(positionFloatingPanels);
    return;
  }
  clearRecordedStates();
  prefs.scope = "element";
  extras.length = 0;
  history.length = 0;
  lastTransferSucceeded = false;
  // The full-page and visible scopes stage body as their target; switching to
  // component capture must not treat either the body or the document as one.
  if (target && !componentTarget()) {
    target = undefined;
    lastData = undefined;
    lastKiwiResult = undefined;
    payload = "";
    captureState = undefined;
    quickKey = "";
    draw();
  }
  selectMode = true;
  btn("tool-select").setAttribute("aria-pressed", "true");
  renderStates();
  updateCopyControls();
  closeAllPopovers();
  toast.show(
    componentTarget()
      ? "Capture component active — click another element or copy the selected one."
      : "Select mode active — click an element to capture it as a component.",
  );
}

function renderViewportPopover() {
  const customOn = shadow.querySelector<HTMLInputElement>("#vp-custom-on");
  const customW = shadow.querySelector<HTMLInputElement>("#vp-custom-w");
  const customH = shadow.querySelector<HTMLInputElement>("#vp-custom-h");
  if (customOn) customOn.checked = prefs.custom.on;
  if (customW) customW.value = String(prefs.custom.width);
  if (customH) customH.value = String(prefs.custom.height);
  renderResponsiveCards(
    shadow,
    prefs.showAllViewports,
    prefs.selected,
    prefs.sizes,
    () => {
      savePrefs();
      reflectViewportSelection();
    },
  );
  reflectViewportSelection();
}

function reflectViewportSelection() {
  const count = selectedViewports().length;
  if (
    count > 1 &&
    (recording || recordingVariants.length || recordingTransitions.length)
  ) {
    clearRecordedStates(true);
  }
  get("#vp-summary").textContent =
    count === 1 ? "1 selected" : `${count} selected`;
  for (const input of shadow.querySelectorAll<HTMLInputElement>(
    "#vp-grid [data-vp]",
  )) {
    const row = input.closest(".vp-row");
    row?.classList.toggle("selected", input.checked);
  }
  if (!running) updateCopyControls();
}

function renderStates() {
  const list = get("#vp-states");
  list.replaceChildren(
    ...(captureState?.viewports ?? []).map((v) => {
      const li = document.createElement("li");
      const badge = document.createElement("b");
      badge.className = v.state;
      badge.textContent = v.state;
      const text = document.createElement("span");
      const size = v.measured
        ? `${v.measured.width}×${v.measured.height}`
        : v.resolved
          ? `${v.resolved.width}×${v.resolved.height}`
          : "";
      text.textContent = `${v.label} ${size}${v.method === "live-iframe" ? " · reloaded" : ""}${v.reason ? " — " + v.reason : ""}`;
      li.append(badge, text);
      return li;
    }),
  );
  retryFailedButton.hidden = retryIds.length === 0;
  frameRetryButton.hidden = !(
    !prefs.allowFrame &&
    (captureState?.viewports ?? []).some(
      (v) =>
        (v.state === "failed" || v.state === "cancelled") &&
        /independent page reloads are off/i.test(v.reason ?? ""),
    )
  );
  frameRetryButton.disabled = running;
  recaptureButton.hidden = !(captureState && !running);
  discardButton.hidden = !captureState;
  downloadButton.classList.toggle(
    "disabled",
    !(payload || captureState?.bundle),
  );
}

function syncSettingsUi() {
  scrollOpt.checked = prefs.includeScrollable;
  maxScrollEl.value = String(prefs.maxScrollExtent);
  maxNodesEl.value = String(prefs.maxNodes);
  (get("#vp-custom-on") as HTMLInputElement).checked = prefs.custom.on;
  (get("#vp-custom-w") as HTMLInputElement).value = String(prefs.custom.width);
  (get("#vp-custom-h") as HTMLInputElement).value = String(prefs.custom.height);
  allowFrameInput.checked = prefs.allowFrame;
  mapStatesInput.checked = prefs.mapStates;
  hiddenOpacityInput.checked = prefs.includeHiddenOpacity0;
  const deepH = shadow.querySelector<HTMLInputElement>("#deep-horizontal");
  const deepV = shadow.querySelector<HTMLInputElement>("#deep-vertical");
  const deepLazy = shadow.querySelector<HTMLInputElement>("#deep-lazy");
  const deepProto = shadow.querySelector<HTMLInputElement>("#deep-prototype");
  const deepPreserve = shadow.querySelector<HTMLInputElement>(
    "#deep-preserve-scroll",
  );
  if (deepH) deepH.checked = prefs.includeHorizontalScrollables;
  if (deepV) deepV.checked = prefs.includeVerticalScrollables;
  if (deepLazy) deepLazy.checked = prefs.loadLazyContent;
  if (deepProto) deepProto.checked = prefs.generatePrototype;
  if (deepPreserve) deepPreserve.checked = prefs.preserveScroll;
  get<HTMLInputElement>("#clipboard-budget").value = String(prefs.clipboardMB);
  host.setAttribute("data-theme", prefs.theme);
  btn("theme-cycle").textContent =
    `Theme: ${prefs.theme[0].toUpperCase() + prefs.theme.slice(1)}`;
  syncCopyModeMenu();
}

function loadPrefs() {
  if (typeof chrome === "undefined" || !chrome.storage?.local) return;
  void chrome.storage.local
    .get("capturePrefs")
    .then((state) => {
      const saved = state?.capturePrefs as Partial<Prefs> | undefined;
      if (!saved || typeof saved !== "object" || running) return;
      let migrated = false;
      if (typeof saved.showAllViewports === "boolean")
        prefs.showAllViewports = saved.showAllViewports;
      if (
        Number.isInteger(saved.clipboardMB) &&
        saved.clipboardMB! >= 1 &&
        saved.clipboardMB! <= 128
      )
        prefs.clipboardMB = saved.clipboardMB!;
      if (Array.isArray(saved.selected))
        prefs.selected.splice(
          0,
          prefs.selected.length,
          ...saved.selected.filter((id) =>
            [
              ...VIEWPORT_PRESETS.map((p) => p.id),
              "current",
              "custom",
            ].includes(id),
          ),
        );
      if (saved.sizes && typeof saved.sizes === "object")
        for (const [id, pair] of Object.entries(saved.sizes))
          if (Array.isArray(pair) && pair.length === 2)
            prefs.sizes[id] = [Number(pair[0]) || 0, Number(pair[1]) || 0];
      if (
        (saved.prefsVersion ?? 0) < 3 &&
        prefs.sizes.desktop?.[0] === 1440 &&
        prefs.sizes.desktop?.[1] === 900
      ) {
        prefs.sizes.desktop = [1920, 1080];
        migrated = true;
      }
      if (saved.custom)
        prefs.custom = {
          on: !!saved.custom.on,
          width: Number(saved.custom.width) || 1024,
          height: Number(saved.custom.height) || 1366,
        };
      if (saved.copyMode === "plugin" || saved.copyMode === "quick")
        prefs.copyMode = saved.copyMode;
      // Older builds defaulted to the site's original fonts (or tried Inter,
      // which Figma Desktop does not resolve from a paste without a local
      // install). Migrate both to Arial; an explicit Keep original survives.
      if (
        saved.fontMode === "arial" ||
        (saved.fontMode as string | undefined) === "inter"
      ) {
        if ((saved.fontMode as string | undefined) === "inter") migrated = true;
        prefs.fontMode = "arial";
        prefs.fontModeExplicit = saved.fontModeExplicit === true;
      } else if (saved.fontMode === "original") {
        if (saved.fontModeExplicit !== true) migrated = true;
        prefs.fontMode = saved.fontModeExplicit === true ? "original" : "arial";
        prefs.fontModeExplicit = saved.fontModeExplicit === true;
      }
      if (typeof saved.includeHiddenOpacity0 === "boolean")
        prefs.includeHiddenOpacity0 = saved.includeHiddenOpacity0;
      if (typeof saved.includeScrollable === "boolean")
        prefs.includeScrollable = saved.includeScrollable;
      if (typeof saved.includeHorizontalScrollables === "boolean")
        prefs.includeHorizontalScrollables = saved.includeHorizontalScrollables;
      if (typeof saved.includeVerticalScrollables === "boolean")
        prefs.includeVerticalScrollables = saved.includeVerticalScrollables;
      if (typeof saved.loadLazyContent === "boolean")
        prefs.loadLazyContent = saved.loadLazyContent;
      if (typeof saved.generatePrototype === "boolean")
        prefs.generatePrototype = saved.generatePrototype;
      if (typeof saved.preserveScroll === "boolean")
        prefs.preserveScroll = saved.preserveScroll;
      if (Number(saved.maxScrollExtent) >= 400)
        prefs.maxScrollExtent = Number(saved.maxScrollExtent);
      if (Number(saved.maxNodes) >= 50) prefs.maxNodes = Number(saved.maxNodes);
      if (Number(saved.maxScrollSteps) >= 1)
        prefs.maxScrollSteps = Number(saved.maxScrollSteps);
      if (Number(saved.maxScrollDurationMs) >= 100)
        prefs.maxScrollDurationMs = Number(saved.maxScrollDurationMs);
      if (Number(saved.maxScrollItems) >= 1)
        prefs.maxScrollItems = Number(saved.maxScrollItems);
      // Builds before v2 stored allowFrame=false by default, which made
      // multi-size capture fail on displays smaller than Desktop. Migrate
      // that legacy default once; a later explicit toggle is preserved.
      if ((saved.prefsVersion ?? 0) >= 2) {
        if (typeof saved.allowFrame === "boolean")
          prefs.allowFrame = saved.allowFrame;
      } else {
        if (saved.allowFrame !== true) migrated = true;
        prefs.allowFrame = true;
      }
      if (typeof saved.mapStates === "boolean")
        prefs.mapStates = saved.mapStates;
      if (
        saved.theme === "dark" ||
        saved.theme === "light" ||
        saved.theme === "system"
      )
        prefs.theme = saved.theme;
      if (migrated) savePrefs();
      renderViewportPopover();
      syncSettingsUi();
      updateCopyControls();
    })
    .catch(() => {});
}

function notifyWorkerActive(active: boolean) {
  if (typeof chrome !== "undefined" && chrome.runtime?.sendMessage) {
    chrome.runtime
      .sendMessage({
        type: active ? "tab-active" : "tab-inactive",
        url: sanitizeSourceUrl(location.href),
        title: document.title.slice(0, 120),
      })
      .catch(() => {});
  }
}
notifyWorkerActive(true);

function stop() {
  if (recording) finishRecording(false, true);
  resetRecordingTimers();
  recordingCaptureAbort?.abort();
  flushPrefsNow();
  notifyWorkerActive(false);
  lifetime.abort();
  job?.abort();
  transferAbort?.abort();
  sessionPort?.disconnect();
  host.remove();
  payload = "";
  lastData = undefined;
  quickKey = "";
  lastSurfacePending = false;
  delete scope.stopPicker;
}
scope.stopPicker = stop;

function smartTarget(raw: Element, exact: boolean): Element {
  const svg = raw.closest("svg");
  if (svg && svg !== raw) return svg;
  if (!exact) {
    const action = raw.closest("button, a, [role=button]");
    if (
      action &&
      action !== raw &&
      !raw.matches("h1,h2,h3,h4,h5,h6,article,section,header,main")
    )
      return action;
  }
  return raw;
}

function visibleParent(el: Element | null | undefined): Element | null {
  let cur = el?.parentElement ?? null;
  while (cur && getComputedStyle(cur).display === "contents")
    cur = cur.parentElement;
  return cur;
}

function place(el: HTMLElement, rect: DOMRect) {
  Object.assign(el.style, {
    display: "block",
    left: `${rect.left}px`,
    top: `${rect.top}px`,
    width: `${rect.width}px`,
    height: `${rect.height}px`,
  });
}

function copyTextSnippet(value: string, label: string) {
  if (!navigator.clipboard?.writeText) return;
  void navigator.clipboard
    .writeText(value)
    .then(() => toast.show(`Copied ${label}.`))
    .catch(() => toast.show(`Copy failed for ${label}.`));
}

function downloadCodeSnippet(value: string, format: CodeExportFormat): void {
  const ext =
    format === "svg"
      ? "svg"
      : format === "json"
        ? "json"
        : format === "tailwind" || format === "react-tailwind"
          ? "html"
          : "js";
  const blob = new Blob([value], {
    type: format === "json" ? "application/json" : "text/plain;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `to-figma-code-${Date.now()}.${ext}`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  toast.show(`Downloaded ${format} code.`);
}

function renderMeasureOverlay(
  active: Element | undefined,
  inspectEl: Element | null,
) {
  const svg = get("#measure-svg");
  if (!measureMode || !active) {
    svg.style.display = "none";
    svg.replaceChildren();
    return;
  }
  svg.style.display = "block";
  const ns = "http://www.w3.org/2000/svg";
  const frag = document.createDocumentFragment();
  const aRect = active.getBoundingClientRect();
  const bRect =
    inspectEl && inspectEl !== active
      ? inspectEl.getBoundingClientRect()
      : null;
  const boxInfo = getBoxRegion(active);

  const addRect = (
    x: number,
    y: number,
    w: number,
    h: number,
    fill: string,
    stroke = "none",
  ) => {
    if (w <= 0 || h <= 0) return;
    const rect = document.createElementNS(ns, "rect");
    rect.setAttribute("x", String(x));
    rect.setAttribute("y", String(y));
    rect.setAttribute("width", String(w));
    rect.setAttribute("height", String(h));
    rect.setAttribute("fill", fill);
    if (stroke !== "none") {
      rect.setAttribute("stroke", stroke);
      rect.setAttribute("stroke-width", "1");
    }
    frag.append(rect);
  };

  const [mt, mr, mb, ml] = boxInfo.margin;
  const [pt, pr, pb, pl] = boxInfo.padding;
  const r0 = boxInfo.rect;
  if (mt > 0)
    addRect(r0.left, r0.top - mt, r0.width, mt, "rgba(237,121,95,0.22)");
  if (mb > 0)
    addRect(r0.left, r0.top + r0.height, r0.width, mb, "rgba(237,121,95,0.22)");
  if (ml > 0)
    addRect(r0.left - ml, r0.top, ml, r0.height, "rgba(237,121,95,0.22)");
  if (mr > 0)
    addRect(r0.left + r0.width, r0.top, mr, r0.height, "rgba(237,121,95,0.22)");
  if (pt > 0) addRect(r0.left, r0.top, r0.width, pt, "rgba(245,158,11,0.18)");
  if (pb > 0)
    addRect(
      r0.left,
      r0.top + r0.height - pb,
      r0.width,
      pb,
      "rgba(245,158,11,0.18)",
    );
  if (pl > 0)
    addRect(
      r0.left,
      r0.top + pt,
      pl,
      Math.max(0, r0.height - pt - pb),
      "rgba(245,158,11,0.18)",
    );
  if (pr > 0)
    addRect(
      r0.left + r0.width - pr,
      r0.top + pt,
      pr,
      Math.max(0, r0.height - pt - pb),
      "rgba(245,158,11,0.18)",
    );

  const addLine = (
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    color: string,
    dash?: string,
  ) => {
    const line = document.createElementNS(ns, "line");
    line.setAttribute("x1", String(x1));
    line.setAttribute("y1", String(y1));
    line.setAttribute("x2", String(x2));
    line.setAttribute("y2", String(y2));
    line.setAttribute("stroke", color);
    line.setAttribute("stroke-width", dash ? "1" : "1.5");
    if (dash) line.setAttribute("stroke-dasharray", dash);
    frag.append(line);
  };
  addLine(
    pointerX,
    0,
    pointerX,
    window.innerHeight,
    "rgba(237,121,95,0.24)",
    "3 3",
  );
  addLine(
    0,
    pointerY,
    window.innerWidth,
    pointerY,
    "rgba(237,121,95,0.24)",
    "3 3",
  );

  if (bRect) {
    const { segments, guides } = computeDistanceGuides(aRect, bRect);
    for (const g of guides) {
      if (g.axis === "x")
        addLine(g.pos, g.start, g.pos, g.end, "#a3a3a3", "4 3");
      else addLine(g.start, g.pos, g.end, g.pos, "#a3a3a3", "4 3");
    }
    for (const seg of segments) {
      addLine(seg.x1, seg.y1, seg.x2, seg.y2, "#ED795F");
      const mx = (seg.x1 + seg.x2) / 2;
      const my = (seg.y1 + seg.y2) / 2;
      addRect(mx - 20, my - 10, 40, 20, "#1C1C1C", "#ED795F");
      const txt = document.createElementNS(ns, "text");
      txt.setAttribute("x", String(mx));
      txt.setAttribute("y", String(my + 4));
      txt.setAttribute("text-anchor", "middle");
      txt.setAttribute("fill", "#F5F5F5");
      txt.setAttribute("font-size", "11");
      txt.textContent = seg.label;
      frag.append(txt);
    }
  }
  svg.replaceChildren(frag);
}

function draw() {
  const active = target;
  const selBar = get("#sel-bar");
  if (active) {
    const r = active.getBoundingClientRect();
    place(box, r);
    const cs = getComputedStyle(active);
    const hScroll =
      active.scrollWidth > active.clientWidth + 1 &&
      /auto|scroll/.test(cs.overflowX);
    const vScroll =
      active.scrollHeight > active.clientHeight + 1 &&
      /auto|scroll/.test(cs.overflowY);
    if (hScroll || vScroll) {
      scrollTag.style.display = "block";
      scrollTag.textContent = `Scroll ${hScroll && vScroll ? "X+Y" : hScroll ? "X" : "Y"}`;
    } else {
      scrollTag.style.display = "none";
    }
    const parent = locked ? visibleParent(active) : null;
    if (parent && parent !== document.documentElement)
      place(parentBox, parent.getBoundingClientRect());
    else parentBox.style.display = "none";

    const extraCount = extras.filter(
      (n) => n !== active && n.isConnected,
    ).length;
    if (locked && r.width > 8 && r.height > 8) {
      selBar.style.display = "flex";
      const label = readableElementLabel(active);
      get("#sel-name").textContent =
        `${label} · ${Math.round(r.width)} × ${Math.round(r.height)}`;
      btn("sel-up").disabled = !visibleParent(active);
      btn("sel-down").disabled = !(history.length || active.firstElementChild);
      btn("sel-multi").hidden = extraCount === 0;
      get("#sel-multi-count").textContent = `+${extraCount}`;
      const fullHeight = r.top <= 48 && r.bottom >= window.innerHeight - 130;
      const barTop = fullHeight
        ? Math.max(
            14,
            window.innerWidth >= 980
              ? window.innerHeight - 64
              : window.innerHeight - 122,
          )
        : r.top > 48
          ? r.top - 46
          : Math.min(window.innerHeight - 130, r.bottom + 8);
      const barLeft = fullHeight
        ? 16
        : Math.max(8, Math.min(window.innerWidth - 380, r.left));
      selBar.style.left = `${barLeft}px`;
      selBar.style.top = `${barTop}px`;
    } else {
      selBar.style.display = "none";
    }

    if (get("#panel-inspector").classList.contains("open")) {
      renderInspectorContent(
        shadow,
        active,
        inspectorTab,
        inspectorUnit,
        copyTextSnippet,
        (node) => {
          history.length = 0;
          void select(node);
        },
      );
    }
  } else {
    box.style.display = "none";
    parentBox.style.display = "none";
    selBar.style.display = "none";
  }

  multiBox.replaceChildren();
  for (const el of extras) {
    if (!el.isConnected || el === target) continue;
    const div = document.createElement("div");
    div.className = "multi-box";
    place(div, el.getBoundingClientRect());
    multiBox.append(div);
  }

  const inspectEl = hovered && hovered.isConnected ? hovered : null;
  if (inspectEl && (!locked || inspectEl !== target)) {
    const r = inspectEl.getBoundingClientRect();
    place(hoverBox, r);
    hud.style.display = "block";
    hud.textContent = `${readableElementLabel(inspectEl)} · ${Math.round(r.width)} × ${Math.round(r.height)}`;
    hud.style.left = `${Math.max(8, Math.min(window.innerWidth - 220, r.left))}px`;
    hud.style.top = `${r.top > 32 ? r.top - 28 : Math.min(window.innerHeight - 32, r.bottom + 6)}px`;
  } else {
    hoverBox.style.display = "none";
    hud.style.display = "none";
  }
  renderMeasureOverlay(active, inspectEl);
  updateDockStatus(effectiveCopyMode());
}

function scheduleDraw() {
  if (drawQueued) return;
  drawQueued = true;
  requestAnimationFrame(() => {
    drawQueued = false;
    draw();
  });
}

let diagnostic = "";
let reportRequest = "";
function safeIssue(value: string) {
  return value
    .split(" · ")
    .pop()!
    .replace(
      /(?:https?|file):\/\/\S+|\S+@\S+|\S*[?&=]\S+|[A-Za-z0-9_-]{28,}/gi,
      "[redacted]",
    )
    .slice(0, 400);
}
// Keep the report in the picker until the next request or document close.
// Omit page text, selectors, paths, credentials and asset URLs.
function reportCapture(
  stage: string,
  cap?: Capture,
  error = "",
  transfer?: TransferResult,
) {
  const entries = cap?.variants?.length ? cap.variants : cap ? [cap] : [];
  const issues = [
    ...(cap?.warnings ?? []),
    ...(transfer?.direct?.result?.warnings ?? []),
  ];
  diagnostic = JSON.stringify(
    {
      requestId: cap?.meta?.requestId ?? reportRequest,
      documentId: ownerId,
      source: location.origin,
      scope: prefs.scope,
      depth: captureDepth(),
      requested: selectedViewports().map(({ width, height }) => ({
        width: width || innerWidth,
        height: height || innerHeight,
      })),
      actual: entries.map((v) => v.meta?.viewport),
      stage,
      error: error ? safeIssue(error) : undefined,
      viewports: captureState?.viewports.map((v) => ({
        state: v.state,
        requested: v.resolved,
        actual: v.measured,
        error: v.reason && safeIssue(v.reason),
      })),
      counts: entries.map((v) => ({
        ...countCaptureNodes(v),
        status: v.meta?.status,
      })),
      assets: cap?.assets.length ?? 0,
      completeness:
        cap?.meta?.status ??
        (stage.includes("cancel") ? "cancelled" : "failed"),
      warnings: issues.map(safeIssue),
      clipboard: {
        format: effectiveCopyMode() === "quick" ? "text/html" : "text/plain",
        bytes:
          transfer?.direct?.bytes ??
          (effectiveCopyMode() === "plugin"
            ? new TextEncoder().encode(captureState?.bundle || payload).length
            : 0),
        focused: document.hasFocus(),
        activation: navigator.userActivation.isActive,
      },
    },
    null,
    2,
  );
  get("#diagnostics-report").textContent = diagnostic;
}
btn("copy-diagnostics").onclick = () => {
  if (diagnostic) copyTextSnippet(diagnostic, "diagnostics");
  else toast.show("No capture attempted yet.");
};

function countCaptureNodes(cap: Pick<Capture, "root">) {
  let layers = 0;
  let texts = 0;
  let images = 0;
  const walk = (n: Capture["root"]) => {
    layers += 1;
    if (n.kind === "text") texts += 1;
    if (n.kind === "image" || n.background?.asset != null) images += 1;
    for (const c of n.children) walk(c);
  };
  walk(cap.root);
  return { layers, texts, images };
}

function renderCapturePreviewBox() {
  const hostBox = get("#panel-preview");
  if (!lastData) {
    hostBox.hidden = true;
    return;
  }
  const c = countCaptureNodes(lastData);
  const vp = lastData.meta?.viewport ?? {
    width: window.innerWidth,
    height: window.innerHeight,
  };
  get("#preview-stats").textContent =
    `${vp.width}×${vp.height} · ${c.layers} layers · ${c.texts} text · ${c.images} images (${lastData.assets.length} assets)`;
  get("#preview-warnings").textContent = lastData.warnings
    .slice(0, 4)
    .join("\n");
}

function renderHistoryList() {
  const listEl = get("#history-list");
  if (!cachedHistory.length) {
    listEl.textContent = "No saved local captures yet.";
    void loadHistory().then((list) => {
      if (list.length) {
        cachedHistory = list;
        renderHistoryList();
      }
    });
    return;
  }
  listEl.replaceChildren(
    ...cachedHistory.map((item) => {
      const row = document.createElement("div");
      row.className = "kv-row";
      const label = document.createElement("span");
      label.textContent = `${item.title.slice(0, 20)} · ${item.viewport.width}×${item.viewport.height}`;
      const btns = document.createElement("span");
      btns.style.cssText = "display:inline-flex;gap:4px";

      const fav = document.createElement("button");
      fav.className = "copy-mini";
      fav.textContent = item.favorite ? "Pinned" : "Pin";
      fav.onclick = () => {
        void toggleHistoryFavorite(item.id).then((list) => {
          cachedHistory = list;
          renderHistoryList();
        });
      };

      const useBtn = document.createElement("button");
      useBtn.className = "copy-mini";
      useBtn.textContent = "Copy";
      useBtn.disabled = !item.bundle;
      useBtn.onclick = () => {
        if (!item.bundle) return;
        const signal = beginTransferSignal();
        if (prefs.copyMode === "quick") {
          try {
            const cap = unpack(item.bundle);
            if (Array.isArray(cap.variants) && cap.variants.length > 1) {
              showQuickUnsupportedPrompt("", item.bundle);
              return;
            }
            void copyQuickToFigma(
              cap,
              signal,
              {
                onResult: (res) =>
                  handleTransferResult("quick", res, "", item.bundle),
              },
              {
                budget: prefs.clipboardMB * 1024 * 1024,
                fontMode: prefs.fontMode,
                context: copyWindowContext("quick"),
              },
            );
          } catch {
            toast.show("Saved entry could not be unpacked.");
          }
        } else {
          void transferAsPluginBundle(item.bundle, "", signal);
        }
      };

      const del = document.createElement("button");
      del.className = "copy-mini";
      del.textContent = "×";
      del.onclick = () => {
        void deleteHistoryEntry(item.id).then((list) => {
          cachedHistory = list;
          renderHistoryList();
        });
      };
      btns.append(fav, useBtn, del);
      row.append(label, btns);
      return row;
    }),
  );
}

const suppliedFiles = new Map<string, File>();
if (location.protocol === "file:") {
  const input = get<HTMLInputElement>("#file-list");
  btn("files").hidden = false;
  btn("files").onclick = (e) => {
    if (e.isTrusted) input.click();
  };
  input.onchange = () => {
    assetRevision++;
    suppliedFiles.clear();
    for (const file of input.files || []) {
      if (
        !file.type.startsWith("image/") ||
        file.size > 25 * 1024 * 1024 ||
        suppliedFiles.has(file.name)
      ) {
        suppliedFiles.clear();
        toast.show("Choose unique image files under 25 MB.");
        return;
      }
      suppliedFiles.set(file.name, file);
    }
    input.value = "";
    if (target) void runCapture();
  };
}

function downloadBundleText(text: string) {
  if (!text) {
    toast.show("Select an element or full page before saving.");
    return;
  }
  const blob = new Blob([text], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "to-figma-bundle.json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  toast.show(
    `Saved to-figma-bundle.json (${(payloadBytes(text) / (1024 * 1024)).toFixed(1)} MB).`,
  );
}

function downloadBundle() {
  const text = captureState?.bundle || payload;
  if (!text) {
    toast.show("Select an element or full page before saving.");
    return;
  }
  if (captureState?.bundle && !freshSession()) {
    toast.show("Settings changed. Recapture before saving.");
    return;
  }
  downloadBundleText(text);
}

function beginTransferSignal(): AbortSignal {
  transferAbort?.abort();
  const ctrl = (transferAbort = new AbortController());
  lifetime.signal.addEventListener("abort", () => ctrl.abort(), { once: true });
  return ctrl.signal;
}

function switchToDeepCapture() {
  if (prefs.copyMode !== "plugin") {
    clearRecordedStates(true);
    prefs.copyMode = "plugin";
    savePrefs();
    syncCopyModeMenu();
  }
  lastData = undefined;
  lastKiwiResult = undefined;
  payload = "";
  quickKey = "";
  updateCopyControls();
  void executeTransfer("plugin");
}

function showQuickUnsupportedPrompt(
  summaryPrefix: string,
  bundleText?: string,
  reason?: string,
) {
  const prefixText = summaryPrefix ? `${summaryPrefix} ` : "";
  toast.show(
    prefixText +
      (reason ||
        "Quick Copy supports single-viewport captures only. Use Copy to Figma or Save as file."),
    {
      actionLabel: "Use Copy to Figma",
      onAction: switchToDeepCapture,
      secondaryLabel: bundleText ? "Save as file" : undefined,
      onSecondaryAction: bundleText
        ? () => downloadBundleText(bundleText)
        : undefined,
    },
  );
}

function openWarningsPanel(cap?: Capture, kiwi?: FigmaClipboardResult) {
  toast.hide();
  renderWarningsDetails(shadow, {
    capture: cap ?? lastData,
    requestedFonts: kiwi?.requestedFonts ?? lastKiwiResult?.requestedFonts,
    extraWarnings: kiwi?.warnings ?? lastKiwiResult?.warnings,
  });
  togglePopover("#popover-warnings", null);
}

function handleTransferResult(
  mode: CopyMode,
  res: TransferResult,
  summaryPrefix = "",
  bundleText?: string,
  capRef?: Capture,
) {
  if (res.direct?.result) lastKiwiResult = res.direct.result;
  const activeCap = capRef ?? lastData;
  reportCapture(
    res.status === "copied"
      ? "clipboard written"
      : res.status === "pending-popup"
        ? "transfer prepared"
        : "clipboard " + res.status,
    activeCap,
    res.status === "failed" ? res.message : "",
    res,
  );
  if (res.status === "copied") {
    lastFailedTransfer = null;
    lastTransferSucceeded = true;
    const ti = activeCap?.meta?.textIntegrity;
    const trunc = activeCap?.meta?.truncation;
    const guide =
      mode === "quick"
        ? "Copied. Click the Figma canvas and press Ctrl/Cmd+V."
        : "Copied. Open To Figma · Local in Figma and paste into the Clipboard tab.";
    const parts: string[] = [summaryPrefix || guide];
    if (summaryPrefix) parts.push(guide);
    if (activeCap?.meta?.status && activeCap.meta.status !== "complete")
      parts.unshift(activeCap.meta.status + " capture.");
    const issueCount =
      (activeCap?.warnings.length ?? 0) +
      (res.direct?.result?.warnings.length ?? 0);
    if (issueCount)
      parts.push(`${issueCount} ${issueCount === 1 ? "warning" : "warnings"}.`);
    if (ti) {
      const skipOp0 = ti.skipped.opacity0 ?? 0;
      const skippedTotal = Object.values(ti.skipped).reduce(
        (sum, n) => sum + (n || 0),
        0,
      );
      parts.push(
        skippedTotal > 0
          ? `Captured ${ti.capturedTextLayers} text layers · ${skippedTotal} hidden or off-screen in this state${skipOp0 > 0 ? ` (${skipOp0} opacity: 0)` : ""}.`
          : `Captured ${ti.capturedTextLayers} text layers.`,
      );
    }
    const omittedNodes = trunc?.nodesOmitted ?? 0;
    if (omittedNodes > 0) {
      const maxNodes = activeCap?.meta?.options?.maxNodes ?? prefs.maxNodes;
      parts.push(
        `Truncated at ${maxNodes} nodes (${omittedNodes} elements omitted).`,
      );
    }
    if (mode === "quick" && res.direct?.result?.requestedFonts?.length) {
      parts.push(
        `Figma may ask to replace ${res.direct.result.requestedFonts.join(", ")}. Choose a replacement and press Replace fonts.`,
      );
    }
    const hasDetails =
      (activeCap?.warnings?.length ?? 0) > 0 ||
      (ti?.skipped.opacity0 ?? 0) > 0 ||
      (res.direct?.result?.requestedFonts?.length ?? 0) > 0 ||
      (res.direct?.result?.warnings?.length ?? 0) > 0 ||
      omittedNodes > 0 ||
      !!trunc?.reasons?.length;
    const canRetryHidden =
      !prefs.includeHiddenOpacity0 && (ti?.skipped.opacity0 ?? 0) > 0;
    toast.show(parts.join(" "), {
      durationMs: hasDetails || canRetryHidden ? 8000 : 4500,
      actionLabel: hasDetails ? "View details" : undefined,
      onAction: hasDetails
        ? () => openWarningsPanel(activeCap, res.direct?.result)
        : undefined,
      secondaryLabel: canRetryHidden ? "Wait longer for reveals" : undefined,
      onSecondaryAction: canRetryHidden
        ? () => {
            void retryIncludingHiddenText();
          }
        : undefined,
    });
    updateCopyControls();
    return;
  }
  const text = summaryPrefix ? `${summaryPrefix} ${res.message}` : res.message;
  if (res.status === "pending-popup") {
    lastFailedTransfer = null;
    const label = mode === "quick" ? "Quick Copy" : "Copy to Figma";
    toast.show(
      mode === "quick"
        ? `${label} opened a confirmation window. Click Copy now there to write the Figma clipboard data.`
        : `${label} opened a confirmation window. Click Copy now there to finish.`,
      { durationMs: 0 },
    );
    return;
  }
  if (res.status === "unsupported") {
    lastFailedTransfer = null;
    showQuickUnsupportedPrompt(summaryPrefix, bundleText, res.message);
    return;
  }
  if (res.status === "over-budget") {
    lastFailedTransfer = null;
    toast.show(text, {
      actionLabel:
        mode === "quick" && bundleText
          ? "Switch to Copy to Figma"
          : bundleText
            ? "Save as file"
            : undefined,
      onAction:
        mode === "quick" && bundleText
          ? () => {
              switchToDeepCapture();
            }
          : bundleText
            ? () => downloadBundleText(bundleText)
            : undefined,
      secondaryLabel:
        mode === "quick" && bundleText ? "Save as file" : undefined,
      onSecondaryAction:
        mode === "quick" && bundleText
          ? () => downloadBundleText(bundleText)
          : undefined,
    });
    return;
  }
  if (res.status === "failed") {
    lastFailedTransfer = mode === "quick" ? "quick" : "bundle";
    toast.show(text, {
      actionLabel: "Retry copy",
      onAction: () => {
        void retryLastTransfer();
      },
      secondaryLabel: bundleText ? "Save as file" : undefined,
      onSecondaryAction: bundleText
        ? () => downloadBundleText(bundleText)
        : undefined,
    });
  }
}

function copyWindowContext(route: CopyMode) {
  const scopeLabel =
    prefs.scope === "element"
      ? "Component"
      : prefs.scope === "full"
        ? "Full page"
        : "Visible area";
  return {
    title: `${route === "quick" ? "Quick Copy" : "Copy to Figma"} · ${scopeLabel}`,
    route,
  };
}

async function transferAsPluginBundle(
  bundleText: string,
  summaryPrefix = "",
  signal = beginTransferSignal(),
  context = copyWindowContext("plugin"),
) {
  const budget = prefs.clipboardMB * 1024 * 1024;
  const route = transferRoute(bundleText, budget);
  if (route.route === "file") {
    downloadBundleText(bundleText);
    return;
  }
  await copyCapture(
    bundleText,
    signal,
    {
      onResult: (res) =>
        handleTransferResult("plugin", res, summaryPrefix, bundleText),
    },
    budget,
    context,
  );
}

function sessionSummary(): string {
  const state = captureState;
  if (!state) return "";
  const captured = state.viewports.filter((v) => v.state === "captured");
  // A partial or truncated viewport still produced a capture; only failed and
  // cancelled ones are missing. Counting partial as "0 of 1 complete" made a
  // successful Quick Copy read as a failure.
  const done = state.viewports.filter(
    (v) =>
      v.state === "captured" ||
      v.state === "partial" ||
      v.state === "truncated",
  );
  const notes = state.viewports
    .filter((v) => v.state !== "captured")
    .map((v) => {
      if (v.state === "partial" || v.state === "truncated")
        return `${v.label} captured with warnings (${v.state}).`;
      return v.reason
        ? `Not captured: ${v.label} — ${v.reason}`
        : `Not captured: ${v.label}`;
    });
  const sizeWord = (n: number) => `screen size${n === 1 ? "" : "s"}`;
  const allCancelled =
    done.length === 0 &&
    state.viewports.length > 0 &&
    state.viewports.every((v) => v.state === "cancelled");
  const head =
    done.length === 0
      ? allCancelled
        ? "Capture cancelled."
        : "Capture failed. " +
          (state.viewports.find((v) => v.reason)?.reason ?? "Capture cancelled.")
      : done.length === state.viewports.length
        ? captured.length === done.length
          ? `Captured ${done.length} ${sizeWord(done.length)}.`
          : `Captured ${done.length} ${sizeWord(done.length)} with warnings.`
        : `Captured ${done.length} of ${state.viewports.length} ${sizeWord(state.viewports.length)}. Retry failed sizes or Save as file.`;
  return notes.length ? `${head}\n${notes.join("\n")}` : head;
}

function startSession(mode: "start" | "retry") {
  if (running) return;
  const viewports = selectedViewports();
  const sessionRoute = effectiveCopyMode();
  if (!viewports.length) {
    toast.show("Select at least one viewport.");
    return;
  }
  if (mode === "start") {
    const snapshot = configSnapshot(makeId());
    if (captureState && captureState.id !== snapshot.sessionId) {
      try {
        sessionPort?.postMessage({
          type: "discard",
          sessionId: captureState.id,
        });
      } catch {}
    }
    captureState = {
      id: snapshot.sessionId,
      key: configFingerprint(),
      ownerId,
      viewports: viewports.map((v) => ({
        id: v.id,
        label: v.label,
        state: "pending",
        resolved:
          v.width && v.height
            ? { width: v.width, height: v.height }
            : undefined,
      })),
      bundle: "",
      bytes: 0,
      failed: [],
      cancelled: [],
      restoration: "",
      complete: false,
    };
    retryIds = [];
    payload = "";
    lastData = undefined;
    quickKey = "";
    lastSurfacePending = false;
  } else {
    if (!freshSession()) {
      toast.show("Settings changed. Recapture viewports first.");
      return;
    }
    retryIds = (captureState?.viewports ?? [])
      .filter((v) => v.state === "failed" || v.state === "cancelled")
      .map((v) => v.id);
    if (!retryIds.length) return;
  }

  const state = captureState!;
  reportRequest = state.id;
  job?.abort();
  job = undefined;
  running = true;
  lastTransferSucceeded = false;
  activeViewportIndex = 1;
  renderStates();
  updateCopyControls();

  const channel = chrome.runtime.connect({ name: "viewport-job" });
  sessionPort = channel;
  let header: PayloadHeader | undefined;
  const chunks: string[] = [];
  let finished = false;
  let cancellationRequested = false;
  sessionCancelHook = () => {
    cancellationRequested = true;
    sessionPort?.postMessage({ type: "cancel", sessionId: state.id });
  };

  toast.show(
    mode === "retry"
      ? "Retrying failed viewports…"
      : "Capturing selected viewports…",
    {
      durationMs: 0,
      actionLabel: "Cancel",
      onAction: () => {
        sessionCancelHook?.();
      },
    },
  );

  const finish = (message?: string) => {
    finished = true;
    running = false;
    sessionPort = undefined;
    sessionCancelHook = undefined;
    try {
      channel.disconnect();
    } catch {}
    renderStates();
    updateCopyControls();
    if (message) {
      if (!state.bundle)
        reportCapture(
          cancellationRequested ? "cancelled" : "viewport capture failed",
          undefined,
          message,
        );
      const offerCurrent = !state.bundle && !cancellationRequested &&
        state.viewports.some(v => v.state === "failed" && v.reason?.includes("Current viewport")) &&
        !state.viewports.some(v => v.id === "current");
      toast.show(message, {
        durationMs: 0,
        ...(offerCurrent ? {
          secondaryLabel: "Capture current viewport",
          onSecondaryAction: () => {
            if (running || captureState !== state || !freshSession()) return;
            setDeviceChoice("current");
            triggerPrimaryCopy();
          },
        } : {}),
        actionLabel: "Copy diagnostics",
        onAction: () => copyTextSnippet(diagnostic, "diagnostics"),
      });
    } else toast.hide();
  };

  channel.onMessage.addListener((msg: any) => {
    if (msg?.type === "progress") {
      const m = /([0-9]+)\s+of\s+([0-9]+)/i.exec(String(msg.text || ""));
      if (m) activeViewportIndex = Number(m[1]) || activeViewportIndex;
      updateCopyControls();
      toast.show(String(msg.text), {
        durationMs: 0,
        actionLabel: "Cancel",
        onAction: () => {
          sessionCancelHook?.();
        },
      });
      return;
    }
    if (msg?.type === "session" && Array.isArray(msg.viewports)) {
      state.viewports = msg.viewports.map((v: any) => ({ ...v }));
      renderStates();
      return;
    }
    if (msg?.type === "state" && typeof msg.id === "string") {
      const vp = state.viewports.find((v) => v.id === msg.id);
      if (vp) {
        vp.state = msg.state;
        if (msg.measured) vp.measured = msg.measured;
        if (msg.method) vp.method = msg.method;
        if (msg.reason) vp.reason = msg.reason;
      }
      renderStates();
      return;
    }
    if (msg?.type === "busy") {
      finish(String(msg.message || "Capture already running in another tab."));
      return;
    }
    if (msg?.type === "payload-start") {
      header = {
        bytes: Number(msg.bytes) || 0,
        chars: Number(msg.chars) || 0,
        checksum: String(msg.checksum ?? ""),
        chunks: Number(msg.chunks) || 0,
      };
      chunks.length = 0;
      return;
    }
    if (msg?.type === "payload-chunk") {
      if (chunks.length >= (header?.chunks ?? 0) && header) return;
      chunks.push(String(msg.data));
      return;
    }
    if (msg?.type === "done") {
      if (Array.isArray(msg.viewports))
        state.viewports = msg.viewports.map((v: any) => ({ ...v }));
      state.failed = Array.isArray(msg.failed) ? msg.failed : [];
      state.cancelled = Array.isArray(msg.cancelled) ? msg.cancelled : [];
      state.restoration = String(msg.restoration ?? "");
      retryIds = state.viewports
        .filter((v) => v.state === "failed" || v.state === "cancelled")
        .map((v) => v.id);
      if (!header || !chunks.length) {
        state.bundle = "";
        state.complete = false;
        finish(
          cancellationRequested
            ? "Capture cancelled."
            : sessionSummary() || "Capture cancelled.",
        );
        return;
      }
      const verified = verifyPayload(chunks, header);
      if (!verified.ok) {
        state.bundle = "";
        state.complete = false;
        finish(`Transfer integrity check failed (${verified.error}).`);
        return;
      }
      try {
        lastData = unpack(verified.text);
      } catch (err) {
        finish("Capture failed during bundle validation. " + String(err));
        return;
      }
      state.bundle = verified.text;
      reportCapture("transfer prepared", lastData);
      renderWarningsDetails(shadow, { capture: lastData });
      state.bytes = header.bytes;
      state.complete =
        retryIds.length === 0 &&
        state.viewports.every(
          (v) => v.state === "captured" || v.state === "partial" || v.state === "truncated",
        );
      const summary = sessionSummary();
      if (retryIds.length || cancellationRequested) {
        finish();
        toast.show(`${summary} Ready to save.`, {
          durationMs: 0,
          actionLabel: "Copy available sizes",
          onAction: () => {
            if (freshSession()) void executeTransfer(sessionRoute, summary);
          },
        });
        return;
      }
      const effectiveRoute: CopyMode = sessionRoute;
      if (effectiveRoute === "quick") {
        if (state.viewports.length > 1) {
          finish();
          showQuickUnsupportedPrompt(summary, state.bundle);
          return;
        }
        finish();
        void executeTransfer("quick", summary);
        return;
      }
      const route = transferRoute(
        state.bundle,
        prefs.clipboardMB * 1024 * 1024,
      );
      if (route.route === "clipboard") {
        finish();
        void executeTransfer("plugin", summary);
      } else {
        finish(`${summary} Ready to save.`);
      }
      return;
    }
    if (msg?.type === "error") finish(String(msg.message || "Capture failed."));
  });

  channel.onDisconnect.addListener(() => {
    if (!finished) finish("Capture stopped unexpectedly.");
  });

  const request = configSnapshot(state.id);
  const sc = request.scope;
  const opts = requestOptions(request);
  channel.postMessage(
    mode === "retry"
      ? {
          type: "retry",
          sessionId: state.id,
          ownerId,
          ids: retryIds,
          scope: sc,
          options: opts,
        }
      : {
          type: "start",
          sessionId: state.id,
          ownerId,
          viewports: viewports.map((v) => ({
            id: v.id,
            label: v.label,
            width: v.width,
            height: v.height,
          })),
          scope: sc,
          options: opts,
        },
  );
}

async function runCapture(retry = false): Promise<boolean> {
  if (!target || running) return false;
  if (!target.isConnected) {
    target = undefined;
    lastData = undefined;
    lastKiwiResult = undefined;
    lastTransferSucceeded = false;
    payload = "";
    quickKey = "";
    lastSurfacePending = false;
    locked = false;
    draw();
    updateCopyControls();
    toast.show(
      "Selected element was removed from the page. Select an element again.",
    );
    return false;
  }
  const fingerprint = configFingerprint();
  reportRequest = makeId();
  btn("retry").hidden = true;
  locked = true;
  draw();
  job?.abort();
  const { signal } = (job = new AbortController());
  lastTransferSucceeded = false;
  payload = "";
  lastData = undefined;
  lastKiwiResult = undefined;
  lastSurfacePending = false;
  const roots = captureRootsForScope();
  let surfaceNeedsCapture = false;
  try {
    const data = await captureSelection(
      roots,
      signal,
      () => {},
      true,
      captureOptionsForScope({
        suppliedFiles,
        requestId: reportRequest,
        surfaceNeedsCapture: () => {
          surfaceNeedsCapture = true;
        },
      }),
    );
    if (signal.aborted) return false;
    lastData = data;
    lastSurfacePending = surfaceNeedsCapture;
    btn("preview-btn").disabled = false;
    btn("retry").hidden =
      retry ||
      !data.warnings.some((w) => w.includes("Unreadable or unloaded image"));
    payload = surfaceNeedsCapture
      ? ""
      : prefix + JSON.stringify(attachRecordedStates(data));
    quickKey = fingerprint;
    reportCapture("transfer prepared", data);
    if (payload) {
      const counts = countCaptureNodes(data);
      void saveHistoryEntry({
        title: document.title || data.root.name || "Selection",
        url: sanitizeSourceUrl(location.href) || "local",
        viewport: data.meta?.viewport ?? {
          width: window.innerWidth,
          height: window.innerHeight,
        },
        layers: counts.layers,
        texts: counts.texts,
        bundle: payload,
      }).then((list) => {
        cachedHistory = list;
        if (get("#popover-more").classList.contains("open"))
          renderHistoryList();
      });
    }
    renderStates();
    updateCopyControls();
    toast.show(
      surfaceNeedsCapture
        ? "Capture current viewport to include live map/canvas pixels."
        : "Selection captured.",
    );
    return true;
  } catch (e) {
    if (!signal.aborted) {
      updateCopyControls();
      reportCapture("extraction failed", undefined, String(e));
      toast.show("Capture failed during extraction. " + String(e), {
        durationMs: 0,
        actionLabel: "Copy diagnostics",
        onAction: () => copyTextSnippet(diagnostic, "diagnostics"),
      });
    }
    return false;
  }
}

function hashText(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(36);
}

function stateSignature(root: Layer): string {
  const parts: string[] = [];
  const visit = (node: Layer) => {
    if (parts.length > 6000) return;
    const fill = node.paint
      ? `${node.paint.r},${node.paint.g},${node.paint.b},${node.paint.a}`
      : "";
    const extra =
      node.kind === "text"
        ? node.text.value.slice(0, 80)
        : (node.background?.asset ?? "");
    parts.push(
      `${node.kind}|${node.name}|${Math.round(node.box.x)},${Math.round(node.box.y)},${Math.round(node.box.w)},${Math.round(node.box.h)}|${fill}|${extra}|${
        node.scroll
          ? `${Math.round(node.scroll.x)},${Math.round(node.scroll.y)}`
          : ""
      }`,
    );
    for (const child of node.children) visit(child);
  };
  visit(root);
  const joined = parts.join("\n");
  return `${joined.length}:${hashText(joined)}`;
}

function findLayerPath(
  root: Layer,
  wanted: Layer | undefined,
): number[] | undefined {
  if (!wanted) return undefined;
  const stack: Array<{ node: Layer; path: number[] }> = [
    { node: root, path: [] },
  ];
  while (stack.length) {
    const current = stack.pop()!;
    if (current.node === wanted) return current.path;
    for (let i = current.node.children.length - 1; i >= 0; i--) {
      stack.push({
        node: current.node.children[i],
        path: [...current.path, i],
      });
    }
  }
  return undefined;
}

function sourcePathForElement(
  layers: Map<Element, Layer> | undefined,
  root: Layer | undefined,
  el: Element | undefined,
): number[] | undefined {
  if (!layers || !root || !el) return undefined;
  let current: Element | null = el;
  while (current) {
    const layer = layers.get(current);
    if (layer) {
      const path = findLayerPath(root, layer);
      if (path) return path;
    }
    current = current.parentElement;
  }
  return undefined;
}

function recordingScopeMatches(): boolean {
  if (prefs.scope !== recordingScope) return false;
  if (prefs.scope === "element" && target !== recordingTarget) return false;
  return true;
}

function snapshotForVariant(index: number) {
  if (!recordingBase) return undefined;
  if (index === 0) {
    return {
      variant: 0,
      capture: recordingBase,
      layers: recordingBaseLayers ?? new Map<Element, Layer>(),
      signature: recordingBaseSignature,
    };
  }
  const variant = recordingVariants[index - 1];
  if (!variant) return undefined;
  return {
    variant: index,
    capture: variant.capture,
    layers: variant.layers,
    signature: variant.signature,
  };
}

function attachRecordedStates(base: Capture): Capture {
  if (prefs.copyMode !== "plugin") return base;
  if (!recordingBase || selectedViewports().length > 1) return base;
  if (!recordingScopeMatches()) return base;
  if (!recordingVariants.length && !recordingTransitions.length) return base;
  const captures: Array<{ label?: string; capture: Capture }> = [
    { label: "Default", capture: base },
    ...recordingVariants.map((variant) => ({
      label: variant.label,
      capture: variant.capture,
    })),
  ];
  const combined = combineCaptureVariants(
    captures,
    base.meta?.requestId,
    "first",
  );
  if (combined.variants) {
    combined.variants.forEach((variant, index) => {
      variant.kind = index === 0 ? "viewport" : "interaction";
      variant.baseVariant = 0;
      if (index > 0) {
        const source = recordingVariants[index - 1];
        variant.observed = true;
        variant.state = source.state.slice(0, 80);
        variant.interactionId = source.id;
      }
    });
  }
  combined.interactions = recordingTransitions.map((transition) => ({
    variant: transition.variant,
    fromVariant: transition.fromVariant,
    layerPath: transition.layerPath,
    trigger: transition.trigger,
    action: transition.action,
    state: transition.state,
    label: transition.label,
    observed: true,
    ...(transition.delayMs ? { delayMs: transition.delayMs } : {}),
  }));
  combined.meta = {
    ...combined.meta,
    options: {
      ...(combined.meta?.options ?? {}),
      depth: "deep",
      deepCapture: true,
      recordInteractions: true,
      generatePrototype: prefs.generatePrototype,
      preserveScroll: prefs.preserveScroll,
    },
  };
  combined.warnings = [...new Set(combined.warnings)];
  return combined;
}

function rebuildPayloadFromLastData() {
  if (!lastData || lastSurfacePending) return;
  payload = prefix + JSON.stringify(attachRecordedStates(lastData));
  quickKey = configFingerprint();
  btn("preview-btn").disabled = false;
}

function resetRecordingTimers() {
  if (clickRecordTimer) clearTimeout(clickRecordTimer);
  if (hoverRecordTimer) clearTimeout(hoverRecordTimer);
  clickRecordTimer = undefined;
  hoverRecordTimer = undefined;
  pendingClickAction = undefined;
  pendingHoverAction = undefined;
  pendingAfterBusy = undefined;
}

function finishRecording(keep: boolean, silent = false) {
  if (!recording) return;
  recording = false;
  recordingReady = false;
  recordingBusy = false;
  resetRecordingTimers();
  recordingCaptureAbort?.abort();
  recordingCaptureAbort = undefined;
  selectMode = recordingPrevSelectMode;
  btn("tool-select").setAttribute("aria-pressed", String(selectMode));
  if (!keep) {
    recordingVariants = [];
    recordingTransitions = [];
    recordingSigToVariant.clear();
    recordingBase = undefined;
    recordingBaseLayers = undefined;
    recordingBaseSignature = "";
    recordingCurrent = undefined;
  } else if (!recordingVariants.length && !recordingTransitions.length) {
    recordingBase = undefined;
    recordingBaseLayers = undefined;
    recordingBaseSignature = "";
    recordingCurrent = undefined;
  } else {
    rebuildPayloadFromLastData();
  }
  updateRecordUi();
  updateCopyControls();
  if (silent) return;
  if (!keep) {
    toast.show("Interaction recording discarded.");
    return;
  }
  if (!recordingVariants.length && !recordingTransitions.length) {
    toast.show("No interaction state changes were recorded.");
    return;
  }
  const stateCount = recordingVariants.length;
  const transitionCount = recordingTransitions.length;
  toast.show(
    `Recorded ${stateCount} state${stateCount === 1 ? "" : "s"} and ${transitionCount} transition${transitionCount === 1 ? "" : "s"}. Review or discard them in the Copy panel.`,
  );
  if (!get("#popover-copy").classList.contains("open")) {
    togglePopover("#popover-copy", "copy-chevron");
  }
}

function clearRecordedStates(notify = false) {
  if (recording) finishRecording(false, true);
  const had =
    !!recordingBase ||
    recordingVariants.length > 0 ||
    recordingTransitions.length > 0;
  resetRecordingTimers();
  recordingCaptureAbort?.abort();
  recordingCaptureAbort = undefined;
  recordingVariants = [];
  recordingTransitions = [];
  recordingSigToVariant.clear();
  recordingBase = undefined;
  recordingBaseLayers = undefined;
  recordingBaseSignature = "";
  recordingCurrent = undefined;
  if (had) {
    rebuildPayloadFromLastData();
    updateRecordUi();
  }
  if (notify && had)
    toast.show(
      "Recorded interaction states cleared after a capture setting change.",
    );
}

function removeRecordedVariant(index: number) {
  if (recordingBusy || index < 1 || index > recordingVariants.length) return;
  recordingVariants.splice(index - 1, 1);
  recordingTransitions = recordingTransitions
    .filter(
      (transition) =>
        transition.variant !== index && transition.fromVariant !== index,
    )
    .map((transition) => ({
      ...transition,
      variant:
        transition.variant > index
          ? transition.variant - 1
          : transition.variant,
      fromVariant:
        transition.fromVariant > index
          ? transition.fromVariant - 1
          : transition.fromVariant,
    }));
  recordingSigToVariant.clear();
  recordingSigToVariant.set(recordingBaseSignature, 0);
  recordingVariants.forEach((variant, idx) =>
    recordingSigToVariant.set(variant.signature, idx + 1),
  );
  if (recordingCurrent) {
    const next = snapshotForVariant(
      Math.min(recordingCurrent.variant, recordingVariants.length),
    );
    recordingCurrent = next;
  }
  rebuildPayloadFromLastData();
  updateRecordUi();
  updateCopyControls();
}

function updateRecordUi() {
  const startBtn = shadow.querySelector<HTMLButtonElement>("#record-start");
  const stopBtn = shadow.querySelector<HTMLButtonElement>("#record-stop");
  const discardBtn = shadow.querySelector<HTMLButtonElement>("#record-discard");
  const statusEl = shadow.querySelector<HTMLElement>("#record-status");
  const list = shadow.querySelector<HTMLUListElement>("#record-list");
  const bar = shadow.querySelector<HTMLElement>("#record-bar");
  const barText = shadow.querySelector<HTMLElement>("#record-bar-text");
  if (
    !startBtn ||
    !stopBtn ||
    !discardBtn ||
    !statusEl ||
    !list ||
    !bar ||
    !barText
  )
    return;
  const multi = selectedViewports().length > 1;
  const stateCount = recordingVariants.length;
  const transitionCount = recordingTransitions.length;
  startBtn.hidden = recording;
  startBtn.disabled = recordingBusy || multi || prefs.copyMode !== "plugin";
  stopBtn.hidden = !recording;
  discardBtn.hidden = !recording && stateCount === 0 && transitionCount === 0;
  if (recording) {
    statusEl.textContent = recordingReady
      ? `Recording · ${stateCount} state${stateCount === 1 ? "" : "s"}`
      : "Preparing baseline…";
  } else if (multi) {
    statusEl.textContent = "Select one screen size to record.";
  } else if (stateCount || transitionCount) {
    statusEl.textContent = `${stateCount} state${stateCount === 1 ? "" : "s"} · ${transitionCount} transition${transitionCount === 1 ? "" : "s"}`;
  } else {
    statusEl.textContent = "";
  }
  list.replaceChildren(
    ...recordingVariants.map((variant, idx) => {
      const li = document.createElement("li");
      const label = document.createElement("span");
      label.textContent = `${idx + 1}. ${variant.label}`;
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "pop-btn";
      remove.textContent = "Remove";
      remove.disabled = recordingBusy;
      remove.onclick = () => removeRecordedVariant(idx + 1);
      li.append(label, remove);
      return li;
    }),
  );
  bar.hidden = !recording;
  if (recording) {
    barText.textContent = recordingReady
      ? `Recording interactions · ${stateCount} state${stateCount === 1 ? "" : "s"} · ${transitionCount} transition${transitionCount === 1 ? "" : "s"}`
      : "Preparing baseline capture…";
  }
}

function inferRecordStateHint(action: RecordAction): string {
  const el = action.target;
  if (el.closest("[disabled],[aria-disabled='true']")) return "disabled";
  if (action.trigger === "ON_HOVER") return "hover";
  const expanded = el.closest("[aria-expanded]")?.getAttribute("aria-expanded");
  if (expanded === "true") return "expanded";
  if (expanded === "false") return "collapsed";
  if (el.closest("[aria-selected='true'],[aria-current]")) return "selected";
  if (el.closest("[aria-pressed='true'],[aria-checked='true']"))
    return "selected";
  if (
    document.querySelector(
      'dialog[open],[role="dialog"]:not([hidden]),[aria-modal="true"]:not([hidden])',
    )
  )
    return "open";
  const details = el.closest("details");
  if (details) return details.hasAttribute("open") ? "expanded" : "collapsed";
  const pressed =
    el.getAttribute("aria-pressed") ?? el.getAttribute("aria-checked");
  if (pressed === "true") return "selected";
  if (/(close|dismiss|collapse)/i.test(action.label)) return "closed";
  return "interaction";
}

function describeRecordedState(action: RecordAction, hint: string): string {
  const base = (action.label || action.target.localName).slice(0, 52);
  if (action.trigger === "ON_HOVER") return `Hover · ${base}`.slice(0, 80);
  switch (hint) {
    case "expanded":
      return `Expanded · ${base}`.slice(0, 80);
    case "collapsed":
      return `Collapsed · ${base}`.slice(0, 80);
    case "selected":
      return `Selected · ${base}`.slice(0, 80);
    case "open":
      return `Open dialog · ${base}`.slice(0, 80);
    default:
      return `After click · ${base}`.slice(0, 80);
  }
}

async function captureRecordedSnapshot(): Promise<{
  capture: Capture;
  layers: Map<Element, Layer>;
}> {
  const layers = new Map<Element, Layer>();
  const ctrl = new AbortController();
  recordingCaptureAbort = ctrl;
  try {
    const capture = await captureSelection(
      captureRootsForScope(),
      ctrl.signal,
      () => {},
      true,
      {
        ...captureOptionsForScope({
          depth: "deep",
          deepCapture: true,
          includeScrollable: prefs.includeScrollable,
          nestedScrollables: prefs.includeScrollable,
          includeHorizontalScrollables:
            prefs.includeScrollable && prefs.includeHorizontalScrollables,
          includeVerticalScrollables:
            prefs.includeScrollable && prefs.includeVerticalScrollables,
          loadLazyContent: false,
          captureMapStates: false,
          settle: false,
          elementLayers: layers,
          maxScrollDurationMs: Math.min(prefs.maxScrollDurationMs, 700),
        }),
      },
    );
    return { capture, layers };
  } finally {
    if (recordingCaptureAbort === ctrl) recordingCaptureAbort = undefined;
  }
}

async function runRecordedAction(action: RecordAction) {
  if (!recording || !recordingReady) return;
  const layerPath = action.layerPath;
  if (layerPath === undefined) {
    if (!safetyNoticeShown) {
      safetyNoticeShown = true;
      toast.show(
        "Action target was outside the captured scope; that interaction was not recorded.",
      );
    }
    return;
  }
  if (recordingBusy) {
    pendingAfterBusy = action;
    return;
  }
  if (recordingVariants.length >= 12) {
    toast.show(
      "Recorded state limit (12) reached. Stop recording to review the states.",
    );
    return;
  }
  recordingBusy = true;
  updateRecordUi();
  try {
    const snap = await captureRecordedSnapshot();
    if (!recording) return;
    const signature = stateSignature(snap.capture.root);
    let dest = recordingSigToVariant.get(signature);
    if (dest === undefined) {
      const id = `state-${++recordingSeq}`;
      const hint = inferRecordStateHint(action);
      const label = describeRecordedState(action, hint);
      recordingVariants.push({
        id,
        label,
        state: hint,
        capture: snap.capture,
        layers: snap.layers,
        signature,
      });
      dest = recordingVariants.length;
      recordingSigToVariant.set(signature, dest);
    }
    if (dest === action.sourceVariant) return;
    const destLabel =
      dest === 0 ? "Default" : recordingVariants[dest - 1].label;
    const verb = action.trigger === "ON_HOVER" ? "Hover" : "Click";
    const duplicate = recordingTransitions.some(
      (transition) =>
        transition.fromVariant === action.sourceVariant &&
        transition.variant === dest &&
        transition.trigger === action.trigger &&
        JSON.stringify(transition.layerPath) === JSON.stringify(layerPath),
    );
    if (!duplicate) {
      recordingTransitions.push({
        fromVariant: action.sourceVariant,
        variant: dest,
        layerPath,
        trigger: action.trigger,
        action: "NAVIGATE",
        state: dest === 0 ? "default" : recordingVariants[dest - 1].state,
        label: `${verb} ${action.label} → ${destLabel}`.slice(0, 160),
        ...(action.delayMs ? { delayMs: action.delayMs } : {}),
      });
    }
    const current = snapshotForVariant(dest);
    if (current) {
      recordingCurrent = {
        variant: dest,
        capture: current.capture,
        layers: current.layers,
        signature: current.signature,
      };
    }
    rebuildPayloadFromLastData();
  } catch (error) {
    if (!recordingCaptureAbort?.signal.aborted && recording) {
      toast.show(
        "Recorded state capture failed: " + String(error).slice(0, 140),
      );
    }
  } finally {
    recordingBusy = false;
    updateRecordUi();
    if (pendingAfterBusy && recording) {
      const next = pendingAfterBusy;
      pendingAfterBusy = undefined;
      if (recordingCurrent) {
        next.sourceVariant = recordingCurrent.variant;
        next.layerPath = sourcePathForElement(
          recordingCurrent.layers,
          recordingCurrent.capture.root,
          next.target,
        );
      }
      void runRecordedAction(next);
    }
  }
}

function recordActionFor(
  trigger: "ON_CLICK" | "ON_HOVER",
  targetEl: Element,
): RecordAction | undefined {
  if (!recording || !recordingReady || !recordingCurrent) return undefined;
  const layerPath = sourcePathForElement(
    recordingCurrent.layers,
    recordingCurrent.capture.root,
    targetEl,
  );
  if (layerPath === undefined) return undefined;
  const rawText = (
    targetEl.getAttribute("aria-label") ||
    targetEl.getAttribute("title") ||
    targetEl.textContent ||
    ""
  )
    .replace(/\s+/g, " ")
    .trim();
  return {
    trigger,
    sourceVariant: recordingCurrent.variant,
    layerPath,
    label: (
      rawText ||
      readableElementLabel(targetEl) ||
      targetEl.localName
    ).slice(0, 64),
    target: targetEl,
  };
}

async function startRecording() {
  if (recording) return;
  if (prefs.copyMode !== "plugin") return;
  if (selectedViewports().length > 1) {
    toast.show("Select one screen size to record interactions.");
    return;
  }
  if (prefs.scope === "element" && (!target || !target.isConnected)) {
    toast.show("Click an element on the page first.");
    return;
  }
  const roots = captureRootsForScope();
  if (!roots.length) {
    toast.show("Choose what to copy before recording interactions.");
    return;
  }
  closeAllPopovers();
  recording = true;
  recordingReady = false;
  recordingBusy = false;
  recordingTarget = prefs.scope === "element" ? target : undefined;
  recordingScope = prefs.scope;
  recordingVariants = [];
  recordingTransitions = [];
  recordingSigToVariant.clear();
  recordingBase = undefined;
  recordingBaseLayers = undefined;
  recordingBaseSignature = "";
  recordingCurrent = undefined;
  recordingSeq = 0;
  safetyNoticeShown = false;
  recordingPrevSelectMode = selectMode;
  selectMode = false;
  btn("tool-select").setAttribute("aria-pressed", "false");
  draw();
  updateRecordUi();
  updateCopyControls();
  const layers = new Map<Element, Layer>();
  const ctrl = new AbortController();
  recordingCaptureAbort = ctrl;
  try {
    const base = await captureSelection(roots, ctrl.signal, () => {}, true, {
      ...captureOptionsForScope({
        depth: "deep",
        deepCapture: true,
        includeScrollable: prefs.includeScrollable,
        nestedScrollables: prefs.includeScrollable,
        includeHorizontalScrollables:
          prefs.includeScrollable && prefs.includeHorizontalScrollables,
        includeVerticalScrollables:
          prefs.includeScrollable && prefs.includeVerticalScrollables,
        loadLazyContent: prefs.loadLazyContent,
        captureMapStates: false,
        elementLayers: layers,
      }),
    });
    if (!recording || ctrl.signal.aborted) return;
    recordingBase = base;
    recordingBaseLayers = layers;
    recordingBaseSignature = stateSignature(base.root);
    recordingSigToVariant.set(recordingBaseSignature, 0);
    recordingCurrent = {
      variant: 0,
      capture: base,
      layers,
      signature: recordingBaseSignature,
    };
    recordingReady = true;
    rebuildPayloadFromLastData();
    toast.show(
      "Recording interactions. Interact with the page, then press Stop & keep in the bar.",
    );
  } catch (error) {
    if (recording) {
      finishRecording(false, true);
      toast.show(
        "Could not capture recording baseline: " + String(error).slice(0, 140),
      );
    }
  } finally {
    if (recordingCaptureAbort === ctrl) recordingCaptureAbort = undefined;
    updateRecordUi();
    updateCopyControls();
  }
}

const RECORD_SENSITIVE =
  "input,textarea,select,option,[contenteditable]:not([contenteditable=false]),[role='textbox'],[type='password'],[data-private]";
const RECORD_INTERACTIVE =
  "a,button,summary,[role='button'],[role='tab'],[role='menuitem'],[role='option'],[role='switch'],[role='checkbox'],[aria-expanded],[aria-haspopup],[aria-controls],[data-bs-toggle],[data-toggle]";
const RECORD_HOVER =
  "a,button,summary,label,li,[role='button'],[role='tab'],[role='menuitem'],[aria-expanded],[aria-haspopup],[class*='hover'],[class*='dropdown'],[class*='menu'],[class*='nav'],[class*='tooltip'],[id*='hover'],[id*='menu'],[id*='dropdown']";
const RECORD_DANGEROUS =
  /\b(buy|purchase|pay now|checkout|place order|delete|trash|remove account|submit|send payment|confirm payment|unsubscribe|sign in|log in|login|logout|log out)\b/i;

function recordNotice(message: string) {
  if (safetyNoticeShown) return;
  safetyNoticeShown = true;
  toast.show(message);
}

function recordTargetBlocked(el: Element): string | null {
  if (el.closest(RECORD_SENSITIVE))
    return "Sensitive or editable fields are never recorded.";
  const button = el.closest("button,input");
  if (button && button.closest("form")) {
    const type = (button.getAttribute("type") || "submit").toLowerCase();
    if (type !== "button")
      return "Form submission controls are never recorded.";
  }
  const anchor = el.closest("a[href]");
  if (anchor) {
    const href = (anchor.getAttribute("href") || "").trim();
    if (href && !href.startsWith("#") && !/^javascript:/i.test(href)) {
      return "Page-navigation links are skipped during recording.";
    }
  }
  if (
    RECORD_DANGEROUS.test(el.getAttribute("aria-label") || "") ||
    RECORD_DANGEROUS.test(el.textContent || "")
  ) {
    return "Payment, deletion and submission actions are never recorded.";
  }
  return null;
}

function eventInsidePicker(event: Event): boolean {
  if (event.target === host) return true;
  if (
    typeof event.composedPath === "function" &&
    event.composedPath().includes(host)
  )
    return true;
  return false;
}

function handleRecordClick(event: MouseEvent) {
  if (!recording || !recordingReady || !event.isTrusted || event.button !== 0)
    return;
  if (eventInsidePicker(event) || !(event.target instanceof Element)) return;
  if (recordingBusy) return;
  const raw = event.target as Element;
  const interactive = raw.closest(RECORD_INTERACTIVE) ?? raw;
  const blocked = recordTargetBlocked(interactive);
  if (blocked) {
    recordNotice(blocked);
    return;
  }
  const action = recordActionFor("ON_CLICK", interactive);
  if (!action) {
    recordNotice(
      "Action target was outside the captured scope; that interaction was not recorded.",
    );
    return;
  }
  if (hoverRecordTimer) clearTimeout(hoverRecordTimer);
  hoverRecordTimer = undefined;
  pendingHoverAction = undefined;
  if (clickRecordTimer) clearTimeout(clickRecordTimer);
  pendingClickAction = action;
  clickRecordTimer = setTimeout(() => {
    clickRecordTimer = undefined;
    const pending = pendingClickAction;
    pendingClickAction = undefined;
    if (pending && recording) void runRecordedAction(pending);
  }, 220);
}

function handleRecordHover(event: PointerEvent) {
  if (!recording || !recordingReady || !event.isTrusted) return;
  if (eventInsidePicker(event) || !(event.target instanceof Element)) return;
  const raw = event.target as Element;
  const candidate = raw.closest(RECORD_HOVER);
  if (!candidate) return;
  const blocked = recordTargetBlocked(candidate);
  if (blocked) return;
  if (hoverRecordTimer) clearTimeout(hoverRecordTimer);
  pendingHoverAction = recordActionFor("ON_HOVER", candidate);
  hoverRecordTimer = setTimeout(() => {
    hoverRecordTimer = undefined;
    const pending = pendingHoverAction;
    pendingHoverAction = undefined;
    if (!pending || !recording || !recordingReady || recordingBusy) return;
    if (clickRecordTimer || pendingClickAction) return;
    if (!pending.target.isConnected || !pending.target.matches(":hover"))
      return;
    const fresh = recordActionFor("ON_HOVER", pending.target) ?? pending;
    void runRecordedAction(fresh);
  }, 420);
}

async function select(el: Element, retry = false, isFullOrVisible = false) {
  if (
    (el !== target || prefs.scope !== "element") &&
    (recording ||
      recordingBase ||
      recordingVariants.length ||
      recordingTransitions.length)
  ) {
    clearRecordedStates();
  }
  target = el;
  if (!isFullOrVisible && prefs.scope !== "element") {
    prefs.scope = "element";
  }
  updateCopyControls();
  if (isFullOrVisible) {
    job?.abort();
    lastData = undefined;
    payload = quickKey = "";
    locked = true;
    draw();
    toast.show(
      prefs.scope === "full" ? "Full page selected." : "Visible area selected.",
    );
    return;
  }
  await runCapture(retry);
}

function parentLayer() {
  const el = visibleParent(target);
  if (target && el) {
    history.push(target);
    void select(el);
  }
}
function childLayer() {
  const el = history.pop() || target?.firstElementChild;
  if (el) void select(el);
}

async function retryIncludingHiddenText() {
  prefs.includeHiddenOpacity0 = true;
  hiddenOpacityInput.checked = true;
  savePrefs();
  if (!target && prefs.scope === "element") return;
  await runCapture(false);
  if (lastData) await executeTransfer(effectiveCopyMode());
}

async function executeTransfer(kind: CopyMode, summaryPrefix = "") {
  const vps = selectedViewports();
  const effectiveKind = kind;
  if (kind === "quick" && vps.length > 1) {
    showQuickUnsupportedPrompt("");
    return;
  }
  const single = vps.length === 1 && vps[0].id === "current";
  if (captureState && freshSession() && captureState.bundle) {
    if (effectiveKind === "quick") {
      let cap: Capture;
      try {
        cap = unpack(captureState.bundle);
      } catch (err) {
        toast.show(`Capture bundle could not be unpacked (${String(err)}).`);
        return;
      }
      if (Array.isArray(cap.variants) && cap.variants.length > 1) {
        showQuickUnsupportedPrompt(summaryPrefix, captureState.bundle);
        return;
      }
      const signal = beginTransferSignal();
      await copyQuickToFigma(
        cap,
        signal,
        {
          onResult: (res) =>
            handleTransferResult(
              "quick",
              res,
              summaryPrefix,
              captureState?.bundle,
              cap,
            ),
        },
        {
          budget: prefs.clipboardMB * 1024 * 1024,
          fontMode: prefs.fontMode,
          context: copyWindowContext("quick"),
        },
      );
      return;
    }
    await transferAsPluginBundle(captureState.bundle, summaryPrefix);
    return;
  }

  if (
    single &&
    !lastData &&
    prefs.scope === "full" &&
    document.querySelector("iframe,canvas")
  ) {
    startSession("start");
    return;
  }
  if (!single && vps.length > 0) {
    startSession("start");
    return;
  }

  if (target && !target.isConnected) {
    target = undefined;
    lastData = undefined;
    lastKiwiResult = undefined;
    lastTransferSucceeded = false;
    payload = "";
    quickKey = "";
    lastSurfacePending = false;
    locked = false;
    draw();
    updateCopyControls();
    toast.show(
      "Selected element was removed from the page. Select an element first.",
    );
    return;
  }

  if (!lastData || quickKey !== configFingerprint()) {
    if (!target && prefs.scope === "element") {
      toast.show("Click an element on the page first.");
      return;
    }
    const ok = await runCapture();
    if (!ok || !lastData) return;
  }

  if (lastSurfacePending) {
    startSession("start");
    return;
  }

  if (effectiveKind === "quick") {
    const signal = beginTransferSignal();
    await copyQuickToFigma(
      lastData,
      signal,
      {
        onResult: (res) =>
          handleTransferResult("quick", res, summaryPrefix, payload, lastData),
      },
      {
        budget: prefs.clipboardMB * 1024 * 1024,
        fontMode: prefs.fontMode,
        context: copyWindowContext("quick"),
      },
    );
    return;
  }

  if (!payload) {
    toast.show(
      "Capture produced no transferable payload. Select an element and try again.",
    );
    return;
  }
  await transferAsPluginBundle(payload, summaryPrefix);
}

async function retryLastTransfer() {
  if (lastFailedTransfer === "quick" && (lastData || captureState?.bundle)) {
    await executeTransfer("quick");
  } else if (
    lastFailedTransfer === "bundle" &&
    (payload || captureState?.bundle)
  ) {
    await executeTransfer("plugin");
  }
}

// Selection bar buttons
btn("sel-up").onclick = parentLayer;
btn("sel-down").onclick = childLayer;
btn("sel-full").onclick = () => {
  clearRecordedStates();
  prefs.scope = "full";
  extras.length = 0;
  history.length = 0;
  updateCopyControls();
  void select(document.body || document.documentElement, false, true);
};
btn("sel-visible").onclick = () => {
  clearRecordedStates();
  prefs.scope = "visible";
  extras.length = 0;
  history.length = 0;
  updateCopyControls();
  void select(document.body || document.documentElement, false, true);
};
btn("sel-inspect").onclick = () => btn("inspect").click();

// Dock toolbar handlers
btn("tool-select").onclick = () => {
  selectMode = !selectMode;
  btn("tool-select").setAttribute("aria-pressed", String(selectMode));
  toast.show(
    selectMode
      ? "Select mode active."
      : "Browse mode active — interact with the page normally.",
  );
  if (!selectMode) {
    hovered = undefined;
    draw();
  }
};

btn("inspect").onclick = () => {
  const open = togglePopover("#panel-inspector", "inspect");
  if (open) {
    renderInspectorContent(
      shadow,
      target,
      inspectorTab,
      inspectorUnit,
      copyTextSnippet,
      (node) => {
        history.length = 0;
        void select(node);
      },
    );
  }
};
btn("insp-close").onclick = () => closeAllPopovers();
btn("insp-tab-el").onclick = () => {
  inspectorTab = "el";
  btn("insp-tab-el").setAttribute("aria-pressed", "true");
  btn("insp-tab-page").setAttribute("aria-pressed", "false");
  renderInspectorContent(
    shadow,
    target,
    inspectorTab,
    inspectorUnit,
    copyTextSnippet,
    (n) => void select(n),
  );
};
btn("insp-tab-page").onclick = () => {
  inspectorTab = "page";
  btn("insp-tab-el").setAttribute("aria-pressed", "false");
  btn("insp-tab-page").setAttribute("aria-pressed", "true");
  renderInspectorContent(
    shadow,
    target,
    inspectorTab,
    inspectorUnit,
    copyTextSnippet,
    (n) => void select(n),
  );
};
btn("unit-toggle").onclick = () => {
  const order: LengthUnit[] = ["px", "rem", "em"];
  inspectorUnit = order[(order.indexOf(inspectorUnit) + 1) % order.length];
  btn("unit-toggle").textContent = inspectorUnit;
  renderInspectorContent(
    shadow,
    target,
    inspectorTab,
    inspectorUnit,
    copyTextSnippet,
    (n) => void select(n),
  );
};

const activateMeasure = () => {
  measureMode = !measureMode;
  if (measureMode) closeAllPopovers();
  btn("tool-measure").setAttribute("aria-pressed", String(measureMode));
  toast.show(
    measureMode
      ? "Measure active — hover elements to inspect distances."
      : "Measure off.",
  );
  draw();
};
btn("tool-measure").onclick = activateMeasure;
btn("ovf-measure").onclick = () => {
  closeAllPopovers();
  activateMeasure();
};

const openColors = () => {
  const open = togglePopover("#popover-colors", "tool-colors");
  if (open) colorInventory = renderColorsPanel(shadow, target, copyTextSnippet);
};
btn("tool-colors").onclick = openColors;
btn("ovf-colors").onclick = openColors;
btn("color-close").onclick = () => closeAllPopovers();
btn("color-eyedropper").onclick = async () => {
  const Ctor = (
    window as unknown as {
      EyeDropper?: new () => { open: () => Promise<{ sRGBHex: string }> };
    }
  ).EyeDropper;
  if (!Ctor) {
    toast.show("EyeDropper unavailable in this browser.");
    return;
  }
  try {
    const picked = await new Ctor().open();
    copyTextSnippet(picked.sRGBHex.toUpperCase(), "pixel color");
  } catch {
    toast.show("Eyedropper cancelled.");
  }
};
btn("color-exp-css").onclick = () =>
  copyTextSnippet(
    formatTokensExport(
      colorInventory ?? renderColorsPanel(shadow, target, copyTextSnippet),
      "css",
    ),
    "CSS tokens",
  );
btn("color-exp-json").onclick = () =>
  copyTextSnippet(
    formatTokensExport(
      colorInventory ?? renderColorsPanel(shadow, target, copyTextSnippet),
      "json",
    ),
    "JSON tokens",
  );
btn("color-exp-tw").onclick = () =>
  copyTextSnippet(
    formatTokensExport(
      colorInventory ?? renderColorsPanel(shadow, target, copyTextSnippet),
      "tailwind",
    ),
    "Tailwind config",
  );

const openAssets = () => {
  const open = togglePopover("#popover-assets", "tool-assets");
  if (open)
    discoveredAssets = renderAssetsPanel(shadow, assetFilter, (markup, name) =>
      copyTextSnippet(markup, name),
    );
};
btn("tool-assets").onclick = openAssets;
btn("ovf-assets").onclick = openAssets;
btn("asset-close").onclick = () => closeAllPopovers();
for (const fBtn of shadow.querySelectorAll<HTMLButtonElement>(
  "[data-asset-filter]",
)) {
  fBtn.onclick = () => {
    assetFilter = fBtn.dataset.assetFilter as typeof assetFilter;
    for (const b of shadow.querySelectorAll<HTMLButtonElement>(
      "[data-asset-filter]",
    ))
      b.setAttribute("aria-pressed", String(b === fBtn));
    discoveredAssets = renderAssetsPanel(shadow, assetFilter, (markup, name) =>
      copyTextSnippet(markup, name),
    );
  };
}
btn("asset-download-all").onclick = () => {
  const items = discoveredAssets.length
    ? discoveredAssets
    : renderAssetsPanel(shadow, assetFilter);
  const blob = new Blob(
    [
      JSON.stringify(
        items.map(({ name, kind, format, width, height, downloadName }) => ({
          name,
          kind,
          format,
          width,
          height,
          downloadName,
        })),
        null,
        2,
      ),
    ],
    { type: "application/json" },
  );
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "to-figma-assets-manifest.json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  toast.show(`Saved manifest for ${items.length} assets.`);
};

btn("tool-responsive").onclick = () => {
  const open = togglePopover("#popover-responsive", "tool-responsive");
  if (open) renderViewportPopover();
};
btn("vp-pop-close").onclick = () => closeAllPopovers();
btn("vp-more").onclick = () => {
  prefs.showAllViewports = !prefs.showAllViewports;
  savePrefs();
  renderViewportPopover();
};
btn("vp-all").onclick = () => {
  const shown = prefs.showAllViewports
    ? VIEWPORT_PRESETS.map((p) => p.id)
    : ["desktop", "tablet-portrait", "mobile"];
  prefs.selected.splice(
    0,
    prefs.selected.length,
    "current",
    ...shown,
    ...(prefs.custom.on ? ["custom"] : []),
  );
  savePrefs();
  renderViewportPopover();
};
btn("vp-none").onclick = () => {
  prefs.selected.length = 0;
  prefs.custom.on = false;
  savePrefs();
  renderViewportPopover();
};
btn("vp-preview-btn").onclick = () => {
  const stage = get("#vp-preview-stage");
  stage.hidden = !stage.hidden;
  if (stage.hidden) {
    stage.replaceChildren();
    return;
  }
  const vps = selectedViewports()
    .filter((v) => v.id !== "current")
    .slice(0, 3);
  if (!vps.length) {
    stage.textContent = "Select Desktop, Tablet, or Mobile presets to preview.";
    return;
  }
  stage.replaceChildren(
    ...vps.map((vp) => {
      const card = document.createElement("div");
      card.style.cssText =
        "flex:none;border:1px solid var(--ui-border);border-radius:8px;overflow:hidden;background:var(--ui-bg)";
      const head = document.createElement("div");
      head.style.cssText =
        "padding:3px 6px;font-size:11px;border-bottom:1px solid var(--ui-border)";
      head.textContent = `${vp.label} (${vp.width}×${vp.height})`;
      const scale = Math.min(0.24, 180 / Math.max(240, vp.width));
      const wrap = document.createElement("div");
      wrap.style.cssText = `width:${Math.round(vp.width * scale)}px;height:${Math.round(vp.height * scale)}px;overflow:hidden`;
      if (location.protocol === "file:") {
        wrap.textContent = "Live iframe preview unavailable on file://";
        wrap.style.cssText +=
          ";padding:6px;font-size:11px;color:var(--ui-muted)";
      } else {
        const frame = document.createElement("iframe");
        frame.src = location.href;
        frame.style.cssText = `width:${vp.width}px;height:${vp.height}px;border:0;transform-origin:top left;transform:scale(${scale});background:#fff`;
        wrap.append(frame);
      }
      card.append(head, wrap);
      return card;
    }),
  );
};
btn("vp-apply-copy").onclick = () => {
  togglePopover("#popover-copy", "copy-chevron");
};
btn("retry-failed").onclick = () => startSession("retry");
frameRetryButton.onclick = () => {
  if (running) return;
  prefs.allowFrame = true;
  savePrefs();
  syncSettingsUi();
  captureState = undefined;
  retryIds = [];
  payload = "";
  lastTransferSucceeded = false;
  startSession("start");
};
btn("recapture").onclick = () => {
  captureState = undefined;
  payload = "";
  lastTransferSucceeded = false;
  startSession("start");
};
btn("discard").onclick = () => {
  if (captureState) {
    try {
      sessionPort?.postMessage({ type: "discard", sessionId: captureState.id });
    } catch {}
  }
  captureState = undefined;
  retryIds = [];
  payload = "";
  lastTransferSucceeded = false;
  renderStates();
  updateCopyControls();
  toast.show("Capture discarded.");
};

// Unified Copy split action & explicit Copy panel
const triggerPrimaryCopy = () => {
  // A new Copy reads the live page. Retry, Save and History explicitly use prepared data.
  if (!recordingBase && !recordingVariants.length) {
    captureState = undefined;
    lastData = undefined;
    quickKey = "";
  }
  void executeTransfer(effectiveCopyMode());
};
copyPrimary.onclick = (e) => {
  if (!e.isTrusted || running) return;
  triggerPrimaryCopy();
};
btn("copy-panel-go").onclick = (e) => {
  if (!e.isTrusted || running) return;
  triggerPrimaryCopy();
};
copyChevron.onclick = () => {
  syncCopyModeMenu();
  updateCopyControls();
  togglePopover("#popover-copy", "copy-chevron");
};
btn("dock-brand").onclick = () => {
  if (running) return;
  updateCopyControls();
  togglePopover("#popover-capture", "dock-brand");
};
btn("capture-menu-close").onclick = () => closeAllPopovers();
btn("capture-menu-more").onclick = () => {
  closeAllPopovers();
  syncCopyModeMenu();
  updateCopyControls();
  togglePopover("#popover-copy", "copy-chevron");
};
btn("capture-menu-go").onclick = (e) => {
  if (
    !e.isTrusted ||
    running ||
    (e.currentTarget as HTMLButtonElement).disabled
  )
    return;
  closeAllPopovers();
  triggerPrimaryCopy();
};
btn("capture-page").onclick = () => chooseCaptureScope("page");
btn("capture-component").onclick = () => chooseCaptureScope("component");
btn("device-desktop").onclick = () => setDeviceChoice("desktop");
btn("device-tablet").onclick = () => setDeviceChoice("tablet");
btn("device-mobile").onclick = () => setDeviceChoice("mobile");
btn("device-current").onclick = () => setDeviceChoice("current");
btn("copy-pop-close").onclick = () => closeAllPopovers();
btn("warn-pop-close").onclick = () => closeAllPopovers();
btn("warn-retry-hidden").onclick = () => {
  closeAllPopovers();
  void retryIncludingHiddenText();
};
btn("warn-switch-adv").onclick = () => {
  prefs.copyMode = "plugin";
  savePrefs();
  updateCopyControls();
  closeAllPopovers();
  switchToDeepCapture();
};
btn("scope-element").onclick = () => {
  clearRecordedStates();
  if (!target || !target.isConnected) {
    toast.show("Click an element on the page first.");
    return;
  }
  prefs.scope = "element";
  lastTransferSucceeded = false;
  updateCopyControls();
  void runCapture();
};
btn("scope-full").onclick = () => {
  clearRecordedStates();
  prefs.scope = "full";
  extras.length = 0;
  history.length = 0;
  lastTransferSucceeded = false;
  updateCopyControls();
  void select(document.body || document.documentElement, false, true);
};
btn("scope-visible").onclick = () => {
  clearRecordedStates();
  prefs.scope = "visible";
  extras.length = 0;
  history.length = 0;
  lastTransferSucceeded = false;
  updateCopyControls();
  void select(document.body || document.documentElement, false, true);
};
btn("mode-plugin").onclick = () => {
  prefs.copyMode = "plugin";
  savePrefs();
  syncCopyModeMenu();
  updateCopyControls();
};
btn("mode-quick").onclick = () => {
  if (selectedViewports().length > 1) return;
  clearRecordedStates(true);
  prefs.copyMode = "quick";
  savePrefs();
  syncCopyModeMenu();
  updateCopyControls();
};
btn("quick-font-orig").onclick = () => {
  prefs.fontMode = "original";
  prefs.fontModeExplicit = true;
  savePrefs();
  syncCopyModeMenu();
};
btn("quick-font-arial").onclick = () => {
  prefs.fontMode = "arial";
  prefs.fontModeExplicit = true;
  savePrefs();
  syncCopyModeMenu();
};
btn("quick-switch-adv").onclick = () => {
  switchToDeepCapture();
};
btn("copy-edit-sizes").onclick = () => {
  renderViewportPopover();
  togglePopover("#popover-responsive", "tool-responsive");
};
btn("download").onclick = () => {
  closeAllPopovers();
  downloadBundle();
};

// More menu (Tools, History, Settings, Localhost Bridge)
{
  const h = location.hostname.toLowerCase();
  const isLocal =
    h === "localhost" ||
    h === "127.0.0.1" ||
    h === "::1" ||
    h === "[::1]" ||
    location.protocol === "file:";
  btn("bridge-btn").hidden = !isLocal;
}
btn("bridge-btn").onclick = async (e) => {
  if (!e.isTrusted) return;
  const r = await chrome.runtime.sendMessage({ type: "open-pair" });
  toast.show(
    r?.ok ? "Pair browser tab in the popup window." : "Unable to open pairing.",
  );
};
btn("more-btn").onclick = () => {
  const open = togglePopover("#popover-more", "more-btn");
  if (open) {
    renderHistoryList();
    renderCapturePreviewBox();
  }
};
btn("more-close").onclick = () => closeAllPopovers();
btn("how-it-works-btn").onclick = () => {
  closeAllPopovers();
  get("#onboard-bar").hidden = false;
  positionFloatingPanels();
};
for (const [tabId, paneId] of [
  ["more-tab-tools", "more-pane-tools"],
  ["more-tab-history", "more-pane-history"],
  ["more-tab-settings", "more-pane-settings"],
] as const) {
  btn(tabId).onclick = () => {
    for (const tid of [
      "more-tab-tools",
      "more-tab-history",
      "more-tab-settings",
    ])
      btn(tid).setAttribute("aria-pressed", String(tid === tabId));
    for (const pid of [
      "more-pane-tools",
      "more-pane-history",
      "more-pane-settings",
    ])
      get(`#${pid}`).hidden = pid !== paneId;
    if (paneId === "more-pane-history") renderHistoryList();
  };
}

function renderGridOverlay() {
  const overlay = get("#grid-overlay");
  const active = btn("grid-toggle").getAttribute("aria-pressed") === "true";
  get("#grid-controls").hidden = !active;
  if (!active) {
    overlay.style.display = "none";
    overlay.replaceChildren();
    return;
  }
  const cols = Math.max(
    1,
    Math.min(24, Number(get<HTMLInputElement>("#grid-cols").value) || 12),
  );
  const gutter = Math.max(
    0,
    Math.min(64, Number(get<HTMLInputElement>("#grid-gutter").value) || 16),
  );
  const margin = Math.max(
    0,
    Math.min(200, Number(get<HTMLInputElement>("#grid-margin").value) || 24),
  );
  const opacity =
    Math.max(
      5,
      Math.min(80, Number(get<HTMLInputElement>("#grid-opacity").value) || 14),
    ) / 100;
  overlay.style.cssText = `position:fixed;inset:0;pointer-events:none;z-index:0;display:grid;grid-template-columns:repeat(${cols},minmax(0,1fr));gap:${gutter}px;padding:0 ${margin}px;`;
  overlay.replaceChildren(
    ...Array.from({ length: cols }, () => {
      const col = document.createElement("div");
      col.style.cssText = `height:100%;background:rgba(237,121,95,${opacity});border-left:1px solid rgba(237,121,95,${Math.min(0.6, opacity * 2)});border-right:1px solid rgba(237,121,95,${Math.min(0.6, opacity * 2)});`;
      return col;
    }),
  );
}
btn("grid-toggle").onclick = () => {
  btn("grid-toggle").setAttribute(
    "aria-pressed",
    String(btn("grid-toggle").getAttribute("aria-pressed") !== "true"),
  );
  renderGridOverlay();
};
for (const gid of [
  "#grid-cols",
  "#grid-gutter",
  "#grid-margin",
  "#grid-opacity",
])
  get(gid).addEventListener("input", renderGridOverlay);

btn("anim-btn").onclick = () => {
  const open = btn("anim-btn").getAttribute("aria-pressed") !== "true";
  btn("anim-btn").setAttribute("aria-pressed", String(open));
  const animBox = get("#anim-box");
  animBox.hidden = !open;
  if (!open) return;
  const anim = inspectElementAnimations(target || document.body);
  const rows: Array<[string, string]> = [
    ...anim.transitions.map((t): [string, string] => [
      `Transition (${t.property})`,
      `${t.duration} · ${t.timing}`,
    ]),
    ...anim.cssAnimations.map((a): [string, string] => [
      `Keyframes ${a.name}`,
      `${a.duration} · ${a.timing}`,
    ]),
    ...anim.waapi.map((w): [string, string] => [
      `WAAPI ${w.animationName}`,
      `${w.durationMs}ms`,
    ]),
  ];
  if (!rows.length)
    rows.push(["Motion", "No transitions or animations on selection."]);
  animBox.replaceChildren(
    ...rows.map(([k, v]) => {
      const r = document.createElement("div");
      r.className = "kv-row";
      r.innerHTML = `<span>${k}</span><code>${v}</code>`;
      return r;
    }),
  );
};

function renderCodePreview() {
  get("#code-pre").textContent = generateCodeSnippet(
    target || document.body,
    activeCodeFormat,
  );
}
btn("code-btn").onclick = () => {
  const open = btn("code-btn").getAttribute("aria-pressed") !== "true";
  btn("code-btn").setAttribute("aria-pressed", String(open));
  get("#code-box").hidden = !open;
  if (open) renderCodePreview();
};
for (const b of shadow.querySelectorAll<HTMLButtonElement>("[data-code-fmt]")) {
  b.onclick = () => {
    activeCodeFormat = b.dataset.codeFmt as CodeExportFormat;
    for (const other of shadow.querySelectorAll<HTMLButtonElement>(
      "[data-code-fmt]",
    ))
      other.setAttribute("aria-pressed", String(other === b));
    renderCodePreview();
  };
}
btn("code-copy").onclick = () =>
  copyTextSnippet(get("#code-pre").textContent || "", activeCodeFormat);
btn("code-download").onclick = () =>
  downloadCodeSnippet(get("#code-pre").textContent || "", activeCodeFormat);
btn("preview-btn").onclick = () => {
  const box = get("#panel-preview");
  box.hidden = !box.hidden;
  if (!box.hidden) renderCapturePreviewBox();
};
btn("history-clear").onclick = () => {
  void clearNonFavoriteHistory().then((list) => {
    cachedHistory = list;
    renderHistoryList();
  });
};
btn("theme-cycle").onclick = () => {
  const order: Array<"dark" | "light" | "system"> = ["dark", "light", "system"];
  prefs.theme = order[(order.indexOf(prefs.theme) + 1) % order.length];
  savePrefs();
  syncSettingsUi();
};
btn("theme-capture-btn").onclick = async (e) => {
  if (!e.isTrusted || running) return;
  const rootEl = document.documentElement;
  const targetEl = target && prefs.scope === "element" ? target : document.body;
  if (!targetEl) return;
  const hadAttr = rootEl.hasAttribute("data-theme");
  const origAttr = rootEl.getAttribute("data-theme");
  const hadDark = rootEl.classList.contains("dark");
  const origBg = getComputedStyle(document.body || rootEl).backgroundColor;
  const ctrl = new AbortController();
  const baseCap = await captureSelection(
    [targetEl],
    ctrl.signal,
    () => {},
    true,
    {
      suppliedFiles,
      ...captureOptionsForScope({ captureMapStates: false }),
    },
  );
  let altCap: Capture | undefined;
  let altLabel = "Alternate theme";
  try {
    const wantsLight = origAttr === "dark" || hadDark;
    altLabel = wantsLight ? "Light theme" : "Dark theme";
    rootEl.setAttribute("data-theme", wantsLight ? "light" : "dark");
    rootEl.classList.toggle("dark", !wantsLight);
    await new Promise((r) =>
      requestAnimationFrame(() => requestAnimationFrame(r)),
    );
    if (getComputedStyle(document.body || rootEl).backgroundColor !== origBg) {
      altCap = await captureSelection(
        [targetEl],
        ctrl.signal,
        () => {},
        true,
        {
          suppliedFiles,
          ...captureOptionsForScope({ captureMapStates: false }),
        },
      );
    }
  } finally {
    if (hadAttr && origAttr !== null)
      rootEl.setAttribute("data-theme", origAttr);
    else rootEl.removeAttribute("data-theme");
    rootEl.classList.toggle("dark", hadDark);
  }
  if (!altCap) {
    toast.show("Page does not switch themes via root data-theme/.dark.");
    return;
  }
  lastData = combineCaptureVariants(
    [
      {
        label: origAttr === "dark" || hadDark ? "Dark theme" : "Light theme",
        capture: baseCap,
      },
      { label: altLabel, capture: altCap },
    ],
    undefined,
    "first",
  );
  payload = prefix + JSON.stringify(lastData);
  quickKey = configFingerprint();
  btn("preview-btn").disabled = false;
  const counts = countCaptureNodes(lastData);
  void saveHistoryEntry({
    title: `${document.title || "Page"} (Light + Dark)`,
    url: sanitizeSourceUrl(location.href) || "local",
    viewport: lastData.meta?.viewport ?? {
      width: window.innerWidth,
      height: window.innerHeight,
    },
    layers: counts.layers,
    texts: counts.texts,
    bundle: payload,
  }).then((list) => {
    cachedHistory = list;
    if (get("#popover-more").classList.contains("open")) renderHistoryList();
  });
  updateCopyControls();
  toast.show("Captured Light + Dark theme variants.");
};

btn("exit").onclick = stop;
btn("retry").onclick = (e) => {
  if (e.isTrusted && target) void runCapture(true);
};
scrollOpt.onchange = () => {
  clearRecordedStates(true);
  prefs.includeScrollable = scrollOpt.checked;
  savePrefs();
  updateCopyControls();
  if (target) void runCapture();
};
mapStatesInput.onchange = () => {
  clearRecordedStates(true);
  prefs.mapStates = mapStatesInput.checked;
  savePrefs();
  updateCopyControls();
  if (target) void runCapture();
};
hiddenOpacityInput.onchange = () => {
  clearRecordedStates(true);
  prefs.includeHiddenOpacity0 = hiddenOpacityInput.checked;
  savePrefs();
  if (target) void runCapture();
};

// Deep capture and recording controls
get<HTMLButtonElement>("#record-start").onclick = () => {
  void startRecording();
};
get<HTMLButtonElement>("#record-stop").onclick = () => finishRecording(true);
get<HTMLButtonElement>("#record-discard").onclick = () => {
  if (recording) {
    finishRecording(false);
    return;
  }
  const had =
    !!recordingBase ||
    recordingVariants.length > 0 ||
    recordingTransitions.length > 0;
  clearRecordedStates();
  if (had) toast.show("Recorded interaction states discarded.");
  updateCopyControls();
};
get<HTMLButtonElement>("#record-bar-stop").onclick = () =>
  finishRecording(true);
get<HTMLButtonElement>("#record-bar-discard").onclick = () =>
  finishRecording(false);
for (const [id, key] of [
  ["#deep-horizontal", "includeHorizontalScrollables"],
  ["#deep-vertical", "includeVerticalScrollables"],
  ["#deep-lazy", "loadLazyContent"],
] as const) {
  const el = shadow.querySelector<HTMLInputElement>(id);
  if (!el) continue;
  el.addEventListener("change", () => {
    clearRecordedStates(true);
    prefs[key] = el.checked;
    savePrefs();
    updateCopyControls();
    if (target && effectiveCopyMode() === "plugin") void runCapture();
  });
}
for (const [id, key] of [
  ["#deep-prototype", "generatePrototype"],
  ["#deep-preserve-scroll", "preserveScroll"],
] as const) {
  const el = shadow.querySelector<HTMLInputElement>(id);
  if (!el) continue;
  el.addEventListener("change", () => {
    prefs[key] = el.checked;
    savePrefs();
    if (lastData) {
      lastData.meta = {
        ...(lastData.meta ?? {}),
        options: { ...(lastData.meta?.options ?? {}), [key]: el.checked },
      };
      rebuildPayloadFromLastData();
    }
    updateCopyControls();
  });
}
for (const privId of ["#priv-emails", "#priv-tokens"]) {
  get<HTMLInputElement>(privId).onchange = () => {
    clearRecordedStates(true);
    quickKey = "";
    updateCopyControls();
    if (target) void runCapture();
  };
}
allowFrameInput.onchange = () => {
  prefs.allowFrame = allowFrameInput.checked;
  savePrefs();
  updateCopyControls();
};
get("#clipboard-budget").addEventListener("change", () => {
  const el = get<HTMLInputElement>("#clipboard-budget");
  prefs.clipboardMB = Math.min(128, Math.max(1, Number(el.value) || 24));
  el.value = String(prefs.clipboardMB);
  savePrefs();
});
for (const [element, key, floor] of [
  [maxScrollEl, "maxScrollExtent", 400],
  [maxNodesEl, "maxNodes", 50],
] as const) {
  element.addEventListener("change", () => {
    clearRecordedStates(true);
    prefs[key] = Math.max(floor, Number(element.value) || floor);
    element.value = String(prefs[key]);
    savePrefs();
    if (target) void runCapture();
  });
}
get<HTMLInputElement>("#vp-custom-on").addEventListener("change", (ev) => {
  const input = ev.target as HTMLInputElement;
  prefs.custom.on = input.checked;
  if (input.checked) {
    if (!prefs.selected.includes("custom")) prefs.selected.push("custom");
  } else {
    const idx = prefs.selected.indexOf("custom");
    if (idx >= 0) prefs.selected.splice(idx, 1);
  }
  savePrefs();
  reflectViewportSelection();
});
for (const [id, key] of [
  ["#vp-custom-w", "width"],
  ["#vp-custom-h", "height"],
] as const) {
  const el = get<HTMLInputElement>(id);
  const applyCustomDim = (clampOnInvalid: boolean) => {
    const raw = el.valueAsNumber;
    if (!Number.isFinite(raw)) {
      if (clampOnInvalid) el.value = String(prefs.custom[key]);
      return;
    } else {
      const clamped = Math.max(240, Math.min(3840, Math.round(raw)));
      if (!clampOnInvalid && (raw < 240 || raw > 3840)) return;
      prefs.custom[key] = clamped;
      if (clampOnInvalid) el.value = String(clamped);
    }
    if (!prefs.custom.on) {
      prefs.custom.on = true;
      (get("#vp-custom-on") as HTMLInputElement).checked = true;
    }
    if (!prefs.selected.includes("custom")) prefs.selected.push("custom");
    savePrefs();
    reflectViewportSelection();
  };
  el.addEventListener("input", () => applyCustomDim(false));
  el.addEventListener("change", () => applyCustomDim(true));
}
for (const [id, key] of [
  ["#sc-select", "select"],
  ["#sc-inspect", "inspect"],
  ["#sc-measure", "measure"],
  ["#sc-colors", "colors"],
  ["#sc-quick", "quickCopy"],
] as const) {
  get<HTMLInputElement>(id).addEventListener("change", (ev) => {
    const val = ((ev.target as HTMLInputElement).value || "")
      .trim()
      .toLowerCase()
      .slice(0, 1);
    if (!val) return;
    activeShortcuts = { ...activeShortcuts, [key]: val };
    (ev.target as HTMLInputElement).value = val;
    void saveShortcuts(activeShortcuts);
  });
}

btn("onboard-dismiss").onclick = () => {
  get("#onboard-bar").hidden = true;
  void markOnboardingSeen();
};
void loadOnboardingSeen().then((seen) => {
  if (!seen) get("#onboard-bar").hidden = false;
});
void loadHistory().then((list) => {
  cachedHistory = list;
});
void loadShortcuts().then((sc) => {
  activeShortcuts = sc;
  get<HTMLInputElement>("#sc-select").value = sc.select;
  get<HTMLInputElement>("#sc-inspect").value = sc.inspect;
  get<HTMLInputElement>("#sc-measure").value = sc.measure;
  get<HTMLInputElement>("#sc-colors").value = sc.colors;
  get<HTMLInputElement>("#sc-quick").value = sc.quickCopy;
});

renderViewportPopover();
syncSettingsUi();
loadPrefs();
updateCopyControls();

// Chrome background worker messaging (viewport runner & iframe capture)
if (typeof chrome !== "undefined" && chrome.runtime?.onMessage) {
  let active:
    { id: string; ctrl: AbortController; done: Promise<void> } | undefined;
  let saved: { id: string; offsets: [Element, number, number][] } | undefined;
  const restoredIds = new Set<string>();
  function restore(id: string) {
    if (restoredIds.has(id)) return true;
    if (saved?.id !== id) return false;
    const { offsets } = saved;
    for (const [el, x, y] of offsets)
      if (el.isConnected && (el.scrollTop !== y || el.scrollLeft !== x))
        el.scrollTo({ left: x, top: y, behavior: "instant" });
    const ok = offsets.every(
      ([el, x, y]) =>
        el.isConnected &&
        Math.abs(el.scrollLeft - x) < 1 &&
        Math.abs(el.scrollTop - y) < 1,
    );
    if (ok) {
      saved = undefined;
      restoredIds.add(id);
    }
    return ok;
  }
  const listener = (
    msg: any,
    sender: chrome.runtime.MessageSender,
    reply: (o: any) => void,
  ) => {
    if (sender.id !== chrome.runtime.id) return;
    const id = msg?.requestId;
    if (msg?.type === "read-metrics") {
      void routeKey(location.href).then(
        (key) =>
          reply({
            availableWidth: screen.availWidth,
            availableHeight: screen.availHeight,
            innerWidth: window.innerWidth,
            innerHeight: window.innerHeight,
            outerWidth: window.outerWidth,
            outerHeight: window.outerHeight,
            devicePixelRatio: window.devicePixelRatio || 1,
            key,
          }),
        () => reply({ ok: false }),
      );
      return true;
    }
    if (msg?.type === "confirm-rendered-surface") {
      const current = active;
      reply({
        ok: !!current && current.id === id && !current.ctrl.signal.aborted,
      });
      return;
    }
    if (msg?.type === "cancel-capture") {
      const current = active;
      if (current && current.id === id) {
        current.ctrl.abort();
        void current.done.then(() => reply({ ok: restore(id) }));
        return true;
      }
      reply({ ok: restore(id) });
      return;
    }
    if (msg?.type === "save-scroll") {
      restoredIds.delete(id);
      const offsets: [Element, number, number][] = [];
      for (const el of document.querySelectorAll("*"))
        if (el.scrollTop || el.scrollLeft)
          offsets.push([el, el.scrollLeft, el.scrollTop]);
      if (window.scrollX || window.scrollY)
        offsets.push([
          document.documentElement,
          window.scrollX,
          window.scrollY,
        ]);
      saved = { id, offsets };
      reply({ ok: true });
      return;
    }
    if (msg?.type === "restore-scroll") {
      reply({ ok: restore(id) });
      return;
    }
    if (!["capture-live-tab", "capture-iframe-viewport"].includes(msg?.type))
      return;
    if (active || saved?.id !== id) {
      reply({ ok: false, error: "Capture already running or cancelled." });
      return;
    }
    const ctrl = new AbortController();
    let settle!: () => void;
    active = { id, ctrl, done: new Promise<void>((r) => (settle = r)) };
    const url = location.href;
    const outlines = Array.from(
      shadow.querySelectorAll<HTMLElement>(
        "#box,#multi,#hover-box,#parent-box,#hud,#sel-bar,#measure-svg,#grid-overlay",
      ),
    );
    for (const node of outlines)
      node.style.setProperty("visibility", "hidden", "important");
    async function run() {
      const opts = {
        ...msg.options,
        requestId: id,
        visible: msg.scope?.mode === "visible",
      };
      const targetWarnings: string[] = [];
      if ((await routeKey(url)) !== msg.key) throw Error("Wrong page");
      const signal = ctrl.signal;
      signal.throwIfAborted();
      if (location.href !== url) throw Error("Tab navigated");
      const targets: Element[] = [];
      for (const ref of msg.type === "capture-live-tab"
        ? msg.scope?.targets || []
        : []) {
        const found = resolveTarget(document, ref);
        if (!found.ok) throw Error(found.reason);
        if (found.warning) targetWarnings.push(found.warning);
        targets.push(found.element);
      }
      const roots = targets.length ? targets : [document.body];
      const readSurface: import("./surface").ReadSurface = async (crop) => {
        const data = await chrome.runtime.sendMessage({
          type: "read-rendered-surface",
          requestId: id,
          crop,
        });
        return typeof data === "string" ? data : undefined;
      };
      const hideSurfaceOverlay = () => {
        host.style.setProperty("visibility", "hidden", "important");
        return () => host.style.removeProperty("visibility");
      };
      const cap =
        msg.type === "capture-live-tab"
          ? await captureSelection(roots, signal, () => {}, true, {
              ...opts,
              suppliedFiles,
              readSurface,
              hideSurfaceOverlay,
            })
          : await captureViewportInIframe(
              msg.width,
              msg.height,
              signal,
              () => {},
              true,
              { ...opts, readSurface, hideSurfaceOverlay },
              msg.scope,
            );
      signal.throwIfAborted();
      if (location.href !== url || cap.meta?.routeKey !== msg.key)
        throw Error("Tab navigated during capture");
      if (targetWarnings.length) cap.warnings.push(...targetWarnings);
      return cap;
    }
    void run()
      .finally(() => {
        active = undefined;
        settle();
        for (const node of outlines) node.style.removeProperty("visibility");
      })
      .then(
        (capture) => reply({ ok: true, capture }),
        (e) => reply({ ok: false, error: String(e) }),
      );
    return true;
  };
  chrome.runtime.onMessage.addListener(listener);
  lifetime.signal.addEventListener(
    "abort",
    () => {
      active?.ctrl.abort();
      if (saved) restore(saved.id);
      chrome.runtime.onMessage.removeListener(listener);
    },
    { once: true },
  );
}

// Page pointer/keyboard handlers
const capOpts = { capture: true, signal: lifetime.signal };
window.addEventListener(
  "pointermove",
  (e) => {
    if (recording) return;
    if (!selectMode && !measureMode) return;
    pointerX = e.clientX;
    pointerY = e.clientY;
    if (e.target instanceof Element && e.target !== host) {
      hovered = smartTarget(e.target, e.altKey);
      if (!locked && selectMode) target = hovered;
      scheduleDraw();
    }
  },
  capOpts,
);

for (const type of [
  "pointerdown",
  "mousedown",
  "mouseup",
  "pointerup",
  "click",
]) {
  window.addEventListener(
    type,
    (e) => {
      if (
        recording ||
        !selectMode ||
        running ||
        !e.isTrusted ||
        !(e.target instanceof Element) ||
        e.target === host
      )
        return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (type === "click" && e instanceof MouseEvent) {
        const picked = smartTarget(e.target, e.altKey);
        prefs.scope = "element";
        if (e.shiftKey && target) {
          const i = extras.indexOf(picked);
          if (i >= 0) extras.splice(i, 1);
          else if (picked !== target) extras.push(picked);
          updateCopyControls();
          void runCapture();
        } else {
          extras.length = 0;
          history.length = 0;
          void select(picked);
        }
      }
    },
    capOpts,
  );
}

let hudInputFocused = false;
shadow.addEventListener("focusin", (e) => {
  hudInputFocused =
    e.target instanceof HTMLInputElement ||
    e.target instanceof HTMLTextAreaElement ||
    (e.target as HTMLElement)?.isContentEditable;
});
shadow.addEventListener("focusout", () => {
  hudInputFocused = false;
});

function isEditableTarget(e: KeyboardEvent): boolean {
  if (hudInputFocused) return true;
  const check = (node: unknown) =>
    node instanceof HTMLInputElement ||
    node instanceof HTMLTextAreaElement ||
    node instanceof HTMLSelectElement ||
    (node instanceof HTMLElement &&
      (node.isContentEditable || node.getAttribute("role") === "textbox"));
  if (check(e.target) || check(document.activeElement)) return true;
  if (typeof e.composedPath === "function") {
    for (const node of e.composedPath()) {
      if (check(node)) return true;
    }
  }
  return false;
}

window.addEventListener("click", handleRecordClick, true);
window.addEventListener("pointerover", handleRecordHover, true);

window.addEventListener(
  "keydown",
  (e) => {
    if (!e.isTrusted) return;
    if (recording) return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (running) {
        sessionCancelHook?.();
        return;
      }
      const anyOpen = Object.keys(POPOVER_BUTTONS).some((s) =>
        get(s).classList.contains("open"),
      );
      if (anyOpen) closeAllPopovers();
      else stop();
      return;
    }
    if (isEditableTarget(e)) return;
    if (["ArrowUp", "ArrowDown"].includes(e.key)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!running) e.key === "ArrowUp" ? parentLayer() : childLayer();
      return;
    }
    if (!e.ctrlKey && !e.metaKey && !e.altKey && !running) {
      const k = e.key.toLowerCase();
      if (k === activeShortcuts.select) {
        btn("tool-select").click();
        e.preventDefault();
      } else if (k === activeShortcuts.inspect) {
        btn("inspect").click();
        e.preventDefault();
      } else if (k === activeShortcuts.measure) {
        btn("tool-measure").click();
        e.preventDefault();
      } else if (k === activeShortcuts.colors) {
        btn("tool-colors").click();
        e.preventDefault();
      } else if (k === activeShortcuts.quickCopy && !copyPrimary.disabled) {
        triggerPrimaryCopy();
        e.preventDefault();
      }
    }
  },
  capOpts,
);

window.addEventListener(
  "resize",
  () => {
    const size = shadow.querySelector("#vp-current-size");
    if (size) size.textContent = `${window.innerWidth}×${window.innerHeight}`;
    positionFloatingPanels();
    scheduleDraw();
  },
  { signal: lifetime.signal, passive: true },
);
window.addEventListener("scroll", scheduleDraw, capOpts);
window.addEventListener("pagehide", stop, capOpts);
