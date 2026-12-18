import { DOCK_STYLES, LOGO_20, icon20 } from "./theme";

export function renderDockTemplate(): string {
  return `${DOCK_STYLES}
<div id="grid-overlay"></div>
<svg id="measure-svg" aria-hidden="true"></svg>
<div id="parent-box"></div>
<div id="multi"></div>
<div id="hover-box"></div>
<div id="box"><span id="scroll-tag"></span></div>
<div id="hud"></div>
<div id="dock-tooltip" role="tooltip"></div>

<!-- Contextual capture bar - appears above main dock when Figma icon is clicked -->
<div id="capture-bar" class="capture-bar" hidden aria-label="Figma capture options">
  <div class="capture-bar-content">
    <span class="capture-bar-title">Capture to Figma</span>
    <div class="capture-bar-groups">
      <div class="capture-group">
        <span class="capture-group-label">Viewport</span>
        <button id="capture-device" class="capture-btn" aria-haspopup="listbox" aria-expanded="false">
          <span id="capture-device-label">Current</span>
          ${icon20("chevronDown", 12)}
        </button>
      </div>
      <div class="capture-group">
        <button id="capture-fullpage" class="capture-btn primary" title="Capture entire page (full scroll)">
          ${icon20("full", 16)}<span>Entire Page</span>
        </button>
      </div>
      <div class="capture-group">
        <button id="capture-select" class="capture-btn primary" title="Select specific element">
          ${icon20("cursor", 16)}<span>Select Element</span>
        </button>
      </div>
      <button id="capture-close" class="capture-btn ghost" aria-label="Close capture options">${icon20("close", 14)}</button>
    </div>
  </div>
  <!-- Device selector dropdown -->
  <div id="capture-device-menu" class="capture-menu" role="listbox" hidden>
    <button role="option" data-device="current">Current viewport</button>
    <button role="option" data-device="desktop">Desktop (1440×900)</button>
    <button role="option" data-device="tablet">Tablet (768×1024)</button>
    <button role="option" data-device="mobile">Mobile (390×844)</button>
    <button role="option" data-device="custom">Custom dimensions…</button>
  </div>
  <!-- Advanced capture settings popover -->
  <div id="capture-settings-popover" class="popover" role="dialog" aria-label="Advanced capture settings" hidden>
    <div class="pop-head">
      <h3 class="pop-title">Capture Settings</h3>
      <button id="capture-settings-close" class="dock-btn" style="width:28px;height:28px" aria-label="Close settings">${icon20("close", 16)}</button>
    </div>
    <div class="menu-list">
      <label class="menu-item chk"><input type="checkbox" id="cap-opt-full" checked /> Full page</label>
      <label class="menu-item chk"><input type="checkbox" id="cap-opt-scroll" checked /> Nested scrollables</label>
      <label class="menu-item chk" title="Reload page in independent frame when window size cannot fit preset"><input type="checkbox" id="cap-opt-frame" /> Allow live frame reloads</label>
      <label class="menu-item chk"><input type="checkbox" id="cap-opt-map" /> Map hover states</label>
    </div>
  </div>
</div>

<div id="sel-bar" aria-label="Selected element actions">
  <span class="sel-label" id="sel-name">Selection</span>
  <span class="sel-sep"></span>
  <button id="sel-up" disabled title="Select parent">${icon20("up", 15)}<span>Parent</span></button>
  <button id="sel-down" disabled title="Select child">${icon20("down", 15)}<span>Child</span></button>
  <button id="sel-multi" hidden title="Shift+Click to select multiple elements"><span id="sel-multi-count">+0</span></button>
  <button id="sel-full" title="Select full page">${icon20("full", 15)}<span>Full</span></button>
  <button id="sel-visible" title="Select visible viewport">${icon20("visible", 15)}<span>Visible</span></button>
  <button id="sel-inspect" title="Open Inspector">${icon20("inspect", 15)}</button>
</div>

<div id="toast" role="status" aria-live="polite">
  <span id="toast-msg"></span>
  <button id="toast-action" hidden></button>
  <button id="toast-action-2" hidden></button>
  <button id="toast-close" aria-label="Dismiss notification">${icon20("close", 15)}</button>
</div>

<div id="popover-copy" class="popover" role="menu" aria-label="Copy options">
  <div class="pop-head">
    <h3 class="pop-title">Copy to Figma</h3>
    <button id="copy-pop-close" class="dock-btn" style="width:28px;height:28px" aria-label="Close copy menu">${icon20("close", 16)}</button>
  </div>
  <div class="menu-list">
    <button id="mode-plugin" class="menu-item" role="menuitemradio" aria-checked="true">
      <span><span class="m-title">Advanced Figma Import</span><span class="m-desc">Structured bundle for To Figma plugin (Verified)</span></span>
    </button>
    <button id="mode-quick" class="menu-item" role="menuitemradio" aria-checked="false">
      <span><span class="m-title">Quick Copy (Beta Canvas Paste)</span><span class="m-desc">Experimental native paste without plugin (Figma Desktop unverified)</span></span>
    </button>
    <div class="menu-divider"></div>
    <button id="copy-opt-element" class="menu-item" role="menuitem"><span><span class="m-title">Copy selected element</span></span></button>
    <button id="copy-opt-full" class="menu-item" role="menuitem"><span><span class="m-title">Copy full page</span></span></button>
    <button id="copy-opt-visible" class="menu-item" role="menuitem"><span><span class="m-title">Copy visible viewport</span></span></button>
    <button id="download" class="menu-item" role="menuitem"><span><span class="m-title">Save capture bundle</span><span class="m-desc">Export JSON file for offline import</span></span></button>
  </div>
</div>

<div id="popover-responsive" class="popover" role="dialog" aria-label="Responsive viewports">
  <div class="pop-head">
    <div>
      <h3 class="pop-title">Responsive Viewports</h3>
      <span class="pop-sub" id="vp-summary">1 selected</span>
    </div>
    <div class="row-wrap">
      <button id="vp-more" class="pop-btn" style="height:28px;font-size:12px" aria-expanded="false">All presets</button>
      <button id="vp-pop-close" class="dock-btn" style="width:28px;height:28px" aria-label="Close responsive popover">${icon20("close", 16)}</button>
    </div>
  </div>
  <div id="vp-grid" class="vp-cards" role="group" aria-label="Viewport presets"></div>
  <div id="vp-custom" class="row-wrap" style="margin-bottom:8px" hidden>
    <label class="row-wrap" style="cursor:pointer"><input type="checkbox" id="vp-custom-on"> Custom</label>
    <input type="number" id="vp-custom-w" min="240" max="3840" value="1024" aria-label="Custom width" style="width:68px">
    <span class="pop-sub">×</span>
    <input type="number" id="vp-custom-h" min="240" max="3840" value="1366" aria-label="Custom height" style="width:68px">
  </div>
  <div class="row-wrap" style="justify-content:space-between;margin-bottom:8px">
    <label class="row-wrap" style="cursor:pointer" title="Reload page in independent frame when window size cannot fit preset"><input type="checkbox" id="allow-frame"> Independent reloads</label>
    <div class="row-wrap">
      <button id="vp-all" class="pop-btn" style="height:28px;font-size:12px">All</button>
      <button id="vp-none" class="pop-btn" style="height:28px;font-size:12px">Clear</button>
      <button id="vp-preview-btn" class="pop-btn" style="height:28px;font-size:12px">Preview</button>
    </div>
  </div>
  <div id="vp-preview-stage" class="row-wrap" hidden style="overflow-x:auto;padding:8px;background:var(--ui-elevated);border-radius:10px;border:1px solid var(--ui-border);margin-bottom:8px;max-height:200px"></div>
  <ul id="vp-states" role="list" aria-label="Viewport capture states"></ul>
  <div class="row-wrap" style="margin-top:10px">
    <button id="vp-capture-go" class="pop-btn primary" style="flex:1">Capture viewports</button>
    <button id="retry-failed" class="pop-btn" hidden>Retry failed</button>
    <button id="recapture" class="pop-btn" hidden>Recapture</button>
    <button id="discard" class="pop-btn" hidden>Discard</button>
  </div>
</div>

<div id="panel-inspector" class="popover" role="region" aria-label="Element inspector">
  <div class="pop-head">
    <div class="seg-tabs" role="tablist">
      <button id="insp-tab-el" aria-pressed="true">Element</button>
      <button id="insp-tab-page" aria-pressed="false">Page</button>
    </div>
    <div class="row-wrap">
      <button id="unit-toggle" class="pop-btn" style="height:28px;font-size:12px">px</button>
      <button id="insp-close" class="dock-btn" style="width:28px;height:28px" aria-label="Close inspector">${icon20("close", 16)}</button>
    </div>
  </div>
  <div id="insp-el-body">
    <details class="insp-sec" open><summary>Element</summary><div id="insp-sec-el"></div><nav id="crumbs" aria-label="Selection path"></nav></details>
    <details class="insp-sec" open><summary>Dimensions &amp; Layout</summary><div id="insp-sec-layout"></div></details>
    <details class="insp-sec" open><summary>Spacing</summary><div id="insp-sec-spacing"></div></details>
    <details class="insp-sec" open><summary>Typography</summary><div id="insp-sec-type"></div></details>
    <details class="insp-sec"><summary>Appearance &amp; Effects</summary><div id="insp-sec-appear"></div></details>
    <details class="insp-sec"><summary>CSS</summary><div id="insp-sec-css"></div></details>
  </div>
  <div id="insp-page-body" hidden></div>
  <div id="bp-info" class="pop-sub" style="margin-top:8px"></div>
</div>

<div id="popover-colors" class="popover" role="dialog" aria-label="Colors and tokens">
  <div class="pop-head">
    <h3 class="pop-title">Colors &amp; Tokens</h3>
    <div class="row-wrap">
      <button id="color-eyedropper" class="pop-btn" style="height:28px;font-size:12px">Eyedropper</button>
      <button id="color-close" class="dock-btn" style="width:28px;height:28px" aria-label="Close colors">${icon20("close", 16)}</button>
    </div>
  </div>
  <div id="color-contrast" class="pop-sub" style="margin-bottom:8px">Select an element to measure WCAG contrast.</div>
  <div class="row-wrap" style="margin-bottom:6px">
    <button id="color-exp-css" class="pop-btn" style="height:28px;font-size:12px">Copy CSS</button>
    <button id="color-exp-json" class="pop-btn" style="height:28px;font-size:12px">Copy JSON</button>
    <button id="color-exp-tw" class="pop-btn" style="height:28px;font-size:12px">Copy Tailwind</button>
  </div>
  <div id="color-list" class="swatch-grid"></div>
  <div id="type-list" style="margin-top:8px"></div>
</div>

<div id="popover-assets" class="popover" role="dialog" aria-label="Page assets">
  <div class="pop-head">
    <div>
      <h3 class="pop-title">Assets</h3>
      <span id="asset-summary" class="pop-sub">Scanning…</span>
    </div>
    <div class="row-wrap">
      <button id="asset-download-all" class="pop-btn" style="height:28px;font-size:12px">Manifest</button>
      <button id="asset-close" class="dock-btn" style="width:28px;height:28px" aria-label="Close assets">${icon20("close", 16)}</button>
    </div>
  </div>
  <div class="seg-tabs" style="margin-bottom:8px">
    <button data-asset-filter="all" aria-pressed="true">All</button>
    <button data-asset-filter="img" aria-pressed="false">IMG</button>
    <button data-asset-filter="svg" aria-pressed="false">SVG</button>
    <button data-asset-filter="background" aria-pressed="false">BG</button>
  </div>
  <div id="asset-grid" class="asset-grid"></div>
</div>

<div id="popover-more" class="popover" role="dialog" aria-label="Tools and settings">
  <div class="pop-head">
    <h3 class="pop-title">Tools &amp; Settings</h3>
    <div class="row-wrap">
      <button id="theme-cycle" class="pop-btn" style="height:28px;font-size:12px">Theme: Dark</button>
      <button id="more-close" class="dock-btn" style="width:28px;height:28px" aria-label="Close more tools">${icon20("close", 16)}</button>
    </div>
  </div>
  <div class="more-overflow">
    <button id="ovf-measure" class="pop-btn">${icon20("measure", 16)} Measure</button>
    <button id="ovf-colors" class="pop-btn">${icon20("palette", 16)} Colors</button>
    <button id="ovf-assets" class="pop-btn">${icon20("assets", 16)} Assets</button>
  </div>
  <div class="seg-tabs" style="width:100%;margin-bottom:10px">
    <button id="more-tab-tools" aria-pressed="true" style="flex:1">Tools</button>
    <button id="more-tab-history" aria-pressed="false" style="flex:1">History</button>
    <button id="more-tab-settings" aria-pressed="false" style="flex:1">Settings</button>
  </div>
  <div id="more-pane-tools">
    <div class="row-wrap" style="margin-bottom:8px">
      <button id="grid-toggle" class="pop-btn" aria-pressed="false">${icon20("grid", 16)} Layout Grid</button>
      <button id="anim-btn" class="pop-btn" aria-pressed="false">${icon20("motion", 16)} Animations</button>
      <button id="code-btn" class="pop-btn" aria-pressed="false">${icon20("code", 16)} Code</button>
      <button id="preview-btn" class="pop-btn" disabled>Preview capture</button>
    </div>
    <div id="grid-controls" class="row-wrap" hidden style="margin-bottom:8px">
      <label>Cols <input type="number" id="grid-cols" min="1" max="24" value="12" style="width:52px"></label>
      <label>Gutter <input type="number" id="grid-gutter" min="0" max="64" value="16" style="width:52px"></label>
      <label>Margin <input type="number" id="grid-margin" min="0" max="200" value="24" style="width:56px"></label>
      <label>Opacity <input type="number" id="grid-opacity" min="5" max="80" value="14" style="width:52px">%</label>
    </div>
    <div id="anim-box" hidden style="margin-bottom:8px"></div>
    <div id="code-box" hidden style="margin-bottom:8px">
      <div class="row-wrap" style="margin-bottom:6px;flex-wrap:wrap;gap:4px">
        <button data-code-fmt="html-css" class="pop-btn" style="height:28px;font-size:12px" aria-pressed="true">HTML</button>
        <button data-code-fmt="tailwind" class="pop-btn" style="height:28px;font-size:12px" aria-pressed="false">Tailwind</button>
        <button data-code-fmt="react-tailwind" class="pop-btn" style="height:28px;font-size:12px" aria-pressed="false">React+Tailwind</button>
        <button data-code-fmt="react" class="pop-btn" style="height:28px;font-size:12px" aria-pressed="false">React</button>
        <button data-code-fmt="vue" class="pop-btn" style="height:28px;font-size:12px" aria-pressed="false">Vue</button>
        <button data-code-fmt="json" class="pop-btn" style="height:28px;font-size:12px" aria-pressed="false">JSON</button>
        <button data-code-fmt="svg" class="pop-btn" style="height:28px;font-size:12px" aria-pressed="false">SVG</button>
        <div style="flex:1"></div>
        <button id="code-copy" class="pop-btn primary" style="height:28px;font-size:12px">Copy</button>
        <button id="code-download" class="pop-btn primary" style="height:28px;font-size:12px">Download</button>
      </div>
      <pre id="code-pre" class="code-out"></pre>
    </div>
    <div id="panel-preview" hidden style="padding:8px;border-radius:9px;background:var(--ui-elevated);border:1px solid var(--ui-border);margin-bottom:8px">
      <div id="preview-stats" class="pop-sub"></div>
      <div id="preview-warnings" class="pop-sub" style="margin-top:4px;white-space:pre-line"></div>
    </div>
    <div class="row-wrap">
      <button id="bridge-btn" class="pop-btn" hidden>${icon20("bridge", 16)} Connect Local Bridge</button>
      <button id="files" class="pop-btn" hidden>Attach local images</button>
      <input type="file" multiple id="file-list" accept="image/*" hidden>
      <button id="retry" class="pop-btn" hidden>Retry public images</button>
    </div>
  </div>
  <div id="more-pane-history" hidden>
    <div class="row-wrap" style="justify-content:space-between;margin-bottom:6px">
      <span class="pop-sub">Recent &amp; pinned local captures</span>
      <button id="history-clear" class="pop-btn" style="height:28px;font-size:12px">Clear unpinned</button>
    </div>
    <div id="history-list"></div>
  </div>
  <div id="more-pane-settings" hidden>
    <div class="row-wrap" style="margin-bottom:8px">
      <label><input type="checkbox" id="scroll-opt" checked> Nested scrollables</label>
      <label><input type="checkbox" id="map-states"> Map hover states</label>
      <button id="theme-capture-btn" class="pop-btn" style="height:28px;font-size:12px">Capture Light + Dark</button>
    </div>
    <div class="row-wrap" style="margin-bottom:8px">
      <label><input type="checkbox" id="priv-emails"> Redact emails</label>
      <label><input type="checkbox" id="priv-tokens"> Redact tokens</label>
    </div>
    <div class="row-wrap" style="margin-bottom:8px">
      <label>Max scroll px <input type="number" id="max-scroll" min="400" max="32768" value="12000" style="width:72px"></label>
      <label>Max nodes <input type="number" id="max-nodes" min="50" max="10000" value="2500" style="width:68px"></label>
      <label>Clipboard MB <input id="clipboard-budget" type="number" min="1" max="128" value="24" style="width:52px"></label>
    </div>
    <div class="row-wrap" style="margin-bottom:6px">
      <span class="pop-sub" style="width:100%">Shortcuts (single key):</span>
      <label>Select <input type="text" id="sc-select" maxlength="1" value="v" style="width:32px;text-align:center"></label>
      <label>Inspect <input type="text" id="sc-inspect" maxlength="1" value="i" style="width:32px;text-align:center"></label>
      <label>Measure <input type="text" id="sc-measure" maxlength="1" value="m" style="width:32px;text-align:center"></label>
      <label>Colors <input type="text" id="sc-colors" maxlength="1" value="c" style="width:32px;text-align:center"></label>
      <label>Copy <input type="text" id="sc-quick" maxlength="1" value="q" style="width:32px;text-align:center"></label>
    </div>
    <div id="onboard-bar" class="row-wrap" style="padding:8px;border-radius:8px;background:var(--ui-accent-soft);margin-top:6px" hidden>
      <span style="flex:1;font-size:12px">Click any element to capture. Open Tools/Responsive popovers cleanly when needed.</span>
      <button id="onboard-dismiss" class="pop-btn" style="height:26px;font-size:12px">Got it</button>
    </div>
  </div>
</div>

<aside id="to-figma-dock" aria-label="To Figma design dock">
  <span id="dock-grip" data-tip="Drag toolbar">${LOGO_20}</span>
  <button id="tool-select" class="dock-btn" aria-pressed="true" data-tip="Select element" aria-label="Select element">${icon20("cursor")}</button>
  <button id="inspect" class="dock-btn" aria-pressed="false" data-tip="Inspect styles" aria-label="Inspect styles">${icon20("inspect")}</button>
  <button id="tool-measure" class="dock-btn" aria-pressed="false" data-tip="Measure distances" aria-label="Measure distances">${icon20("measure")}</button>
  <button id="tool-colors" class="dock-btn" aria-pressed="false" data-tip="Colors and tokens" aria-label="Colors and tokens">${icon20("palette")}</button>
  <button id="tool-responsive" class="dock-btn" aria-pressed="false" data-tip="Responsive viewports" aria-label="Responsive viewports">${icon20("responsive")}</button>
  <button id="tool-assets" class="dock-btn" aria-pressed="false" data-tip="Browse assets" aria-label="Browse assets">${icon20("assets")}</button>
  <span class="dock-sep"></span>
  <div class="copy-split">
    <button id="copy-primary" disabled title="Copy to Figma">${icon20("copy", 17)}<span>Copy to Figma</span></button>
    <button id="copy-chevron" aria-expanded="false" aria-label="Copy options">${icon20("chevronDown", 16)}</button>
  </div>
  <span class="dock-sep"></span>
  <button id="more-btn" class="dock-btn" aria-pressed="false" data-tip="More tools and settings" aria-label="More tools">${icon20("more")}</button>
  <button id="exit" class="dock-btn" data-tip="Close toolbar (Esc)" aria-label="Close toolbar">${icon20("close")}</button>
</aside>`;
}

export function attachDockChrome(
  shadow: ShadowRoot,
  onClickOutside: () => void,
  signal: AbortSignal,
) {
  const get = <T extends HTMLElement = HTMLElement>(s: string) => shadow.querySelector<T>(s)!;
  const dock = get("#to-figma-dock");
  const grip = get("#dock-grip");
  const tip = get("#dock-tooltip");

  // Restore saved dock coordinates cleanly inside current viewport bounds.
  if (typeof chrome !== "undefined" && chrome.storage?.local) {
    void chrome.storage.local.get("toFigmaDockPos").then((res) => {
      const pos = res?.toFigmaDockPos as { left?: number; top?: number } | undefined;
      if (!pos || typeof pos.left !== "number" || typeof pos.top !== "number") return;
      const rect = dock.getBoundingClientRect();
      if (pos.left >= 8 && pos.top >= 8 && pos.left + rect.width <= window.innerWidth - 8 && pos.top + rect.height <= window.innerHeight - 8) {
        dock.style.bottom = "auto";
        dock.style.transform = "none";
        dock.style.left = `${pos.left}px`;
        dock.style.top = `${pos.top}px`;
      }
    }).catch(() => {});
  }

  // Smooth dock drag with persistence.
  let dragging = false;
  let startX = 0;
  let startY = 0;
  let baseLeft = 0;
  let baseTop = 0;
  grip.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    const rect = dock.getBoundingClientRect();
    dock.style.bottom = "auto";
    dock.style.transform = "none";
    dock.style.left = `${rect.left}px`;
    dock.style.top = `${rect.top}px`;
    dragging = true;
    startX = e.clientX;
    startY = e.clientY;
    baseLeft = rect.left;
    baseTop = rect.top;
    grip.setPointerCapture(e.pointerId);
    e.preventDefault();
  }, { signal });
  grip.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    const rect = dock.getBoundingClientRect();
    const nx = Math.max(8, Math.min(window.innerWidth - rect.width - 8, baseLeft + (e.clientX - startX)));
    const ny = Math.max(8, Math.min(window.innerHeight - rect.height - 8, baseTop + (e.clientY - startY)));
    dock.style.left = `${nx}px`;
    dock.style.top = `${ny}px`;
  }, { signal });
  const endDrag = () => {
    if (!dragging) return;
    dragging = false;
    const rect = dock.getBoundingClientRect();
    if (typeof chrome !== "undefined" && chrome.storage?.local) {
      void chrome.storage.local.set({ toFigmaDockPos: { left: Math.round(rect.left), top: Math.round(rect.top) } }).catch(() => {});
    }
  };
  grip.addEventListener("pointerup", endDrag, { signal });
  grip.addEventListener("pointercancel", endDrag, { signal });

  // Accessible hover tooltips above dock controls.
  for (const el of shadow.querySelectorAll<HTMLElement>("[data-tip]")) {
    el.addEventListener("pointerenter", () => {
      const text = el.dataset.tip;
      if (!text) return;
      tip.textContent = text;
      tip.style.display = "block";
      const r = el.getBoundingClientRect();
      const tr = tip.getBoundingClientRect();
      tip.style.left = `${Math.max(8, Math.min(window.innerWidth - tr.width - 8, r.left + r.width / 2 - tr.width / 2))}px`;
      tip.style.top = `${Math.max(8, r.top - tr.height - 8)}px`;
    }, { signal });
    const hideTip = () => { tip.style.display = "none"; };
    el.addEventListener("pointerleave", hideTip, { signal });
    el.addEventListener("click", hideTip, { signal });
  }

  // Click outside shadow dock/popovers closes open popovers cleanly.
  window.addEventListener("pointerdown", (e) => {
    const path = typeof e.composedPath === "function" ? e.composedPath() : [];
    const insideHost = path.includes(shadow.host) || e.target === shadow.host;
    if (!insideHost) onClickOutside();
  }, { signal });
}
