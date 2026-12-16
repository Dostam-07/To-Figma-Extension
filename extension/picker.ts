import { stable } from "./wait";
import { routeKey } from "../shared/identity";
import { copyCapture } from "./transfer";
import {
  captureSelection,
  discoverBreakpoints,
  type CaptureOptions,
} from "./capture";
import { captureViewportInIframe } from "./responsive-frame";
import { sanitizeSourceUrl, type Capture } from "../shared/schema";
import { prefix } from "../shared/transfer";
import {
  DEFAULT_CAPTURE_VIEWPORTS,
  VIEWPORT_PRESETS,
  viewportKind,
  viewportRequest,
  type ViewportKind,
  type ViewportRequest,
} from "../shared/viewports";
import { resolveTarget, targetRef } from "./element-target";
import {
  configKey,
  type CaptureConfig,
  type Scope,
  type TargetRef,
} from "../shared/session";
import {
  SAFE_CLIPBOARD_BYTES,
  payloadBytes,
  transferRoute,
  verifyPayload,
  type PayloadHeader,
} from "../shared/transfer";

const scope = globalThis as typeof globalThis & { stopPicker?: () => void };
scope.stopPicker?.();
const host = document.createElement("div");
host.setAttribute("data-to-figma-overlay", "");
host.style.cssText =
  "all:initial!important;position:fixed!important;inset:0!important;pointer-events:none!important;z-index:2147483647!important";
const shadow = host.attachShadow({ mode: "closed" });
shadow.innerHTML = `<style>
:host{--hud-bg:#11131d;--hud-surface:#1e2130;--hud-surface-hover:#2d3145;--hud-border:#31354a;--hud-ink:#f8fafc;--hud-muted:#cbd5e1;--hud-accent:#6366f1;--hud-accent-hover:#4f46e5;--hud-parent:#38bdf8;--hud-multi:#10b981}
*{box-sizing:border-box;font:12.5px/1.45 Inter,system-ui,sans-serif}
[hidden]{display:none!important}
@media(prefers-reduced-motion:reduce){*{transition:none!important}}
#parent-box{position:fixed;outline:1.5px dashed var(--hud-parent);background:transparent;display:none}
#hover-box{position:fixed;outline:1.5px dashed #a5b4fc;background:rgba(99,102,241,0.06);display:none}
#box{position:fixed;outline:2px solid var(--hud-accent);background:rgba(99,102,241,0.1);display:none}
.multi-box{position:fixed;outline:2px solid var(--hud-multi);background:rgba(16,185,129,0.08)}
#hud{position:fixed;background:var(--hud-bg);color:var(--hud-ink);border:1px solid var(--hud-border);padding:4px 8px;border-radius:7px;font:11px/1.35 system-ui,sans-serif;white-space:nowrap;box-shadow:0 4px 14px rgba(0,0,0,0.32);display:none}
#scroll-tag{position:absolute;top:4px;right:4px;background:#0f766e;color:#fff;padding:2px 6px;border-radius:5px;font:600 10px/1.2 system-ui,sans-serif;display:none}
aside{position:fixed;bottom:16px;left:50%;transform:translateX(-50%);width:max-content;max-width:95vw;max-height:64vh;overflow:auto;background:var(--hud-bg);color:var(--hud-ink);padding:12px;border-radius:14px;box-shadow:0 12px 32px rgba(0,0,0,0.35);pointer-events:auto;border:1px solid var(--hud-border)}
section{position:sticky;top:0;z-index:2;background:var(--hud-bg);display:flex;align-items:center;gap:6px;flex-wrap:wrap}
b{font-weight:500;margin-right:4px}
button{cursor:pointer;display:inline-flex;align-items:center;gap:4px;border:1px solid transparent;background:var(--hud-surface);border-radius:8px;padding:6px 8px;color:var(--hud-ink);font:500 12px/1.3 Inter,system-ui,sans-serif;transition:background 150ms ease,border-color 150ms ease}
button:hover:not(:disabled){background:var(--hud-surface-hover);border-color:var(--hud-border)}
button:focus-visible,input:focus-visible{outline:2px solid var(--hud-parent);outline-offset:2px}
button:disabled{opacity:.45;cursor:not-allowed}
button[aria-pressed="true"]{background:var(--hud-accent);color:#fff}
#copy{background:var(--hud-accent);font-weight:600;padding:6px 12px}
#copy:hover:not(:disabled){background:var(--hud-accent-hover)}
#crumbs{display:none;align-items:center;gap:4px;flex-wrap:wrap;margin-top:6px;max-width:680px}
#crumbs button{padding:2px 7px;border-radius:6px;font-size:11px;font-weight:500;background:var(--hud-surface);color:var(--hud-muted)}
#crumbs button:last-child{background:var(--hud-surface-hover);color:var(--hud-ink);font-weight:600}
#crumbs span{color:#64748b;font-size:11px;font-variant-numeric:tabular-nums}
.panel{display:none;margin-top:8px;padding-top:8px;border-top:1px solid var(--hud-border);font-size:11.5px;color:var(--hud-muted);max-width:680px}
.panel.open{display:block}
.grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:4px 12px;margin-bottom:6px}
.grid span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.grid strong{color:var(--hud-ink);font-weight:600}
.controls{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
input[type="number"],input[type="text"],input[type="url"]{background:var(--hud-surface);border:1px solid var(--hud-border);color:var(--hud-ink);border-radius:6px;padding:3px 7px;font:inherit}
.controls input[type="number"]{width:70px}
#bridge-row input[type="url"]{width:165px}
#bridge-row input[type="text"]{width:185px}
label{display:inline-flex;align-items:center;gap:5px;cursor:pointer;color:var(--hud-ink)}
small{display:block;color:var(--hud-muted);white-space:pre-line;max-width:640px;max-height:52px;overflow:auto}
small:not(:empty){margin-top:6px}
#vp-scope .seg{display:inline-flex;gap:2px;background:var(--hud-surface);border-radius:8px;padding:2px}
#vp-scope .seg button{background:transparent;padding:4px 8px;border-radius:6px;font-weight:500}
#vp-scope .seg button[aria-pressed="true"]{background:var(--hud-accent);color:#fff;font-weight:600}
#vp-viewports{margin-top:8px;padding-top:8px;border-top:1px solid var(--hud-border);max-width:680px}
#vp-viewports>header{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:5px}
#vp-viewports>header button{padding:3px 8px;font-size:11px}
#vp-viewports>header b{margin-right:auto}
#vp-summary{color:var(--hud-muted);font-size:11px;white-space:nowrap;font-variant-numeric:tabular-nums}
#vp-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(244px,1fr));gap:2px 12px}
.vp-row{display:flex;align-items:center;gap:5px;min-width:0;font-size:11px;line-height:1.35}
.vp-row label{display:inline-flex;align-items:center;gap:5px;min-width:0;flex:1}
.vp-row svg{flex:none;opacity:.8}
.vp-row .name{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.vp-row .dims{display:none;color:var(--hud-muted);font-variant-numeric:tabular-nums}
.vp-row input[type="number"]{width:48px;padding:1px 3px;text-align:right;font-size:11px}
.vp-row input[type="number"]:disabled{opacity:.45}
.vp-row .x{color:var(--hud-muted);font-size:10px}
#vp-custom{display:none;align-items:center;gap:6px;margin-top:5px}
#vp-custom.on{display:flex}
.progress{display:none;margin-top:6px;color:var(--hud-parent);font-size:11.5px}
.progress.on{display:block}
#cancel{display:none}
#cancel.on{display:inline-flex;border-color:#b91c1c}
#download{display:none}
#download.on{display:inline-flex}
#retry-failed{display:none}
#retry-failed.on{display:inline-flex;border-color:#b45309}
#recapture{display:none}
#recapture.on{display:inline-flex}
#discard{display:none}
#discard.on{display:inline-flex}
#vp-frame-row{display:inline-flex;align-items:center;gap:4px;font-size:11px;color:var(--hud-muted);white-space:nowrap}
#vp-states{list-style:none;margin:5px 0 0;padding:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:1px 12px;font-size:11px}
#vp-states:empty{display:none}
#vp-states li{display:flex;gap:5px;align-items:baseline;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#vp-states b{font-weight:500;font-size:10px}
#vp-states .captured{color:#4ade80}
#vp-states .failed{color:#fca5a5}
#vp-states .cancelled{color:#fcd34d}
#vp-states .capturing{color:var(--hud-parent)}
#vp-states .pending{color:#94a3b8}
#vp-states span{overflow:hidden;text-overflow:ellipsis;font-variant-numeric:tabular-nums}
@media(max-width:820px){
 aside{padding:8px 10px}
 #vp-grid{grid-template-columns:repeat(2,minmax(0,1fr))}
 #vp-states{grid-template-columns:1fr 1fr}
 .vp-row .name{max-width:104px}
}
/* One column below 560px: a two-up grid squeezes preset names to "D…" and
   clips the width field ("1440" reads as "144"), which is a data entry defect. */
@media(max-width:560px){
 aside{max-height:52vh;overflow:auto;overscroll-behavior:contain}
 .vp-row .name{max-width:none;font-size:0}
 .vp-row .name::before{content:attr(data-short);font-size:11px}
 .vp-row .dims{display:inline-block}
 .vp-row input[type=number],.vp-row .x{display:none}
 #vp-current-size{display:inline-block}
 #vp-states{grid-template-columns:1fr}
}
</style>
<div id="parent-box"></div>
<div id="multi"></div>
<div id="hover-box"></div>
<div id="box"><span id="scroll-tag"></span></div>
<div id="hud"></div>
<aside>
  <section>
    <b>Select an element</b>
    <button id="up" disabled>Parent</button>
    <button id="down" disabled>Child</button>
    <button id="full" title="Select full document body">Full page</button>
    <button id="inspect" aria-pressed="false" title="Toggle layout and breakpoint inspector">Inspector</button>
    <button id="bridge-btn" aria-pressed="false" title="Pair with local To Figma bridge for automated URL import">Bridge</button>
    <button id="files" hidden>Attach local images</button><input type="file" multiple id="file-list" accept="image/*" hidden>
    <button id="retry" hidden title="Contact public image hosts without credentials or a referrer">Retry public images</button>
    <button id="cancel" title="Stop the running capture">Cancel</button>
    <button id="download" title="Save the bundle as a file for the plugin instead of the clipboard">Save bundle</button>
    <button id="retry-failed" title="Capture only the viewports that failed">Retry failed</button>
    <button id="recapture" title="Capture the current website state again with the current settings">Recapture</button>
    <button id="discard" title="Discard the captured session">Discard</button>
    <button id="copy" disabled>Copy to Figma</button>
    <button id="exit" aria-label="Close"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12"/></svg></button>
  </section>
  <div id="vp-scope" class="panel open" style="display:flex;align-items:center;gap:10px">
    <b style="margin:0">Capture</b>
    <span class="seg" role="group" aria-label="Capture scope">
      <button id="scope-element" aria-pressed="true" title="Capture the selected element">Element</button>
      <button id="scope-full" aria-pressed="false" title="Capture the whole document">Full page</button>
      <button id="scope-visible" aria-pressed="false" title="Capture only what is visible in the viewport">Visible</button>
    </span>
    <label title="Include scrollable containers and their offscreen content"><input type="checkbox" id="scroll-opt" checked> Nested scroll</label>
    <label title="Hover interactive map elements and capture each changed visible state as a selectable variant with a prototype link"><input type="checkbox" id="map-states"> Map states</label>
  </div>
  <div id="vp-viewports">
    <header>
      <b>Viewports</b>
      <span id="vp-summary">1 selected</span>
      <button id="vp-more" aria-expanded="false" title="Show every preset and the custom size">More sizes</button>
      <label id="vp-frame-row" title="Independent frames reload the page: unsaved state, filters, modals and app initialisation can differ. Off by default."><input type="checkbox" id="allow-frame"> Reloads</label>
      <button id="vp-all" title="Select every preset">All</button>
      <button id="vp-none" title="Deselect every viewport">Clear</button>
    </header>
    <div id="vp-grid" role="group" aria-label="Capture viewport presets"></div>
    <div id="vp-custom">
      <label class="vp-row" style="flex:none"><input type="checkbox" id="vp-custom-on"> Custom</label>
      <input type="number" id="vp-custom-w" min="240" max="3840" step="1" value="1024" aria-label="Custom width">
      <span class="x" aria-hidden="true">×</span>
      <input type="number" id="vp-custom-h" min="240" max="3840" step="1" value="1366" aria-label="Custom height">
    </div>
    <div class="progress" id="progress" role="status" aria-live="polite"></div>
    <ul id="vp-states" role="list" aria-label="Viewport capture states"></ul>
  </div>
  <nav id="crumbs" aria-label="Selection path"></nav>
  <div id="details" class="panel">
    <div class="grid" id="metrics"></div>
    <div class="controls">
      <label>Max scroll px <input type="number" id="max-scroll" min="400" max="32768" value="12000"></label>
      <label>Max nodes <input type="number" id="max-nodes" min="50" max="10000" value="2500"></label>
      <label title="Bundles above this size are saved to a file instead of the clipboard">Clipboard MB <input id="clipboard-budget" type="number" min="1" max="128" value="24" style="width:56px"></label>
      <span id="bp-info"></span>
    </div>
  </div>
  <small role="status">Click to select · Shift+Click multi-select · Esc to cancel</small>
</aside>`;
document.documentElement.append(host);
const get = (selector: string) => shadow.querySelector<HTMLElement>(selector)!;
const button = (id: string) => get("#" + id) as HTMLButtonElement;
const box = get("#box"),
  hoverBox = get("#hover-box"),
  parentBox = get("#parent-box"),
  multiBox = get("#multi"),
  hud = get("#hud"),
  scrollTag = get("#scroll-tag"),
  crumbs = get("#crumbs"),
  metrics = get("#metrics"),
  bpInfo = get("#bp-info"),
  scrollOpt = get("#scroll-opt") as HTMLInputElement,
  maxScrollEl = get("#max-scroll") as HTMLInputElement,
  maxNodesEl = get("#max-nodes") as HTMLInputElement,
  status = get("small"),
  copy = button("copy"),
  grid = get("#vp-grid"),
  summary = get("#vp-summary"),
  progress = get("#progress"),
  cancelButton = button("cancel"),
  downloadButton = button("download"),
  retryFailedButton = button("retry-failed"),
  recaptureButton = button("recapture"),
  discardButton = button("discard"),
  allowFrameInput = get("#allow-frame") as HTMLInputElement,
  mapStatesInput = get("#map-states") as HTMLInputElement;

let target: Element | undefined,
  hovered: Element | undefined,
  locked = false,
  payload = "",
  lastData: Capture | undefined,
  quickKey = "",
  assetRevision = 0,
  job: AbortController | undefined,
  running = false,
  port: chrome.runtime.Port | undefined;
const extras: Element[] = [];
const history: Element[] = [];
const lifetime = new AbortController();
const breakpoints = discoverBreakpoints();
bpInfo.textContent = breakpoints.length
  ? `Breakpoints: ${breakpoints.join("px, ")}px`
  : "Breakpoints: none detected";

/** Preferences survive picker restarts because they describe the tool, not the page. */
type ScopeMode = "element" | "full" | "visible";
type Prefs = {
  selected: string[];
  sizes: Record<string, [number, number]>;
  custom: { on: boolean; width: number; height: number };
  scope: ScopeMode;
  includeScrollable: boolean;
  maxScrollExtent: number;
  maxNodes: number;
  allowFrame: boolean;
  mapStates: boolean;
  clipboardMB: number;
  showAllViewports: boolean;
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
  includeScrollable: true,
  maxScrollExtent: 12000,
  maxNodes: 2500,
  allowFrame: false,
  mapStates: false,
  clipboardMB: 24,
  showAllViewports: false,
};
let saveTimer: ReturnType<typeof setTimeout> | undefined;
function savePrefs() {
  if (typeof chrome === "undefined" || !chrome.storage?.local) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(
    () =>
      void chrome.storage.local.set({ capturePrefs: prefs }).catch(() => {}),
    180,
  );
}
function loadPrefs() {
  if (typeof chrome === "undefined" || !chrome.storage?.local) return;
  void chrome.storage.local
    .get("capturePrefs")
    .then((state) => {
      const saved = state?.capturePrefs as Partial<Prefs> | undefined;
      if (!saved || typeof saved !== "object" || running) return;
      if (typeof saved.showAllViewports === "boolean")
      prefs.showAllViewports = saved.showAllViewports;
    if (
        Number.isInteger(saved.clipboardMB) &&
        saved.clipboardMB! >= 1 &&
        saved.clipboardMB! <= 128
      ) {
        prefs.clipboardMB = saved.clipboardMB!;
        (get("#clipboard-budget") as HTMLInputElement).value = String(
          prefs.clipboardMB,
        );
      }
      if (Array.isArray(saved.selected))
        prefs.selected = saved.selected.filter((id) =>
          [...VIEWPORT_PRESETS.map((p) => p.id), "current", "custom"].includes(
            id,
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
      if (
        saved.scope === "element" ||
        saved.scope === "full" ||
        saved.scope === "visible"
      )
        prefs.scope = saved.scope;
      if (typeof saved.includeScrollable === "boolean")
        prefs.includeScrollable = saved.includeScrollable;
      if (Number(saved.maxScrollExtent) >= 400)
        prefs.maxScrollExtent = Number(saved.maxScrollExtent);
      if (Number(saved.maxNodes) >= 50) prefs.maxNodes = Number(saved.maxNodes);
      if (typeof saved.allowFrame === "boolean")
        prefs.allowFrame = saved.allowFrame;
      if (typeof saved.mapStates === "boolean")
        prefs.mapStates = saved.mapStates;
      renderViewports();
      syncScope();
    })
    .catch(() => {});
}

const ICONS: Record<ViewportKind, string> = {
  desktop:
    '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="2" y="4" width="20" height="13" rx="2"/><path d="M8 21h8M12 17v4"/></svg>',
  tablet:
    '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="5" y="2" width="14" height="20" rx="2"/><path d="M11 18h2"/></svg>',
  mobile:
    '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 19h2"/></svg>',
};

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

/** The three product breakpoints stay visible; the rest is one click away. */
const PRIMARY_VIEWPORTS = ["desktop", "tablet-portrait", "mobile"];

/** Compact labels for narrow panels, where the full names would ellipsise. */
const SHORT_LABELS: Record<string, string> = {
  "desktop-large": "Wide",
  desktop: "Web",
  laptop: "Laptop",
  "tablet-landscape": "Tablet L",
  "tablet-portrait": "Tablet",
  mobile: "Mobile",
  "mobile-small": "Small",
  current: "Current",
  custom: "Custom",
};

function renderViewports() {
  const shown = prefs.showAllViewports
    ? VIEWPORT_PRESETS
    : VIEWPORT_PRESETS.filter((p) => PRIMARY_VIEWPORTS.includes(p.id));
  get("#vp-more").textContent = prefs.showAllViewports
    ? "Fewer sizes"
    : "More sizes";
  get("#vp-more").setAttribute(
    "aria-expanded",
    String(prefs.showAllViewports),
  );
  get("#vp-custom").classList.toggle("on", prefs.showAllViewports && prefs.custom.on);
  grid.replaceChildren(
    ...shown.map((preset) => {
      const row = document.createElement("div");
      row.className = "vp-row";
      const [w, h] = prefs.sizes[preset.id] ?? [preset.width, preset.height];
      row.innerHTML = `<label><input type="checkbox" data-vp="${preset.id}"${prefs.selected.includes(preset.id) ? " checked" : ""}>${ICONS[viewportKind(preset.id)]}<span class="name" data-short="${SHORT_LABELS[preset.id] ?? preset.label}">${preset.label}</span></label>
<span class="dims" aria-hidden="true">${w}×${h}</span>
<input type="number" data-w="${preset.id}" min="240" max="3840" value="${w}" aria-label="${preset.label} width">
<span class="x" aria-hidden="true">×</span>
<input type="number" data-h="${preset.id}" min="240" max="3840" value="${h}" aria-label="${preset.label} height">`;
      return row;
    }),
    (() => {
      const row = document.createElement("div");
      row.className = "vp-row";
      row.innerHTML = `<label><input type="checkbox" data-vp="current"${prefs.selected.includes("current") ? " checked" : ""}>${ICONS.desktop}<span class="name" data-short="Current">Current viewport</span></label>
<span class="x" id="vp-current-size">${window.innerWidth}×${window.innerHeight}</span>`;
      return row;
    })(),
  );
  for (const input of shadow.querySelectorAll<HTMLInputElement>(
    "#vp-grid input",
  ))
    input.addEventListener("change", () => {
      const id = input.dataset.vp;
      if (id) {
        prefs.selected = input.checked
          ? [...new Set([...prefs.selected, id])]
          : prefs.selected.filter((v) => v !== id);
      }
      const width = input.dataset.w;
      const height = input.dataset.h;
      if (width && height) {
        const row = input.closest(".vp-row") as HTMLElement;
        const w = Number(
          row.querySelector<HTMLInputElement>("[data-w]")!.valueAsNumber,
        );
        const h = Number(
          row.querySelector<HTMLInputElement>("[data-h]")!.valueAsNumber,
        );
        prefs.sizes[width] = [w, h];
        prefs.selected = [...new Set([...prefs.selected, width])];
        row.querySelector<HTMLInputElement>("[data-vp]")!.checked = true;
      }
      savePrefs();
      reflectSelection();
    });
  reflectSelection();
}

function reflectSelection() {
  const count = selectedViewports().length;
  summary.textContent = count === 1 ? "1 selected" : count + " selected";
  document
    .querySelectorAll<HTMLElement>("#vp-grid [data-vp]")
    .forEach((input) => {
      const id = (input as HTMLInputElement).dataset.vp!;
      input
        .closest(".vp-row")
        ?.classList.toggle(
          "off",
          !(input as HTMLInputElement).checked && id !== "current",
        );
    });
  if (!running) updateCopyLabel();
}

/** Live session state, mirrored from the worker. */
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
let sessionPort: chrome.runtime.Port | undefined;
let retryIds: string[] = [];
const makeId = () =>
  typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : Array.from(crypto.getRandomValues(new Uint32Array(4))).join("-");
const ownerId = makeId();

function capturedStates(): SessionViewState[] {
  return (captureState?.viewports ?? []).filter((v) => v.state === "captured");
}
function freshSession(): boolean {
  return !!captureState && captureState.key === configFingerprint();
}

/** Immutable snapshot of everything that changes what a capture contains. */
function configSnapshot(
  sessionId = captureState?.id ?? makeId(),
): CaptureConfig {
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
    viewports: viewports.map((v) => ({
      id: v.id,
      label: v.label,
      width: v.width,
      height: v.height,
    })),
  };
}
function configFingerprint(): string {
  return configKey(configSnapshot());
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
      text.textContent = `${v.label} ${size}${v.method === "live-iframe" ? " · reloaded frame" : ""}${v.reason ? " — " + v.reason : ""}`;
      li.append(badge, text);
      return li;
    }),
  );
  retryFailedButton.classList.toggle("on", retryIds.length > 0);
  recaptureButton.classList.toggle("on", !!captureState && !running);
  discardButton.classList.toggle("on", !!captureState);
  downloadButton.classList.toggle("on", !!payload || !!captureState?.bundle);
}

function setConfigDisabled(disabled: boolean) {
  for (const b of shadow.querySelectorAll<HTMLButtonElement>(
    "#up,#down,#full,#files,#queue-vp,#retry,#discard",
  ))
    b.disabled = disabled;
  for (const input of shadow.querySelectorAll<HTMLInputElement>(
    "#vp-grid input, #vp-custom input, #allow-frame, #scroll-opt, #max-scroll, #max-nodes,#clipboard-budget",
  ))
    input.disabled = disabled;
  for (const button of shadow.querySelectorAll<HTMLButtonElement>(
    "#scope-element, #scope-full, #scope-visible, #vp-all, #vp-none",
  ))
    button.disabled = disabled;
}

function updateCopyLabel() {
  const count = selectedViewports().length;
  const single = count === 1 && selectedViewports()[0].id === "current";
  if (running) {
    copy.textContent = "Capturing…";
    copy.disabled = true;
    setConfigDisabled(true);
    return;
  }
  setConfigDisabled(false);
  if (single && !captureState) {
    const canCapture = !!target || prefs.scope !== "element";
    copy.textContent =
      payload && quickKey === configFingerprint()
        ? "Copy to Figma"
        : canCapture
          ? "Capture current viewport"
          : "Copy to Figma";
    copy.disabled = !canCapture;
    return;
  }
  const captured = capturedStates().length;
  const plural = (n: number) => (n === 1 ? "1 Viewport" : `${n} Viewports`);
  if (!captured) {
    copy.textContent =
      count > 0 ? `Capture ${plural(count)}` : "Select a viewport";
    copy.disabled = count === 0;
    return;
  }
  if (!freshSession()) {
    // The settings changed after that capture, so the old bundle would be stale.
    copy.textContent = `Recapture ${plural(count)}`;
    copy.disabled = count === 0;
    return;
  }
  copy.textContent =
    captured === count
      ? `Copy ${plural(count)} to Figma`
      : `Copy ${captured} of ${plural(count)}`;
  copy.disabled = !captureState?.bundle;
}

function syncScope() {
  for (const mode of ["element", "full", "visible"] as const)
    get("#scope-" + mode).setAttribute(
      "aria-pressed",
      String(prefs.scope === mode),
    );
  scrollOpt.checked = prefs.includeScrollable;
  maxScrollEl.value = String(prefs.maxScrollExtent);
  maxNodesEl.value = String(prefs.maxNodes);
  get("#vp-custom").classList.toggle(
    "on",
    prefs.showAllViewports && prefs.custom.on,
  );
  (get("#vp-custom-on") as HTMLInputElement).checked = prefs.custom.on;
  (get("#vp-custom-w") as HTMLInputElement).value = String(prefs.custom.width);
  (get("#vp-custom-h") as HTMLInputElement).value = String(prefs.custom.height);
  allowFrameInput.checked = prefs.allowFrame;
  mapStatesInput.checked = prefs.mapStates;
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
  notifyWorkerActive(false);
  lifetime.abort();
  job?.abort();
  sessionPort?.disconnect();
  host.remove();
  payload = "";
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
    ) {
      return action;
    }
  }
  return raw;
}

function visibleParent(el: Element | null | undefined): Element | null {
  let cur = el?.parentElement ?? null;
  while (cur && getComputedStyle(cur).display === "contents") {
    cur = cur.parentElement;
  }
  return cur;
}

function quad(top: string, right: string, bottom: string, left: string) {
  const vals = [top, right, bottom, left].map((v) =>
    Math.round(parseFloat(v) || 0),
  );
  if (vals.every((v) => v === vals[0])) return `${vals[0]}px`;
  if (vals[0] === vals[2] && vals[1] === vals[3]) {
    return `${vals[0]} ${vals[1]}px`;
  }
  return `${vals.join(" ")}px`;
}

function describe(el: Element) {
  const s = getComputedStyle(el);
  const role =
    el.getAttribute("role") ||
    el.getAttribute("aria-label") ||
    (el.matches("a,button") ? "action" : el.localName);
  const flow = s.display.includes("flex")
    ? `flex ${s.flexDirection}`
    : s.display.includes("grid")
      ? "grid"
      : s.display;
  const hScroll =
    el.scrollWidth > el.clientWidth + 1 && /auto|scroll/.test(s.overflowX);
  const vScroll =
    el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(s.overflowY);
  const scrollText =
    hScroll || vScroll
      ? `${hScroll && vScroll ? "X+Y" : hScroll ? "X" : "Y"} (${el.scrollWidth}×${el.scrollHeight})`
      : "None";
  return {
    role,
    flow,
    padding: quad(s.paddingTop, s.paddingRight, s.paddingBottom, s.paddingLeft),
    margin: quad(s.marginTop, s.marginRight, s.marginBottom, s.marginLeft),
    gap: s.gap === "normal" ? "0px" : s.gap,
    hScroll,
    vScroll,
    scrollText,
  };
}

function place(el: HTMLElement, rect: DOMRect) {
  Object.assign(el.style, {
    display: "block",
    left: rect.left + "px",
    top: rect.top + "px",
    width: rect.width + "px",
    height: rect.height + "px",
  });
}

function renderCrumbs(el: Element) {
  const chain: Element[] = [];
  let cur: Element | null = el;
  while (cur && chain.length < 7) {
    if (getComputedStyle(cur).display !== "contents") chain.unshift(cur);
    cur = cur.parentElement;
  }
  crumbs.replaceChildren();
  crumbs.style.display = chain.length ? "flex" : "none";
  chain.forEach((node, idx) => {
    if (idx > 0) {
      const sep = document.createElement("span");
      sep.textContent = "›";
      crumbs.append(sep);
    }
    const b = document.createElement("button");
    b.textContent = node.getAttribute("aria-label") || node.localName;
    b.onclick = () => {
      history.length = 0;
      void select(node);
    };
    crumbs.append(b);
  });
}

function draw() {
  const active = target;
  if (active) {
    const r = active.getBoundingClientRect();
    place(box, r);
    const info = describe(active);
    const extraCount = extras.filter(
      (n) => n !== active && n.isConnected,
    ).length;
    get("b").textContent =
      `${active.localName}${extraCount ? ` +${extraCount}` : ""}  ·  ${Math.round(r.width)} × ${Math.round(r.height)}`;
    if (info.hScroll || info.vScroll) {
      scrollTag.style.display = "block";
      scrollTag.textContent = `Scroll ${info.scrollText}`;
    } else {
      scrollTag.style.display = "none";
    }
    const parent = locked ? visibleParent(active) : null;
    if (parent && parent !== document.documentElement) {
      place(parentBox, parent.getBoundingClientRect());
    } else {
      parentBox.style.display = "none";
    }
    metrics.replaceChildren(
      ...[
        ["Role", info.role],
        ["Flow", info.flow],
        ["Size", `${Math.round(r.width)} × ${Math.round(r.height)}`],
        ["Padding", info.padding],
        ["Margin", info.margin],
        ["Gap / Scroll", `${info.gap} · ${info.scrollText}`],
      ].map(([k, v]) => {
        const span = document.createElement("span");
        const strong = document.createElement("strong");
        strong.textContent = k + ": ";
        span.append(strong, v);
        return span;
      }),
    );
  } else {
    box.style.display = "none";
    parentBox.style.display = "none";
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
    const info = describe(inspectEl);
    hud.style.display = "block";
    hud.textContent = `${inspectEl.localName} (${info.role}) · ${Math.round(r.width)}×${Math.round(r.height)} · ${info.flow}${info.hScroll || info.vScroll ? " · scroll" : ""}`;
    hud.style.left =
      Math.max(8, Math.min(window.innerWidth - 260, r.left)) + "px";
    hud.style.top =
      (r.top > 30
        ? r.top - 26
        : Math.min(window.innerHeight - 28, r.bottom + 6)) + "px";
  } else {
    hoverBox.style.display = "none";
    hud.style.display = "none";
  }
}

const suppliedFiles = new Map<string, File>();
if (location.protocol === "file:") {
  const input = get("#file-list") as HTMLInputElement;
  button("files").hidden = false;
  button("files").onclick = (e) => {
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
        status.textContent = "Choose unique image filenames under 25 MB"
        return;
      }
      suppliedFiles.set(file.name, file);
    }
    input.value = "";
    if (target) void runCapture();
  };
}
function scopeOf(): Scope {
  const refs: TargetRef[] = [];
  const all = [target, ...extras].filter(
    (el): el is Element => !!el && el.isConnected,
  );
  // "Visible" is page-level, so it never sends a selection reference.
  if (prefs.scope === "element" || prefs.scope === "visible")
    for (const el of all) refs.push(targetRef(el));
  if (prefs.scope === "visible") refs.length = 0;
  return {
    mode: refs.length > 1 ? "multi" : prefs.scope,
    targets: refs,
  };
}

const jobChannelName = "viewport-job";

function downloadBundle() {
  const text = captureState?.bundle || payload;
  if (!text) return;
  if (captureState?.bundle && !freshSession()) {
    status.textContent = "Settings changed. Capture again before saving"
    return;
  }
  const blob = new Blob([text], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "to-figma-bundle.json";
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  status.textContent = `Saved to-figma-bundle.json (${(payloadBytes(text) / (1024 * 1024)).toFixed(1)} MB). In the Figma plugin, open Clipboard and choose the bundle file.`;
}

function sessionSummary(): string {
  const state = captureState;
  if (!state) return "";
  const captured = state.viewports.filter((v) => v.state === "captured");
  const lines = [
    captured.length === state.viewports.length
      ? `Captured ${captured.length} viewport${captured.length === 1 ? "" : "s"}.`
      : `Captured ${captured.length} of ${state.viewports.length} viewports.`,
    ...state.viewports
      .filter((v) => v.state === "failed" || v.state === "cancelled")
      .map(
        (v) =>
          `${v.state === "cancelled" ? "Cancelled" : "Not captured"}: ${v.label}${v.reason ? " — " + v.reason : ""}`,
      ),
    ...(state.restoration ? [state.restoration] : []),
  ];
  return lines.join("\n");
}

/** Start a capture session, or retry the failed/cancelled viewports of the current one. */
function startSession(mode: "start" | "retry") {
  if (running) return;
  const viewports = selectedViewports();
  if (!viewports.length) {
    status.textContent = "Select at least one viewport"
    return;
  }
  if (mode === "start") {
    // Every fresh capture is its own session: the worker never mixes results
    // from an earlier run into a new bundle.
    const snapshot = configSnapshot(makeId());
    if (captureState && captureState.id !== snapshot.sessionId) {
      try {
        sessionPort?.postMessage({
          type: "discard",
          sessionId: captureState.id,
        });
      } catch {
        /* no port yet */
      }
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
  } else {
    if (!freshSession()) {
      status.textContent =
        "Settings changed. Capture latest state before retrying.";
      return;
    }
    retryIds = (captureState?.viewports ?? [])
      .filter((v) => v.state === "failed" || v.state === "cancelled")
      .map((v) => v.id);
    if (!retryIds.length) return;
  }
  const state = captureState!;
  running = true;
  cancelButton.classList.add("on");
  progress.classList.add("on");
  progress.textContent =
    mode === "retry" ? "Retrying failed viewports…" : "Preparing capture…";
  renderStates();
  updateCopyLabel();
  const channel = chrome.runtime.connect({ name: jobChannelName });
  sessionPort = channel;
  let header: PayloadHeader | undefined;
  const chunks: string[] = [];
  let finished = false;
  let cancellationRequested = false;
  const noteCancel = () => {
    cancellationRequested = true;
  };
  cancelButton.addEventListener("click", noteCancel);
  const finish = (message?: string) => {
    finished = true;
    cancelButton.removeEventListener("click", noteCancel);
    running = false;
    sessionPort = undefined;
    cancelButton.classList.remove("on");
    progress.classList.remove("on");
    if (message) status.textContent = message;
    try {
      channel.disconnect();
    } catch {
      /* already closed */
    }
    renderStates();
    updateCopyLabel();
  };
  channel.onMessage.addListener((msg: any) => {
    if (msg?.type === "progress") {
      progress.textContent = String(msg.text);
      return;
    }
    if (msg?.type === "session" && Array.isArray(msg.viewports)) {
      state.viewports = msg.viewports.map((v: any) => ({ ...v }));
      renderStates();
      return;
    }
    if (msg?.type === "state" && typeof msg.id === "string") {
      const viewport = state.viewports.find((v) => v.id === msg.id);
      if (viewport) {
        viewport.state = msg.state;
        if (msg.measured) viewport.measured = msg.measured;
        if (msg.method) viewport.method = msg.method;
        if (msg.reason) viewport.reason = msg.reason;
      }
      renderStates();
      return;
    }
    if (msg?.type === "busy") {
      status.textContent = String(
        msg.message ||
          "A capture is already running in this browser window. Finish or cancel it first.",
      );
      finish();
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
      progress.textContent = "Preparing bundle…";
      return;
    }
    if (msg?.type === "payload-chunk") {
      if (chunks.length >= (header?.chunks ?? 0) && header) return;
      chunks.push(String(msg.data));
      progress.textContent = `Preparing bundle… ${chunks.length}/${header?.chunks ?? "?"}`;
      return;
    }
    if (msg?.type === "done") {
      if (Array.isArray(msg.viewports)) {
        state.viewports = msg.viewports.map((v: any) => ({ ...v }));
      }
      state.failed = Array.isArray(msg.failed) ? msg.failed : [];
      state.cancelled = Array.isArray(msg.cancelled) ? msg.cancelled : [];
      state.restoration = String(msg.restoration ?? "");
      retryIds = state.viewports
        .filter((v) => v.state === "failed" || v.state === "cancelled")
        .map((v) => v.id);
      if (!header || !chunks.length) {
        state.bundle = "";
        state.bytes = 0;
        state.complete = false;
        finish(sessionSummary() || "Nothing was captured.");
        return;
      }
      const verified = verifyPayload(chunks, header);
      if (!verified.ok) {
        state.bundle = "";
        state.bytes = 0;
        state.complete = false;
        finish(
          "The bundle did not arrive intact (" +
            verified.error +
            "). Nothing was copied; retry the failed viewports.",
        );
        return;
      }
      state.bundle = verified.text;
      state.bytes = header.bytes;
      state.complete =
        retryIds.length === 0 &&
        state.viewports.every((v) => v.state === "captured");
      const route = transferRoute(
        state.bundle,
        prefs.clipboardMB * 1024 * 1024,
      );
      const summary = sessionSummary();
      finish(
        summary +
          (state.complete && route.route === "clipboard"
            ? ""
            : route.route === "file"
              ? `\nUse Save bundle: ${route.reason}`
              : "\nCopy the finished viewports when you are ready."),
      );
      // Only a complete, verified bundle is copied automatically.
      if (
        state.complete &&
        route.route === "clipboard" &&
        !cancellationRequested
      ) {
        void copyCapture(
          state.bundle,
          new AbortController().signal,
          (text) => {
            status.textContent = summary + "\n" + text;
          },
          prefs.clipboardMB * 1024 * 1024,
        );
      }
      return;
    }
    if (msg?.type === "error") {
      finish(String(msg.message || "Capture failed."));
    }
  });
  channel.onDisconnect.addListener(() => {
    if (!finished)
      finish("The extension service worker stopped. Reopen the picker.");
  });
  const scope = scopeOf();
  const options = {
    allowFrame: prefs.allowFrame,
    includeScrollable: prefs.includeScrollable,
    maxScrollExtent: prefs.maxScrollExtent,
    maxNodes: prefs.maxNodes,
    captureMapStates: prefs.mapStates,
  };
  channel.postMessage(
    mode === "retry"
      ? {
          type: "retry",
          sessionId: state.id,
          ownerId,
          ids: retryIds,
          scope,
          options,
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
          scope,
          options,
        },
  );
}

copy.onclick = async (event) => {
  if (!event.isTrusted || running) return;
  const viewports = selectedViewports();
  if (!viewports.length) {
    status.textContent = "Select at least one viewport"
    return;
  }
  const single = viewports.length === 1 && viewports[0].id === "current";
  if (
    single &&
    payload &&
    quickKey === configFingerprint() &&
    payloadBytes(payload) > prefs.clipboardMB * 1024 * 1024
  ) {
    downloadBundle();
    return;
  }
  if (single && payload && !captureState && quickKey === configFingerprint()) {
    await copyCapture(
      payload,
      new AbortController().signal,
      (text) => {
        status.textContent = text;
      },
      prefs.clipboardMB * 1024 * 1024,
    );
    return;
  }
  if (captureState && freshSession() && captureState.bundle) {
    const route = transferRoute(
      captureState.bundle,
      prefs.clipboardMB * 1024 * 1024,
    );
    if (route.route === "file") {
      downloadBundle();
      return;
    }
    await copyCapture(
      captureState.bundle,
      new AbortController().signal,
      (text) => {
        status.textContent = sessionSummary() + "\n" + text;
      },
      prefs.clipboardMB * 1024 * 1024,
    );
    return;
  }
  if (!target && prefs.scope !== "full" && prefs.scope !== "visible") {
    status.textContent =
      "Select an element first, or switch Capture to Full page.";
    return;
  }
  startSession("start");
};
downloadButton.onclick = (e) => {
  if (!e.isTrusted || (!captureState?.bundle && !payload)) return;
  downloadBundle();
};
retryFailedButton.onclick = (e) => {
  if (!e.isTrusted || running || !retryIds.length) return;
  startSession("retry");
};
recaptureButton.onclick = (e) => {
  if (!e.isTrusted || running) return;
  captureState = undefined;
  payload = "";
  startSession("start");
};
discardButton.onclick = (e) => {
  if (!e.isTrusted || running) return;
  if (captureState) {
    try {
      sessionPort?.postMessage({ type: "discard", sessionId: captureState.id });
    } catch {
      /* port closed */
    }
  }
  captureState = undefined;
  retryIds = [];
  payload = "";
  progress.classList.remove("on");
  renderStates();
  updateCopyLabel();
  status.textContent = "Capture session discarded"
};
cancelButton.onclick = (e) => {
  if (!e.isTrusted || !running) return;
  progress.textContent = "Cancelling after the current step…";
  sessionPort?.postMessage({ type: "cancel", sessionId: captureState?.id });
};
get("#clipboard-budget").onchange = () => {
  const el = get("#clipboard-budget") as HTMLInputElement;
  prefs.clipboardMB = Math.min(128, Math.max(1, Number(el.value) || 24));
  el.value = String(prefs.clipboardMB);
  savePrefs();
};
allowFrameInput.onchange = () => {
  prefs.allowFrame = allowFrameInput.checked;
  savePrefs();
  updateCopyLabel();
};

button("exit").onclick = stop;
button("retry").onclick = (e) => {
  if (e.isTrusted && target) void runCapture(true);
};
scrollOpt.onchange = () => {
  prefs.includeScrollable = scrollOpt.checked;
  savePrefs();
  if (target) void runCapture();
};
mapStatesInput.onchange = () => {
  prefs.mapStates = mapStatesInput.checked;
  savePrefs();
  if (target) void runCapture();
};
for (const [element, key, floor] of [
  [maxScrollEl, "maxScrollExtent", 400],
  [maxNodesEl, "maxNodes", 50],
] as const)
  element.addEventListener("change", () => {
    prefs[key] = Math.max(floor, Number(element.value) || floor);
    element.value = String(prefs[key]);
    savePrefs();
    if (target) void runCapture();
  });
renderViewports();
syncScope();
loadPrefs();
updateCopyLabel();
for (const mode of ["element", "full", "visible"] as const)
  get("#scope-" + mode).onclick = () => {
    prefs.scope = mode;
    if (mode === "full") {
      extras.length = 0;
      history.length = 0;
      void select(document.body || document.documentElement);
    } else if (target) void runCapture();
    syncScope();
    updateCopyLabel();
    savePrefs();
  };
button("vp-all").onclick = () => {
  const shown = prefs.showAllViewports
    ? VIEWPORT_PRESETS.map((p) => p.id)
    : PRIMARY_VIEWPORTS;
  prefs.selected = [
    "current",
    ...shown,
    ...(prefs.showAllViewports && prefs.custom.on ? ["custom"] : []),
  ];
  savePrefs();
  for (const input of shadow.querySelectorAll<HTMLInputElement>(
    "#vp-grid [data-vp]",
  ))
    input.checked = true;
  reflectSelection();
};
button("vp-more").onclick = () => {
  prefs.showAllViewports = !prefs.showAllViewports;
  savePrefs();
  renderViewports();
  reflectSelection();
};
button("vp-none").onclick = () => {
  prefs.selected = [];
  prefs.custom.on = false;
  savePrefs();
  for (const input of shadow.querySelectorAll<HTMLInputElement>(
    "#vp-grid [data-vp]",
  ))
    input.checked = false;
  syncScope();
  reflectSelection();
};
for (const [id, key] of [
  ["#vp-custom-on", "on"],
  ["#vp-custom-w", "width"],
  ["#vp-custom-h", "height"],
] as const)
  get(id).addEventListener("change", (event) => {
    const input = event.target as HTMLInputElement;
    if (key === "on") {
      prefs.custom.on = input.checked;
      prefs.selected = input.checked
        ? [...new Set([...prefs.selected, "custom"])]
        : prefs.selected.filter((v) => v !== "custom");
    } else {
      const value = input.valueAsNumber;
      prefs.custom[key] = value;
      if (!prefs.custom.on) {
        prefs.custom.on = true;
        prefs.selected = [...new Set([...prefs.selected, "custom"])];
      }
    }
    if (key === "on") syncScope();
    savePrefs();
    reflectSelection();
  });

async function runCapture(retry = false) {
  if (!target || running) return;
  const fingerprint = configFingerprint();
  button("retry").hidden = true;
  locked = true;
  draw();
  renderCrumbs(target);
  job?.abort();
  const { signal } = (job = new AbortController());
  button("up").disabled = !visibleParent(target);
  button("down").disabled = !(history.length || target.firstElementChild);
  copy.disabled = true;
  payload = "";
  lastData = undefined;
  status.textContent = "Reading layout…";
  const allTargets = [
    target,
    ...extras.filter((n) => n !== target && n.isConnected),
  ];
  let surfaceNeedsCapture = false;
  try {
    const data = await captureSelection(
      prefs.scope === "visible" || prefs.scope === "full"
        ? [document.body]
        : allTargets,
      signal,
      (n) => (status.textContent = `Reading ${n} elements…`),
      retry,
      {
        suppliedFiles,
        includeScrollable: prefs.includeScrollable,
        maxScrollExtent: prefs.maxScrollExtent,
        maxNodes: prefs.maxNodes,
        visible: prefs.scope === "visible",
        captureMapStates: prefs.mapStates,
        surfaceNeedsCapture: () => { surfaceNeedsCapture = true; },
      },
    );
    if (signal.aborted) return;
    lastData = data;
    button("retry").hidden =
      retry ||
      !data.warnings.some((w) => w.includes("Unreadable or unloaded image"));
    payload = surfaceNeedsCapture ? "" : prefix + JSON.stringify(data);
    quickKey = fingerprint;
    renderStates();
    updateCopyLabel();
    status.textContent = [
      allTargets.length > 1
        ? `Captured ${allTargets.length} selected elements (${data.meta?.viewport?.width ?? window.innerWidth}px).`
        : "Copies text and images, including offscreen content.",
      ...(surfaceNeedsCapture
        ? ["Capture the current viewport to include visible map or canvas surfaces."]
        : data.warnings),
      ...(button("retry").hidden
        ? []
        : ["Retry contacts public image hosts without cookies or a referrer."]),
    ].join("\n");
  } catch (e) {
    if (!signal.aborted) status.textContent = String(e);
  }
}

async function select(el: Element, retry = false) {
  target = el;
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

button("up").onclick = parentLayer;
button("down").onclick = childLayer;
button("full").onclick = () => {
  extras.length = 0;
  history.length = 0;
  void select(document.body || document.documentElement);
};
button("inspect").onclick = () => {
  const open = get("#details").classList.toggle("open");
  button("inspect").setAttribute("aria-pressed", String(open));
};
button("bridge-btn").onclick = async (e) => {
  if (!e.isTrusted) return;
  const r = await chrome.runtime.sendMessage({ type: "open-pair" });
  status.textContent = r?.ok
    ? "Pair in the extension window. Keep this tab open."
    : "Unable to open pairing.";
};

if (typeof chrome !== "undefined" && chrome.runtime?.onMessage) {
  let active:
    { id: string; ctrl: AbortController; done: Promise<void> } | undefined;
  let saved: { id: string; offsets: [Element, number, number][] } | undefined;
  function restore(id: string) {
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
    if (ok) saved = undefined;
    return ok;
  }
  const listener = (
    msg: any,
    sender: chrome.runtime.MessageSender,
    reply: (o: any) => void,
  ) => {
    if (sender.id !== chrome.runtime.id) return;
    const id = msg.requestId;
    if (msg.type === "confirm-rendered-surface") {
      reply({ ok: active?.id === id && !active?.ctrl.signal.aborted });
      return;
    }
    if (msg.type === "read-metrics") {
      void routeKey(location.href).then(
        (key) =>
          reply({
            innerWidth,
            innerHeight,
            outerWidth,
            outerHeight,
            availableWidth: screen.availWidth,
            availableHeight: screen.availHeight,
            devicePixelRatio,
            key,
          }),
        () => reply({}),
      );
      return true;
    }
    if (msg.type === "cancel-capture") {
      if (active && active.id === id) {
        active.ctrl.abort();
        void active.done.then(() => reply({ ok: true }));
        return true;
      }
      reply({ ok: true });
      return;
    }
    if (msg.type === "save-scroll") {
      if (saved && saved.id !== id) {
        reply({ ok: false });
        return;
      }
      saved = {
        id,
        offsets: Array.from(document.querySelectorAll("*"))
          .filter(
            (e) =>
              e === document.scrollingElement ||
              e.scrollTop ||
              e.scrollLeft ||
              e.scrollHeight > e.clientHeight ||
              e.scrollWidth > e.clientWidth,
          )
          .map((e) => [e, e.scrollLeft, e.scrollTop]),
      };
      reply({ ok: true });
      return;
    }
    if (msg.type === "restore-scroll") {
      if (active && active.id === id) active.ctrl.abort();
      reply({ ok: restore(id) });
      return;
    }
    if (!["capture-live-tab", "capture-iframe-viewport"].includes(msg.type))
      return;
    if (active || saved?.id !== id) {
      reply({ ok: false, error: "Capture already running or cancelled." });
      return;
    }
    const ctrl = new AbortController();
    let settle!: () => void;
    active = { id, ctrl, done: new Promise<void>((r) => (settle = r)) };
    const url = location.href;
    // The overlay subtree is excluded from every capture walk, so it stays on
    // screen: a multi-viewport job needs its progress and Cancel reachable while
    // each viewport is being rendered and read.
    const outlines = Array.from(
      shadow.querySelectorAll<HTMLElement>(
        "#box,#multi,#hover-box,#parent-box,#hud",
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
      await stable(window, signal);
      signal.throwIfAborted();
      if (location.href !== url) throw Error("Tab navigated");
      // The selected element is re-identified at this width. A missing or hidden
      // match fails the viewport with the reason instead of capturing something else.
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
        const data = await chrome.runtime.sendMessage({ type: "read-rendered-surface", requestId: id, crop });
        return typeof data === "string" ? data : undefined;
      };
      const cap =
        msg.type === "capture-live-tab"
          ? await captureSelection(roots, signal, () => {}, false, {
              ...opts, suppliedFiles,
              readSurface,
              hideSurfaceOverlay: () => {
                host.style.setProperty("visibility", "hidden", "important");
                return () => host.style.removeProperty("visibility");
              },
            })
          : await captureViewportInIframe(
              msg.width,
              msg.height,
              signal,
              () => {},
              false,
              opts,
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
const options = { capture: true, signal: lifetime.signal };
window.addEventListener(
  "pointermove",
  (e) => {
    if (e.target instanceof Element && e.target !== host) {
      hovered = smartTarget(e.target, e.altKey);
      if (!locked) target = hovered;
      draw();
    }
  },
  options,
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
        running ||
        !e.isTrusted ||
        !(e.target instanceof Element) ||
        e.target === host
      ) {
        return;
      }
      e.preventDefault();
      e.stopImmediatePropagation();
      if (type === "click" && e instanceof MouseEvent) {
        const picked = smartTarget(e.target, e.altKey);
        if (e.shiftKey && target) {
          const i = extras.indexOf(picked);
          if (i >= 0) extras.splice(i, 1);
          else if (picked !== target) extras.push(picked);
          void runCapture();
        } else {
          extras.length = 0;
          history.length = 0;
          void select(picked);
        }
      }
    },
    options,
  );
}
let hudInputFocused = false;
shadow.addEventListener("focusin", (e) => {
  hudInputFocused =
    e.target instanceof HTMLInputElement ||
    e.target instanceof HTMLTextAreaElement;
});
shadow.addEventListener("focusout", () => {
  hudInputFocused = false;
});

window.addEventListener(
  "keydown",
  (e) => {
    // Allow typing/pasting inside HUD inputs while still honoring Escape everywhere.
    if (hudInputFocused && e.key !== "Escape") return;
    if (!e.isTrusted || !["Escape", "ArrowUp", "ArrowDown"].includes(e.key)) {
      return;
    }
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.key === "Escape" && running) {
      sessionPort?.postMessage({ type: "cancel", sessionId: captureState?.id });
      return;
    }
    if (e.key === "Escape") stop();
    else if (running) return;
    else if (e.key === "ArrowUp") parentLayer();
    else childLayer();
  },
  options,
);
window.addEventListener("resize", draw, options);
window.addEventListener(
  "resize",
  () => {
    const size = shadow.querySelector("#vp-current-size");
    if (size) size.textContent = window.innerWidth + "×" + window.innerHeight;
  },
  { signal: lifetime.signal, passive: true },
);
window.addEventListener("scroll", draw, options);
window.addEventListener("pagehide", stop, options);
