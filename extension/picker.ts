import { stable } from "./wait";
import { routeKey } from "../shared/identity";
import { copyCapture, copyQuickToFigma, type TransferResult } from "./transfer";
import type { FigmaClipboardResult } from "../shared/figma-kiwi";
import {
  estimateQuickCopyBudget,
  formatCopyCta,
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
import { generateCodeSnippet, type CodeExportFormat } from "./toolkit/code-export";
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
import { captureSelection, discoverBreakpoints } from "./capture";
import { combineCaptureVariants } from "../shared/bundle";
import { captureViewportInIframe } from "./responsive-frame";
import { unpack, sanitizeSourceUrl, type Capture } from "../shared/schema";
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
  type ViewportRequest,
} from "../shared/viewports";
import { resolveTarget, targetRef } from "./element-target";
import {
  configKey,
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
  fontMode: "original" | "inter";
  includeHiddenOpacity0: boolean;
  includeScrollable: boolean;
  maxScrollExtent: number;
  maxNodes: number;
  allowFrame: boolean;
  mapStates: boolean;
  clipboardMB: number;
  showAllViewports: boolean;
  theme: "dark" | "light" | "system";
};

const prefs: Prefs = {
  selected: [...DEFAULT_CAPTURE_VIEWPORTS],
  sizes: Object.fromEntries(
    VIEWPORT_PRESETS.map((p) => [p.id, [p.width, p.height] as [number, number]]),
  ),
  custom: { on: false, width: 1024, height: 1366 },
  scope: "element",
  copyMode: "quick",
  fontMode: "original",
  includeHiddenOpacity0: false,
  includeScrollable: true,
  maxScrollExtent: 12000,
  maxNodes: 2500,
  allowFrame: false,
  mapStates: false,
  clipboardMB: 24,
  showAllViewports: false,
  theme: "dark",
};

const breakpoints = discoverBreakpoints();
bpInfo.textContent = breakpoints.length
  ? `CSS Breakpoints: ${breakpoints.join("px, ")}px`
  : "CSS Breakpoints: none detected";

let saveTimer: ReturnType<typeof setTimeout> | undefined;
function flushPrefsNow() {
  if (!saveTimer || typeof chrome === "undefined" || !chrome.storage?.local) return;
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
    void chrome.storage.local.set({ capturePrefs: persisted }).catch(() => {});
  }, 180);
}

// Single-popover coordinator
const POPOVER_BUTTONS: Record<string, string | null> = {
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
    if (trigger.hasAttribute("aria-expanded")) trigger.setAttribute("aria-expanded", "false");
    else trigger.setAttribute("aria-pressed", "false");
  }
}

function positionFloatingPanels() {
  const dock = get("#to-figma-dock").getBoundingClientRect();
  if (!dock.width || !dock.height) return;
  const panels = Array.from(shadow.querySelectorAll<HTMLElement>(".popover.open:not(#panel-inspector)"));
  const onboard = get("#onboard-bar");
  if (!onboard.hidden) panels.push(onboard);
  for (const panel of panels) {
    if (!panel.offsetWidth) continue;
    const gap = 8;
    const width = panel.offsetWidth;
    const left = Math.max(8, Math.min(window.innerWidth - width - 8, dock.left + dock.width / 2 - width / 2));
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
    if (trigger.hasAttribute("aria-expanded")) trigger.setAttribute("aria-expanded", String(open));
    else trigger.setAttribute("aria-pressed", String(open));
  }
  if (open) {
    positionFloatingPanels();
    requestAnimationFrame(positionFloatingPanels);
  }
  return open;
}

attachDockChrome(shadow, () => closeAllPopovers(), lifetime.signal, positionFloatingPanels);

function syncCopyModeMenu() {
  btn("quick-font-orig").setAttribute("aria-pressed", String(prefs.fontMode === "original"));
  btn("quick-font-inter").setAttribute("aria-pressed", String(prefs.fontMode === "inter"));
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
    list.push(viewportRequest("custom", "Custom", prefs.custom.width, prefs.custom.height));
  return list;
}

type SessionViewState = {
  id: string;
  label: string;
  state: "pending" | "capturing" | "captured" | "failed" | "cancelled";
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
  const all = [target, ...extras].filter((el): el is Element => !!el && el.isConnected);
  if (prefs.scope === "element" || prefs.scope === "visible")
    for (const el of all) refs.push(targetRef(el));
  if (prefs.scope === "visible") refs.length = 0;
  return { mode: refs.length > 1 ? "multi" : prefs.scope, targets: refs };
}

function configSnapshot(sessionId = captureState?.id ?? makeId()): CaptureConfig {
  const viewports = selectedViewports();
  return {
    sessionId,
    sourceUrl: sanitizeSourceUrl(location.href),
    routeKey: location.href,
    documentId: ownerId,
    assetRevision,
    scope: scopeOf(),
    includeScrollable: prefs.includeScrollable,
    maxScrollExtent: prefs.maxScrollExtent,
    maxNodes: prefs.maxNodes,
    allowFrame: prefs.allowFrame,
    captureMapStates: prefs.mapStates,
    privacy: {
      redactEmails: get<HTMLInputElement>("#priv-emails").checked,
      redactTokens: get<HTMLInputElement>("#priv-tokens").checked,
    },
    viewports: viewports.map((v) => ({ id: v.id, label: v.label, width: v.width, height: v.height })),
    // Capture settings
    fullPage: true,
    nestedScrollables: prefs.includeScrollable,
  };
}
const configFingerprint = () => configKey(configSnapshot());
const freshSession = () => !!captureState && captureState.key === configFingerprint();
const capturedStates = () => (captureState?.viewports ?? []).filter((v) => v.state === "captured");

function deriveCopySessionState(): CopySessionState {
  if (running) return "capturing";
  const vps = selectedViewports();
  if (!vps.length) return "disabled";
  if (captureState) {
    const captured = capturedStates().length;
    const failedCount = captureState.viewports.filter((v) => v.state === "failed" || v.state === "cancelled").length;
    if (!freshSession()) return "stale";
    if (captured > 0 && failedCount > 0) return "partial";
    if (captured === 0 && failedCount > 0) return "failed";
    if (lastTransferSucceeded) return "done";
    return "idle";
  }
  if (lastTransferSucceeded && freshSession()) return "done";
  if (prefs.scope === "element" && (!target || !target.isConnected)) return "disabled";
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
      : "Advanced Copy, then paste in To Figma plugin";
  statusEl.innerHTML = `${targetPart} · ${nextStep}`;
}

function toggleCopyChip(id: string) {
  if (running) return;
  const idx = prefs.selected.indexOf(id);
  if (idx >= 0) prefs.selected.splice(idx, 1);
  else prefs.selected.push(id);
  if (id === "custom") prefs.custom.on = prefs.selected.includes("custom");
  savePrefs();
  renderViewportPopover();
}

function updateCopyControls() {
  const vps = selectedViewports();
  const hasSelection = !!target && target.isConnected;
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
  labelSpan.textContent = cta.primaryLabel;
  copyPrimary.disabled = cta.primaryDisabled;
  copyPrimary.dataset.tip = `${cta.primaryLabel} (Q)`;

  const panelGo = btn("copy-panel-go");
  panelGo.textContent = cta.primaryLabel;
  panelGo.disabled = cta.primaryDisabled;

  // Step 1: scope controls
  btn("scope-element").setAttribute("aria-checked", String(prefs.scope === "element"));
  btn("scope-full").setAttribute("aria-checked", String(prefs.scope === "full"));
  btn("scope-visible").setAttribute("aria-checked", String(prefs.scope === "visible"));
  btn("scope-element").disabled = !hasSelection;
  const scopeHint = get("#copy-scope-hint");
  if (prefs.scope === "element") {
    if (hasSelection) {
      const r = target!.getBoundingClientRect();
      scopeHint.textContent = `Component: ${readableElementLabel(target!)} (${Math.round(r.width)}×${Math.round(r.height)})`;
    } else {
      scopeHint.textContent = "Click an element on the page to enable Component copy.";
    }
  } else if (prefs.scope === "full") {
    scopeHint.textContent = "Entire scrollable page will be captured.";
  } else {
    scopeHint.textContent = `Current viewport (${window.innerWidth}×${window.innerHeight}) will be captured.`;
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
  pluginBtn.setAttribute("aria-checked", String(cta.effectiveRoute === "plugin"));
  get("#adv-sub").hidden = !cta.sizeChipsVisible;
  if (cta.sizeChipsVisible) {
    renderCopySizeChips(shadow, prefs.selected, prefs.sizes, prefs.custom, toggleCopyChip);
  }

  // P1-7: Upfront Full Page Quick Copy size estimate
  const budgetNote = get("#quick-budget-note");
  const budgetText = get("#quick-budget-text");
  const switchAdvBtn = btn("quick-switch-adv");
  if (cta.effectiveRoute === "quick" && prefs.scope === "full") {
    const domCount = document.body ? document.body.querySelectorAll("*").length : 0;
    const mediaCount = document.body ? document.body.querySelectorAll("img,svg,canvas").length : 0;
    const approxBytes = domCount * 1150 + mediaCount * 18000;
    const est = estimateQuickCopyBudget(
      domCount,
      approxBytes,
      prefs.maxNodes,
      prefs.clipboardMB * 1024 * 1024,
    );
    budgetNote.hidden = false;
    budgetNote.classList.toggle("warn", est.exceeds);
    budgetText.textContent = est.exceeds && est.reason
      ? `${est.label} · ${est.reason}`
      : `Full page estimate: ${est.label} (limit ${prefs.maxNodes.toLocaleString()} nodes / ${prefs.clipboardMB} MB)`;
    switchAdvBtn.hidden = !est.exceeds;
  } else {
    budgetNote.hidden = true;
    budgetNote.classList.remove("warn");
    switchAdvBtn.hidden = true;
  }

  get("#copy-panel-status").textContent = cta.panelStatus;
  updateDockStatus(cta.effectiveRoute);
}

function renderViewportPopover() {
  renderResponsiveCards(shadow, prefs.showAllViewports, prefs.selected, prefs.sizes, () => {
    savePrefs();
    reflectViewportSelection();
  });
  reflectViewportSelection();
}

function reflectViewportSelection() {
  const count = selectedViewports().length;
  get("#vp-summary").textContent = count === 1 ? "1 selected" : `${count} selected`;
  for (const input of shadow.querySelectorAll<HTMLInputElement>("#vp-grid [data-vp]")) {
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
  recaptureButton.hidden = !(captureState && !running);
  discardButton.hidden = !captureState;
  downloadButton.classList.toggle("disabled", !(payload || captureState?.bundle));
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
  get<HTMLInputElement>("#clipboard-budget").value = String(prefs.clipboardMB);
  host.setAttribute("data-theme", prefs.theme);
  btn("theme-cycle").textContent = `Theme: ${prefs.theme[0].toUpperCase() + prefs.theme.slice(1)}`;
  syncCopyModeMenu();
}

function loadPrefs() {
  if (typeof chrome === "undefined" || !chrome.storage?.local) return;
  void chrome.storage.local
    .get("capturePrefs")
    .then((state) => {
      const saved = state?.capturePrefs as Partial<Prefs> | undefined;
      if (!saved || typeof saved !== "object" || running) return;
      if (typeof saved.showAllViewports === "boolean") prefs.showAllViewports = saved.showAllViewports;
      if (Number.isInteger(saved.clipboardMB) && saved.clipboardMB! >= 1 && saved.clipboardMB! <= 128)
        prefs.clipboardMB = saved.clipboardMB!;
      if (Array.isArray(saved.selected))
        prefs.selected.splice(
          0,
          prefs.selected.length,
          ...saved.selected.filter((id) =>
            [...VIEWPORT_PRESETS.map((p) => p.id), "current", "custom"].includes(id),
          ),
        );
      if (saved.sizes && typeof saved.sizes === "object")
        for (const [id, pair] of Object.entries(saved.sizes))
          if (Array.isArray(pair) && pair.length === 2)
            prefs.sizes[id] = [Number(pair[0]) || 0, Number(pair[1]) || 0];
      if (saved.custom)
        prefs.custom = {
          on: !!saved.custom.on,
          width: Number(saved.custom.width) || 1024,
          height: Number(saved.custom.height) || 1366,
        };
      if (saved.copyMode === "plugin" || saved.copyMode === "quick")
        prefs.copyMode = saved.copyMode;
      if (saved.fontMode === "original" || saved.fontMode === "inter")
        prefs.fontMode = saved.fontMode;
      if (typeof saved.includeHiddenOpacity0 === "boolean")
        prefs.includeHiddenOpacity0 = saved.includeHiddenOpacity0;
      if (typeof saved.includeScrollable === "boolean") prefs.includeScrollable = saved.includeScrollable;
      if (Number(saved.maxScrollExtent) >= 400) prefs.maxScrollExtent = Number(saved.maxScrollExtent);
      if (Number(saved.maxNodes) >= 50) prefs.maxNodes = Number(saved.maxNodes);
      if (typeof saved.allowFrame === "boolean") prefs.allowFrame = saved.allowFrame;
      if (typeof saved.mapStates === "boolean") prefs.mapStates = saved.mapStates;
      if (saved.theme === "dark" || saved.theme === "light" || saved.theme === "system")
        prefs.theme = saved.theme;
      renderViewportPopover();
      syncSettingsUi();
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
    if (action && action !== raw && !raw.matches("h1,h2,h3,h4,h5,h6,article,section,header,main"))
      return action;
  }
  return raw;
}

function visibleParent(el: Element | null | undefined): Element | null {
  let cur = el?.parentElement ?? null;
  while (cur && getComputedStyle(cur).display === "contents") cur = cur.parentElement;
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
  const ext = format === "svg" ? "svg" : format === "json" ? "json" : format === "tailwind" || format === "react-tailwind" ? "html" : "js";
  const blob = new Blob([value], { type: format === "json" ? "application/json" : "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `to-figma-code-${Date.now()}.${ext}`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  toast.show(`Downloaded ${format} code.`);
}

function renderMeasureOverlay(active: Element | undefined, inspectEl: Element | null) {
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
  const bRect = inspectEl && inspectEl !== active ? inspectEl.getBoundingClientRect() : null;
  const boxInfo = getBoxRegion(active);

  const addRect = (x: number, y: number, w: number, h: number, fill: string, stroke = "none") => {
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
  if (mt > 0) addRect(r0.left, r0.top - mt, r0.width, mt, "rgba(237,121,95,0.22)");
  if (mb > 0) addRect(r0.left, r0.top + r0.height, r0.width, mb, "rgba(237,121,95,0.22)");
  if (ml > 0) addRect(r0.left - ml, r0.top, ml, r0.height, "rgba(237,121,95,0.22)");
  if (mr > 0) addRect(r0.left + r0.width, r0.top, mr, r0.height, "rgba(237,121,95,0.22)");
  if (pt > 0) addRect(r0.left, r0.top, r0.width, pt, "rgba(245,158,11,0.18)");
  if (pb > 0) addRect(r0.left, r0.top + r0.height - pb, r0.width, pb, "rgba(245,158,11,0.18)");
  if (pl > 0) addRect(r0.left, r0.top + pt, pl, Math.max(0, r0.height - pt - pb), "rgba(245,158,11,0.18)");
  if (pr > 0) addRect(r0.left + r0.width - pr, r0.top + pt, pr, Math.max(0, r0.height - pt - pb), "rgba(245,158,11,0.18)");

  const addLine = (x1: number, y1: number, x2: number, y2: number, color: string, dash?: string) => {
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
  addLine(pointerX, 0, pointerX, window.innerHeight, "rgba(237,121,95,0.24)", "3 3");
  addLine(0, pointerY, window.innerWidth, pointerY, "rgba(237,121,95,0.24)", "3 3");

  if (bRect) {
    const { segments, guides } = computeDistanceGuides(aRect, bRect);
    for (const g of guides) {
      if (g.axis === "x") addLine(g.pos, g.start, g.pos, g.end, "#a3a3a3", "4 3");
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
    const hScroll = active.scrollWidth > active.clientWidth + 1 && /auto|scroll/.test(cs.overflowX);
    const vScroll = active.scrollHeight > active.clientHeight + 1 && /auto|scroll/.test(cs.overflowY);
    if (hScroll || vScroll) {
      scrollTag.style.display = "block";
      scrollTag.textContent = `Scroll ${hScroll && vScroll ? "X+Y" : hScroll ? "X" : "Y"}`;
    } else {
      scrollTag.style.display = "none";
    }
    const parent = locked ? visibleParent(active) : null;
    if (parent && parent !== document.documentElement) place(parentBox, parent.getBoundingClientRect());
    else parentBox.style.display = "none";

    const extraCount = extras.filter((n) => n !== active && n.isConnected).length;
    if (locked && r.width > 8 && r.height > 8) {
      selBar.style.display = "flex";
      const label = readableElementLabel(active);
      get("#sel-name").textContent = `${label} · ${Math.round(r.width)} × ${Math.round(r.height)}`;
      btn("sel-up").disabled = !visibleParent(active);
      btn("sel-down").disabled = !(history.length || active.firstElementChild);
      btn("sel-multi").hidden = extraCount === 0;
      get("#sel-multi-count").textContent = `+${extraCount}`;
      const fullHeight = r.top <= 48 && r.bottom >= window.innerHeight - 130;
      const barTop = fullHeight
        ? Math.max(14, window.innerWidth >= 980 ? window.innerHeight - 64 : window.innerHeight - 122)
        : r.top > 48
          ? r.top - 46
          : Math.min(window.innerHeight - 130, r.bottom + 8);
      const barLeft = fullHeight ? 16 : Math.max(8, Math.min(window.innerWidth - 380, r.left));
      selBar.style.left = `${barLeft}px`;
      selBar.style.top = `${barTop}px`;
    } else {
      selBar.style.display = "none";
    }

    if (get("#panel-inspector").classList.contains("open")) {
      renderInspectorContent(shadow, active, inspectorTab, inspectorUnit, copyTextSnippet, (node) => {
        history.length = 0;
        void select(node);
      });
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
  updateDockStatus(selectedViewports().length > 1 ? "plugin" : prefs.copyMode);
}

function scheduleDraw() {
  if (drawQueued) return;
  drawQueued = true;
  requestAnimationFrame(() => {
    drawQueued = false;
    draw();
  });
}

function countCaptureNodes(cap: Capture) {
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
  const vp = lastData.meta?.viewport ?? { width: window.innerWidth, height: window.innerHeight };
  get("#preview-stats").textContent =
    `${vp.width}×${vp.height} · ${c.layers} layers · ${c.texts} text · ${c.images} images (${lastData.assets.length} assets)`;
  get("#preview-warnings").textContent = lastData.warnings.slice(0, 4).join("\n");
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
              { onResult: (res) => handleTransferResult("quick", res, "", item.bundle) },
              { budget: prefs.clipboardMB * 1024 * 1024, rasterizeSmallSvgs: true, fontMode: prefs.fontMode, context: copyWindowContext("quick") },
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
      if (!file.type.startsWith("image/") || file.size > 25 * 1024 * 1024 || suppliedFiles.has(file.name)) {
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
  toast.show(`Saved to-figma-bundle.json (${(payloadBytes(text) / (1024 * 1024)).toFixed(1)} MB).`);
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

function showQuickUnsupportedPrompt(summaryPrefix: string, bundleText?: string) {
  const prefixText = summaryPrefix ? `${summaryPrefix} ` : "";
  toast.show(
    `${prefixText}Quick Copy supports single-viewport captures only. Use Advanced Copy or Save as file.`,
    {
      actionLabel: bundleText ? "Use Advanced Copy" : undefined,
      onAction: bundleText
        ? () => {
            void transferAsPluginBundle(bundleText, summaryPrefix);
          }
        : undefined,
      secondaryLabel: bundleText ? "Save as file" : undefined,
      onSecondaryAction: bundleText ? () => downloadBundleText(bundleText) : undefined,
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
    if (ti) {
      const skipOp0 = ti.skipped.opacity0 ?? 0;
      const skippedTotal = Object.values(ti.skipped).reduce((sum, n) => sum + (n || 0), 0);
      parts.push(
        skippedTotal > 0
          ? `Captured ${ti.capturedTextLayers} text layers · ${skippedTotal} skipped${skipOp0 > 0 ? ` (${skipOp0} hidden by opacity: 0)` : ""}.`
          : `Captured ${ti.capturedTextLayers} text layers.`,
      );
    }
    const omittedNodes = trunc?.nodesOmitted ?? 0;
    if (omittedNodes > 0) {
      const maxNodes = activeCap?.meta?.options?.maxNodes ?? prefs.maxNodes;
      parts.push(`Truncated at ${maxNodes} nodes (${omittedNodes} elements omitted).`);
    }
    if (mode === "quick" && res.direct?.result?.requestedFonts?.length) {
      parts.push(`Figma may ask to replace ${res.direct.result.requestedFonts.join(", ")}. Choose a replacement and press Replace fonts.`);
    }
    const hasDetails =
      (activeCap?.warnings?.length ?? 0) > 0 ||
      (ti?.skipped.opacity0 ?? 0) > 0 ||
      (res.direct?.result?.requestedFonts?.length ?? 0) > 0 ||
      (res.direct?.result?.warnings?.length ?? 0) > 0 ||
      omittedNodes > 0 ||
      !!trunc?.reasons?.length;
    const canRetryHidden = !prefs.includeHiddenOpacity0 && (ti?.skipped.opacity0 ?? 0) > 0;
    toast.show(parts.join(" "), {
      durationMs: hasDetails || canRetryHidden ? 8000 : 4500,
      actionLabel: hasDetails ? "View details" : undefined,
      onAction: hasDetails ? () => openWarningsPanel(activeCap, res.direct?.result) : undefined,
      secondaryLabel: canRetryHidden ? "Include hidden text" : undefined,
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
    const label = mode === "quick" ? "Quick Copy" : "Advanced Copy";
    toast.show(
      `${label} opened one extra confirmation window because this page cannot write this clipboard format directly. Click Copy there to finish.`,
      { durationMs: 0 },
    );
    return;
  }
  if (res.status === "unsupported") {
    lastFailedTransfer = null;
    showQuickUnsupportedPrompt(summaryPrefix, bundleText);
    return;
  }
  if (res.status === "over-budget") {
    lastFailedTransfer = null;
    toast.show(text, {
      actionLabel: mode === "quick" && bundleText ? "Use Advanced Copy" : bundleText ? "Save as file" : undefined,
      onAction:
        mode === "quick" && bundleText
          ? () => {
              void transferAsPluginBundle(bundleText, summaryPrefix);
            }
          : bundleText
            ? () => downloadBundleText(bundleText)
            : undefined,
      secondaryLabel: mode === "quick" && bundleText ? "Save as file" : undefined,
      onSecondaryAction: mode === "quick" && bundleText ? () => downloadBundleText(bundleText) : undefined,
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
      onSecondaryAction: bundleText ? () => downloadBundleText(bundleText) : undefined,
    });
  }
}

function copyWindowContext(route: CopyMode) {
  const scopeLabel = prefs.scope === "element" ? "Component" : prefs.scope === "full" ? "Full page" : "Visible area";
  return {
    title: `${route === "quick" ? "Quick Copy" : "Advanced Copy"} · ${scopeLabel}`,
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
    { onResult: (res) => handleTransferResult("plugin", res, summaryPrefix, bundleText) },
    budget,
    context,
  );
}

function sessionSummary(): string {
  const state = captureState;
  if (!state) return "";
  const captured = state.viewports.filter((v) => v.state === "captured");
  const notes = state.viewports
    .filter((v) => v.state !== "captured")
    .map((v) =>
      v.reason
        ? `Not captured: ${v.label} — ${v.reason}`
        : `Not captured: ${v.label}`,
    );
  const head =
    captured.length === 0
      ? "Nothing was captured."
      : captured.length === state.viewports.length
        ? `Captured ${captured.length} screen size${captured.length === 1 ? "" : "s"}.`
        : `Captured ${captured.length} of ${state.viewports.length} screen sizes. Retry failed sizes or Save as file.`;
  return notes.length ? `${head}\n${notes.join("\n")}` : head;
}

function startSession(mode: "start" | "retry") {
  if (running) return;
  const viewports = selectedViewports();
  if (!viewports.length) {
    toast.show("Select at least one viewport.");
    return;
  }
  if (mode === "start") {
    const snapshot = configSnapshot(makeId());
    if (captureState && captureState.id !== snapshot.sessionId) {
      try {
        sessionPort?.postMessage({ type: "discard", sessionId: captureState.id });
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
        resolved: v.width && v.height ? { width: v.width, height: v.height } : undefined,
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

  toast.show(mode === "retry" ? "Retrying failed viewports…" : "Capturing selected viewports…", {
    durationMs: 0,
    actionLabel: "Cancel",
    onAction: () => {
      sessionCancelHook?.();
    },
  });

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
    if (message) toast.show(message);
    else toast.hide();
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
      if (Array.isArray(msg.viewports)) state.viewports = msg.viewports.map((v: any) => ({ ...v }));
      state.failed = Array.isArray(msg.failed) ? msg.failed : [];
      state.cancelled = Array.isArray(msg.cancelled) ? msg.cancelled : [];
      state.restoration = String(msg.restoration ?? "");
      retryIds = state.viewports.filter((v) => v.state === "failed" || v.state === "cancelled").map((v) => v.id);
      if (!header || !chunks.length) {
        state.bundle = "";
        state.complete = false;
        finish(sessionSummary() || "Capture cancelled.");
        return;
      }
      const verified = verifyPayload(chunks, header);
      if (!verified.ok) {
        state.bundle = "";
        state.complete = false;
        finish(`Transfer integrity check failed (${verified.error}).`);
        return;
      }
      state.bundle = verified.text;
      state.bytes = header.bytes;
      state.complete = retryIds.length === 0 && state.viewports.every((v) => v.state === "captured");
      const summary = sessionSummary();
      if (!state.complete || cancellationRequested) {
        finish(`${summary} Ready to save.`);
        return;
      }
      const effectiveRoute: CopyMode = state.viewports.length > 1 ? "plugin" : prefs.copyMode;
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
      const route = transferRoute(state.bundle, prefs.clipboardMB * 1024 * 1024);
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

  const sc = scopeOf();
  const opts = {
    allowFrame: prefs.allowFrame,
    includeScrollable: prefs.includeScrollable,
    fullPage: true,
    nestedScrollables: prefs.includeScrollable,
    includeHiddenOpacity0: prefs.includeHiddenOpacity0,
    maxScrollExtent: prefs.maxScrollExtent,
    maxNodes: prefs.maxNodes,
    captureMapStates: prefs.mapStates,
    privacy: {
      redactEmails: get<HTMLInputElement>("#priv-emails").checked,
      redactTokens: get<HTMLInputElement>("#priv-tokens").checked,
    },
  };
  channel.postMessage(
    mode === "retry"
      ? { type: "retry", sessionId: state.id, ownerId, ids: retryIds, scope: sc, options: opts }
      : {
          type: "start",
          sessionId: state.id,
          ownerId,
          viewports: viewports.map((v) => ({ id: v.id, label: v.label, width: v.width, height: v.height })),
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
    toast.show("Selected element was removed from the page. Select an element again.");
    return false;
  }
  const fingerprint = configFingerprint();
  btn("retry").hidden = true;
  locked = true;
  draw();
  job?.abort();
  const { signal } = (job = new AbortController());
  copyPrimary.disabled = true;
  lastTransferSucceeded = false;
  payload = "";
  lastData = undefined;
  lastKiwiResult = undefined;
  lastSurfacePending = false;
  const allTargets = [target, ...extras.filter((n) => n !== target && n.isConnected)];
  let surfaceNeedsCapture = false;
  try {
    const data = await captureSelection(
      prefs.scope === "visible" || prefs.scope === "full" ? [document.body] : allTargets,
      signal,
      () => {},
      retry,
      {
        suppliedFiles,
        includeScrollable: prefs.includeScrollable,
        fullPage: true,
        nestedScrollables: prefs.includeScrollable,
        includeHiddenOpacity0: prefs.includeHiddenOpacity0,
        maxScrollExtent: prefs.maxScrollExtent,
        maxNodes: prefs.maxNodes,
        visible: prefs.scope === "visible",
        captureMapStates: prefs.mapStates,
        privacy: {
          redactEmails: get<HTMLInputElement>("#priv-emails").checked,
          redactTokens: get<HTMLInputElement>("#priv-tokens").checked,
        },
        surfaceNeedsCapture: () => { surfaceNeedsCapture = true; },
      },
    );
    if (signal.aborted) return false;
    lastData = data;
    lastSurfacePending = surfaceNeedsCapture;
    btn("preview-btn").disabled = false;
    btn("retry").hidden = retry || !data.warnings.some((w) => w.includes("Unreadable or unloaded image"));
    payload = surfaceNeedsCapture ? "" : prefix + JSON.stringify(data);
    quickKey = fingerprint;
    if (payload) {
      const counts = countCaptureNodes(data);
      void saveHistoryEntry({
        title: document.title || data.root.name || "Selection",
        url: sanitizeSourceUrl(location.href) || "local",
        viewport: data.meta?.viewport ?? { width: window.innerWidth, height: window.innerHeight },
        layers: counts.layers,
        texts: counts.texts,
        bundle: payload,
      }).then((list) => {
        cachedHistory = list;
        if (get("#popover-more").classList.contains("open")) renderHistoryList();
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
      toast.show(String(e));
    }
    return false;
  }
}

async function select(el: Element, retry = false, isFullOrVisible = false) {
  target = el;
  if (!isFullOrVisible && prefs.scope !== "element") {
    prefs.scope = "element";
  }
  updateCopyControls();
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
  if (lastData) await executeTransfer(selectedViewports().length > 1 ? "plugin" : prefs.copyMode);
}

async function executeTransfer(kind: CopyMode, summaryPrefix = "") {
  const vps = selectedViewports();
  const effectiveKind: CopyMode = vps.length > 1 ? "plugin" : kind;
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
        { onResult: (res) => handleTransferResult("quick", res, summaryPrefix, captureState?.bundle, cap) },
        {
          budget: prefs.clipboardMB * 1024 * 1024,
          rasterizeSmallSvgs: true,
          fontMode: prefs.fontMode,
          context: copyWindowContext("quick"),
        },
      );
      return;
    }
    await transferAsPluginBundle(captureState.bundle, summaryPrefix);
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
    toast.show("Selected element was removed from the page. Select an element first.");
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
      { onResult: (res) => handleTransferResult("quick", res, summaryPrefix, payload, lastData) },
      {
        budget: prefs.clipboardMB * 1024 * 1024,
        rasterizeSmallSvgs: true,
        fontMode: prefs.fontMode,
        context: copyWindowContext("quick"),
      },
    );
    return;
  }

  if (!payload) {
    toast.show("Capture produced no transferable payload. Select an element and try again.");
    return;
  }
  await transferAsPluginBundle(payload, summaryPrefix);
}

async function retryLastTransfer() {
  if (lastFailedTransfer === "quick" && (lastData || captureState?.bundle)) {
    await executeTransfer("quick");
  } else if (lastFailedTransfer === "bundle" && (payload || captureState?.bundle)) {
    await executeTransfer("plugin");
  }
}

// Selection bar buttons
btn("sel-up").onclick = parentLayer;
btn("sel-down").onclick = childLayer;
btn("sel-full").onclick = () => {
  prefs.scope = "full";
  extras.length = 0;
  history.length = 0;
  updateCopyControls();
  void select(document.body || document.documentElement, false, true);
};
btn("sel-visible").onclick = () => {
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
  toast.show(selectMode ? "Select mode active." : "Browse mode active — interact with the page normally.");
  if (!selectMode) {
    hovered = undefined;
    draw();
  }
};

btn("inspect").onclick = () => {
  const open = togglePopover("#panel-inspector", "inspect");
  if (open) {
    renderInspectorContent(shadow, target, inspectorTab, inspectorUnit, copyTextSnippet, (node) => {
      history.length = 0;
      void select(node);
    });
  }
};
btn("insp-close").onclick = () => closeAllPopovers();
btn("insp-tab-el").onclick = () => {
  inspectorTab = "el";
  btn("insp-tab-el").setAttribute("aria-pressed", "true");
  btn("insp-tab-page").setAttribute("aria-pressed", "false");
  renderInspectorContent(shadow, target, inspectorTab, inspectorUnit, copyTextSnippet, (n) => void select(n));
};
btn("insp-tab-page").onclick = () => {
  inspectorTab = "page";
  btn("insp-tab-el").setAttribute("aria-pressed", "false");
  btn("insp-tab-page").setAttribute("aria-pressed", "true");
  renderInspectorContent(shadow, target, inspectorTab, inspectorUnit, copyTextSnippet, (n) => void select(n));
};
btn("unit-toggle").onclick = () => {
  const order: LengthUnit[] = ["px", "rem", "em"];
  inspectorUnit = order[(order.indexOf(inspectorUnit) + 1) % order.length];
  btn("unit-toggle").textContent = inspectorUnit;
  renderInspectorContent(shadow, target, inspectorTab, inspectorUnit, copyTextSnippet, (n) => void select(n));
};

const activateMeasure = () => {
  measureMode = !measureMode;
  if (measureMode) closeAllPopovers();
  btn("tool-measure").setAttribute("aria-pressed", String(measureMode));
  toast.show(measureMode ? "Measure active — hover elements to inspect distances." : "Measure off.");
  draw();
};
btn("tool-measure").onclick = activateMeasure;
btn("ovf-measure").onclick = () => { closeAllPopovers(); activateMeasure(); };

const openColors = () => {
  const open = togglePopover("#popover-colors", "tool-colors");
  if (open) colorInventory = renderColorsPanel(shadow, target, copyTextSnippet);
};
btn("tool-colors").onclick = openColors;
btn("ovf-colors").onclick = openColors;
btn("color-close").onclick = () => closeAllPopovers();
btn("color-eyedropper").onclick = async () => {
  const Ctor = (window as unknown as { EyeDropper?: new () => { open: () => Promise<{ sRGBHex: string }> } }).EyeDropper;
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
btn("color-exp-css").onclick = () => copyTextSnippet(formatTokensExport(colorInventory ?? renderColorsPanel(shadow, target, copyTextSnippet), "css"), "CSS tokens");
btn("color-exp-json").onclick = () => copyTextSnippet(formatTokensExport(colorInventory ?? renderColorsPanel(shadow, target, copyTextSnippet), "json"), "JSON tokens");
btn("color-exp-tw").onclick = () => copyTextSnippet(formatTokensExport(colorInventory ?? renderColorsPanel(shadow, target, copyTextSnippet), "tailwind"), "Tailwind config");

const openAssets = () => {
  const open = togglePopover("#popover-assets", "tool-assets");
  if (open) discoveredAssets = renderAssetsPanel(shadow, assetFilter, (markup, name) => copyTextSnippet(markup, name));
};
btn("tool-assets").onclick = openAssets;
btn("ovf-assets").onclick = openAssets;
btn("asset-close").onclick = () => closeAllPopovers();
for (const fBtn of shadow.querySelectorAll<HTMLButtonElement>("[data-asset-filter]")) {
  fBtn.onclick = () => {
    assetFilter = fBtn.dataset.assetFilter as typeof assetFilter;
    for (const b of shadow.querySelectorAll<HTMLButtonElement>("[data-asset-filter]"))
      b.setAttribute("aria-pressed", String(b === fBtn));
    discoveredAssets = renderAssetsPanel(shadow, assetFilter, (markup, name) => copyTextSnippet(markup, name));
  };
}
btn("asset-download-all").onclick = () => {
  const items = discoveredAssets.length ? discoveredAssets : renderAssetsPanel(shadow, assetFilter);
  const blob = new Blob([JSON.stringify(items.map(({ name, kind, format, width, height, downloadName }) => ({ name, kind, format, width, height, downloadName })), null, 2)], { type: "application/json" });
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
  const shown = prefs.showAllViewports ? VIEWPORT_PRESETS.map((p) => p.id) : ["desktop", "tablet-portrait", "mobile"];
  prefs.selected.splice(0, prefs.selected.length, "current", ...shown, ...(prefs.showAllViewports && prefs.custom.on ? ["custom"] : []));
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
  const vps = selectedViewports().filter((v) => v.id !== "current").slice(0, 3);
  if (!vps.length) {
    stage.textContent = "Select Desktop, Tablet, or Mobile presets to preview.";
    return;
  }
  stage.replaceChildren(
    ...vps.map((vp) => {
      const card = document.createElement("div");
      card.style.cssText = "flex:none;border:1px solid var(--ui-border);border-radius:8px;overflow:hidden;background:var(--ui-bg)";
      const head = document.createElement("div");
      head.style.cssText = "padding:3px 6px;font-size:11px;border-bottom:1px solid var(--ui-border)";
      head.textContent = `${vp.label} (${vp.width}×${vp.height})`;
      const scale = Math.min(0.24, 180 / Math.max(240, vp.width));
      const wrap = document.createElement("div");
      wrap.style.cssText = `width:${Math.round(vp.width * scale)}px;height:${Math.round(vp.height * scale)}px;overflow:hidden`;
      if (location.protocol === "file:") {
        wrap.textContent = "Live iframe preview unavailable on file://";
        wrap.style.cssText += ";padding:6px;font-size:11px;color:var(--ui-muted)";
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
btn("recapture").onclick = () => {
  captureState = undefined;
  payload = "";
  lastTransferSucceeded = false;
  startSession("start");
};
btn("discard").onclick = () => {
  if (captureState) {
    try { sessionPort?.postMessage({ type: "discard", sessionId: captureState.id }); } catch {}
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
  const effective: CopyMode = selectedViewports().length > 1 ? "plugin" : prefs.copyMode;
  void executeTransfer(effective);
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
  if (payload) void transferAsPluginBundle(payload, "");
  else void executeTransfer("plugin");
};
btn("scope-element").onclick = () => {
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
  prefs.scope = "full";
  extras.length = 0;
  history.length = 0;
  lastTransferSucceeded = false;
  updateCopyControls();
  void select(document.body || document.documentElement, false, true);
};
btn("scope-visible").onclick = () => {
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
  prefs.copyMode = "quick";
  savePrefs();
  syncCopyModeMenu();
  updateCopyControls();
};
btn("quick-font-orig").onclick = () => {
  prefs.fontMode = "original";
  savePrefs();
  syncCopyModeMenu();
};
btn("quick-font-inter").onclick = () => {
  prefs.fontMode = "inter";
  savePrefs();
  syncCopyModeMenu();
};
btn("quick-switch-adv").onclick = () => {
  prefs.copyMode = "plugin";
  savePrefs();
  syncCopyModeMenu();
  updateCopyControls();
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
  const isLocal = h === "localhost" || h === "127.0.0.1" || h === "::1" || h === "[::1]" || location.protocol === "file:";
  btn("bridge-btn").hidden = !isLocal;
}
btn("bridge-btn").onclick = async (e) => {
  if (!e.isTrusted) return;
  const r = await chrome.runtime.sendMessage({ type: "open-pair" });
  toast.show(r?.ok ? "Pair browser tab in the popup window." : "Unable to open pairing.");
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
    for (const tid of ["more-tab-tools", "more-tab-history", "more-tab-settings"])
      btn(tid).setAttribute("aria-pressed", String(tid === tabId));
    for (const pid of ["more-pane-tools", "more-pane-history", "more-pane-settings"])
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
  const cols = Math.max(1, Math.min(24, Number(get<HTMLInputElement>("#grid-cols").value) || 12));
  const gutter = Math.max(0, Math.min(64, Number(get<HTMLInputElement>("#grid-gutter").value) || 16));
  const margin = Math.max(0, Math.min(200, Number(get<HTMLInputElement>("#grid-margin").value) || 24));
  const opacity = Math.max(5, Math.min(80, Number(get<HTMLInputElement>("#grid-opacity").value) || 14)) / 100;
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
  btn("grid-toggle").setAttribute("aria-pressed", String(btn("grid-toggle").getAttribute("aria-pressed") !== "true"));
  renderGridOverlay();
};
for (const gid of ["#grid-cols", "#grid-gutter", "#grid-margin", "#grid-opacity"])
  get(gid).addEventListener("input", renderGridOverlay);

btn("anim-btn").onclick = () => {
  const open = btn("anim-btn").getAttribute("aria-pressed") !== "true";
  btn("anim-btn").setAttribute("aria-pressed", String(open));
  const animBox = get("#anim-box");
  animBox.hidden = !open;
  if (!open) return;
  const anim = inspectElementAnimations(target || document.body);
  const rows: Array<[string, string]> = [
    ...anim.transitions.map((t): [string, string] => [`Transition (${t.property})`, `${t.duration} · ${t.timing}`]),
    ...anim.cssAnimations.map((a): [string, string] => [`Keyframes ${a.name}`, `${a.duration} · ${a.timing}`]),
    ...anim.waapi.map((w): [string, string] => [`WAAPI ${w.animationName}`, `${w.durationMs}ms`]),
  ];
  if (!rows.length) rows.push(["Motion", "No transitions or animations on selection."]);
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
  get("#code-pre").textContent = generateCodeSnippet(target || document.body, activeCodeFormat);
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
    for (const other of shadow.querySelectorAll<HTMLButtonElement>("[data-code-fmt]"))
      other.setAttribute("aria-pressed", String(other === b));
    renderCodePreview();
  };
}
btn("code-copy").onclick = () => copyTextSnippet(get("#code-pre").textContent || "", activeCodeFormat);
btn("code-download").onclick = () => downloadCodeSnippet(get("#code-pre").textContent || "", activeCodeFormat);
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
  const baseCap = await captureSelection([targetEl], ctrl.signal, () => {}, false, {
    suppliedFiles,
    includeScrollable: prefs.includeScrollable,
    maxScrollExtent: prefs.maxScrollExtent,
    maxNodes: prefs.maxNodes,
    visible: prefs.scope === "visible",
    privacy: {
      redactEmails: get<HTMLInputElement>("#priv-emails").checked,
      redactTokens: get<HTMLInputElement>("#priv-tokens").checked,
    },
  });
  let altCap: Capture | undefined;
  let altLabel = "Alternate theme";
  try {
    const wantsLight = origAttr === "dark" || hadDark;
    altLabel = wantsLight ? "Light theme" : "Dark theme";
    rootEl.setAttribute("data-theme", wantsLight ? "light" : "dark");
    rootEl.classList.toggle("dark", !wantsLight);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    if (getComputedStyle(document.body || rootEl).backgroundColor !== origBg) {
      altCap = await captureSelection([targetEl], ctrl.signal, () => {}, false, {
        suppliedFiles,
        includeScrollable: prefs.includeScrollable,
        maxScrollExtent: prefs.maxScrollExtent,
        maxNodes: prefs.maxNodes,
        visible: prefs.scope === "visible",
        privacy: {
          redactEmails: get<HTMLInputElement>("#priv-emails").checked,
          redactTokens: get<HTMLInputElement>("#priv-tokens").checked,
        },
      });
    }
  } finally {
    if (hadAttr && origAttr !== null) rootEl.setAttribute("data-theme", origAttr);
    else rootEl.removeAttribute("data-theme");
    rootEl.classList.toggle("dark", hadDark);
  }
  if (!altCap) {
    toast.show("Page does not switch themes via root data-theme/.dark.");
    return;
  }
  lastData = combineCaptureVariants(
    [
      { label: origAttr === "dark" || hadDark ? "Dark theme" : "Light theme", capture: baseCap },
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
    viewport: lastData.meta?.viewport ?? { width: window.innerWidth, height: window.innerHeight },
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
btn("retry").onclick = (e) => { if (e.isTrusted && target) void runCapture(true); };
scrollOpt.onchange = () => { prefs.includeScrollable = scrollOpt.checked; savePrefs(); updateCopyControls(); if (target) void runCapture(); };
mapStatesInput.onchange = () => { prefs.mapStates = mapStatesInput.checked; savePrefs(); updateCopyControls(); if (target) void runCapture(); };
hiddenOpacityInput.onchange = () => { prefs.includeHiddenOpacity0 = hiddenOpacityInput.checked; savePrefs(); if (target) void runCapture(); };
for (const privId of ["#priv-emails", "#priv-tokens"]) {
  get<HTMLInputElement>(privId).onchange = () => {
    quickKey = "";
    updateCopyControls();
    if (target) void runCapture();
  };
}
allowFrameInput.onchange = () => { prefs.allowFrame = allowFrameInput.checked; savePrefs(); updateCopyControls(); };
get("#clipboard-budget").addEventListener("change", () => {
  const el = get<HTMLInputElement>("#clipboard-budget");
  prefs.clipboardMB = Math.min(128, Math.max(1, Number(el.value) || 24));
  el.value = String(prefs.clipboardMB);
  savePrefs();
});
for (const [element, key, floor] of [[maxScrollEl, "maxScrollExtent", 400], [maxNodesEl, "maxNodes", 50]] as const) {
  element.addEventListener("change", () => {
    prefs[key] = Math.max(floor, Number(element.value) || floor);
    element.value = String(prefs[key]);
    savePrefs();
    if (target) void runCapture();
  });
}
for (const [id, key] of [["#vp-custom-on", "on"], ["#vp-custom-w", "width"], ["#vp-custom-h", "height"]] as const) {
  get<HTMLInputElement>(id).addEventListener("change", (ev) => {
    const input = ev.target as HTMLInputElement;
    if (key === "on") {
      prefs.custom.on = input.checked;
      if (input.checked) {
        if (!prefs.selected.includes("custom")) prefs.selected.push("custom");
      } else {
        const idx = prefs.selected.indexOf("custom");
        if (idx >= 0) prefs.selected.splice(idx, 1);
      }
    } else {
      prefs.custom[key] = input.valueAsNumber;
      if (!prefs.custom.on) {
        prefs.custom.on = true;
        if (!prefs.selected.includes("custom")) prefs.selected.push("custom");
      }
    }
    savePrefs();
    reflectViewportSelection();
  });
}
for (const [id, key] of [["#sc-select", "select"], ["#sc-inspect", "inspect"], ["#sc-measure", "measure"], ["#sc-colors", "colors"], ["#sc-quick", "quickCopy"]] as const) {
  get<HTMLInputElement>(id).addEventListener("change", (ev) => {
    const val = ((ev.target as HTMLInputElement).value || "").trim().toLowerCase().slice(0, 1);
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
void loadOnboardingSeen().then((seen) => { if (!seen) get("#onboard-bar").hidden = false; });
void loadHistory().then((list) => { cachedHistory = list; });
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
  let active: { id: string; ctrl: AbortController; done: Promise<void> } | undefined;
  let saved: { id: string; offsets: [Element, number, number][] } | undefined;
  const restoredIds = new Set<string>();
  function restore(id: string) {
    if (restoredIds.has(id)) return true;
    if (saved?.id !== id) return false;
    const { offsets } = saved;
    for (const [el, x, y] of offsets)
      if (el.isConnected && (el.scrollTop !== y || el.scrollLeft !== x))
        el.scrollTo({ left: x, top: y, behavior: "instant" });
    const ok = offsets.every(([el, x, y]) => el.isConnected && Math.abs(el.scrollLeft - x) < 1 && Math.abs(el.scrollTop - y) < 1);
    if (ok) {
      saved = undefined;
      restoredIds.add(id);
    }
    return ok;
  }
  const listener = (msg: any, sender: chrome.runtime.MessageSender, reply: (o: any) => void) => {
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
      reply({ ok: !!current && current.id === id && !current.ctrl.signal.aborted });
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
        if (el.scrollTop || el.scrollLeft) offsets.push([el, el.scrollLeft, el.scrollTop]);
      if (window.scrollX || window.scrollY) offsets.push([document.documentElement, window.scrollX, window.scrollY]);
      saved = { id, offsets };
      reply({ ok: true });
      return;
    }
    if (msg?.type === "restore-scroll") {
      reply({ ok: restore(id) });
      return;
    }
    if (!["capture-live-tab", "capture-iframe-viewport"].includes(msg?.type)) return;
    if (active || saved?.id !== id) {
      reply({ ok: false, error: "Capture already running or cancelled." });
      return;
    }
    const ctrl = new AbortController();
    let settle!: () => void;
    active = { id, ctrl, done: new Promise<void>((r) => (settle = r)) };
    const url = location.href;
    const outlines = Array.from(shadow.querySelectorAll<HTMLElement>("#box,#multi,#hover-box,#parent-box,#hud,#sel-bar,#measure-svg,#grid-overlay"));
    for (const node of outlines) node.style.setProperty("visibility", "hidden", "important");
    async function run() {
      const opts = { ...msg.options, requestId: id, visible: msg.scope?.mode === "visible" };
      const targetWarnings: string[] = [];
      if ((await routeKey(url)) !== msg.key) throw Error("Wrong page");
      const signal = ctrl.signal;
      await stable(window, signal);
      signal.throwIfAborted();
      if (location.href !== url) throw Error("Tab navigated");
      const targets: Element[] = [];
      for (const ref of msg.type === "capture-live-tab" ? msg.scope?.targets || [] : []) {
        const found = resolveTarget(document, ref);
        if (!found.ok) throw Error(found.reason);
        if (found.warning) targetWarnings.push(found.warning);
        targets.push(found.element);
      }
      const roots = targets.length ? targets : [document.body];
      const readSurface: import("./surface").ReadSurface = async (crop) => {
        const data = await chrome.runtime.sendMessage({ type: "read-rendered-surface", requestId: id, crop });
        return typeof data === "string" ? data : undefined;
      };
      const cap =
        msg.type === "capture-live-tab"
          ? await captureSelection(roots, signal, () => {}, false, {
              ...opts,
              suppliedFiles,
              readSurface,
              hideSurfaceOverlay: () => {
                host.style.setProperty("visibility", "hidden", "important");
                return () => host.style.removeProperty("visibility");
              },
            })
          : await captureViewportInIframe(msg.width, msg.height, signal, () => {}, false, opts, msg.scope);
      signal.throwIfAborted();
      if (location.href !== url || cap.meta?.routeKey !== msg.key) throw Error("Tab navigated during capture");
      if (targetWarnings.length) cap.warnings.push(...targetWarnings);
      return cap;
    }
    void run()
      .finally(() => {
        active = undefined;
        settle();
        for (const node of outlines) node.style.removeProperty("visibility");
      })
      .then((capture) => reply({ ok: true, capture }), (e) => reply({ ok: false, error: String(e) }));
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
window.addEventListener("pointermove", (e) => {
  if (!selectMode && !measureMode) return;
  pointerX = e.clientX;
  pointerY = e.clientY;
  if (e.target instanceof Element && e.target !== host) {
    hovered = smartTarget(e.target, e.altKey);
    if (!locked && selectMode) target = hovered;
    scheduleDraw();
  }
}, capOpts);

for (const type of ["pointerdown", "mousedown", "mouseup", "pointerup", "click"]) {
  window.addEventListener(type, (e) => {
    if (!selectMode || running || !e.isTrusted || !(e.target instanceof Element) || e.target === host) return;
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
  }, capOpts);
}

let hudInputFocused = false;
shadow.addEventListener("focusin", (e) => {
  hudInputFocused = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || (e.target as HTMLElement)?.isContentEditable;
});
shadow.addEventListener("focusout", () => { hudInputFocused = false; });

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

window.addEventListener("keydown", (e) => {
  if (!e.isTrusted) return;
  if (e.key === "Escape") {
    e.preventDefault();
    e.stopImmediatePropagation();
    if (running) {
      sessionCancelHook?.();
      return;
    }
    const anyOpen = Object.keys(POPOVER_BUTTONS).some((s) => get(s).classList.contains("open"));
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
    if (k === activeShortcuts.select) { btn("tool-select").click(); e.preventDefault(); }
    else if (k === activeShortcuts.inspect) { btn("inspect").click(); e.preventDefault(); }
    else if (k === activeShortcuts.measure) { btn("tool-measure").click(); e.preventDefault(); }
    else if (k === activeShortcuts.colors) { btn("tool-colors").click(); e.preventDefault(); }
    else if (k === activeShortcuts.quickCopy && !copyPrimary.disabled) { triggerPrimaryCopy(); e.preventDefault(); }
  }
}, capOpts);

window.addEventListener("resize", () => {
  const size = shadow.querySelector("#vp-current-size");
  if (size) size.textContent = `${window.innerWidth}×${window.innerHeight}`;
  positionFloatingPanels();
  scheduleDraw();
}, { signal: lifetime.signal, passive: true });
window.addEventListener("scroll", scheduleDraw, capOpts);
window.addEventListener("pagehide", stop, capOpts);
