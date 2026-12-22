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

<div id="sel-bar" aria-label="Selected element actions">
  <span class="sel-label" id="sel-name">Selection</span>
  <span class="sel-sep"></span>
  <button id="sel-up" disabled title="Select parent">${icon20("up", 15)}<span>Parent</span></button>
  <button id="sel-down" disabled title="Select child">${icon20("down", 15)}<span>Child</span></button>
  <button id="sel-multi" hidden title="Shift+Click to select multiple elements"><span id="sel-multi-count">+0</span></button>
  <button id="sel-full" title="Capture entire page">${icon20("full", 15)}<span>Full page</span></button>
  <button id="sel-visible" title="Capture visible area">${icon20("visible", 15)}<span>Visible area</span></button>
  <button id="sel-inspect" title="Open Inspector">${icon20("inspect", 15)}</button>
</div>

<div id="toast" role="status" aria-live="polite">
  <span id="toast-msg"></span>
  <button id="toast-action" hidden></button>
  <button id="toast-action-2" hidden></button>
  <button id="toast-close" aria-label="Dismiss notification">${icon20("close", 15)}</button>
</div>

<div id="onboard-bar" role="region" aria-label="How To Figma works" hidden>
  <div class="coach-steps">
    <span class="coach-step"><span class="coach-num">1</span>Pick page or component</span>
    <span class="coach-step"><span class="coach-num">2</span>Choose Quick Copy or Copy to Figma</span>
    <span class="coach-step"><span class="coach-num">3</span>Paste in Figma</span>
  </div>
  <button id="onboard-dismiss" class="pop-btn" style="height:28px;font-size:12px;flex:none">Got it</button>
</div>

<div id="popover-capture" class="popover capture-popover" role="dialog" aria-label="Capture page or component">
  <div class="pop-head">
    <div>
      <h3 class="pop-title">Capture</h3>
      <span id="capture-menu-summary" class="pop-sub">Full page · Desktop</span>
    </div>
    <button id="capture-menu-close" class="dock-btn icon-only" style="width:28px;height:28px" aria-label="Close capture menu">${icon20("close", 16)}</button>
  </div>
  <div class="copy-step-label">1. What to capture</div>
  <div class="capture-choice-grid" role="group" aria-label="What to capture">
    <button id="capture-page" class="capture-choice" aria-pressed="false">
      <span class="capture-choice-icon">${icon20("full", 18)}</span>
      <span class="capture-choice-text"><strong>Capture page</strong><small>Whole page, all sections</small></span>
    </button>
    <button id="capture-component" class="capture-choice" aria-pressed="false">
      <span class="capture-choice-icon">${icon20("cursor", 18)}</span>
      <span class="capture-choice-text"><strong>Capture component</strong><small id="capture-component-sub">Pick an element on the page</small></span>
    </button>
  </div>
  <div class="copy-step-label">2. Device</div>
  <div class="device-grid" role="radiogroup" aria-label="Device">
    <button id="device-desktop" class="device-choice" role="radio" aria-checked="false" data-device="desktop">${icon20("desktop", 17)}<strong>Desktop</strong><small>1920×1080</small></button>
    <button id="device-tablet" class="device-choice" role="radio" aria-checked="false" data-device="tablet">${icon20("tablet", 17)}<strong>Tablet</strong><small>768×1024</small></button>
    <button id="device-mobile" class="device-choice" role="radio" aria-checked="false" data-device="mobile">${icon20("mobile", 17)}<strong>Mobile</strong><small>390×844</small></button>
  </div>
  <div class="row-wrap capture-device-row">
    <button id="device-current" class="pop-btn" style="height:26px;font-size:11.5px" aria-pressed="false">Use current viewport</button>
    <span id="capture-device-summary" class="pop-sub" style="font-size:11.5px">Current window</span>
  </div>
  <div class="capture-menu-foot">
    <button id="capture-menu-more" class="pop-btn" style="height:32px;font-size:12px">More options</button>
    <button id="capture-menu-go" class="pop-btn primary" style="flex:1;height:32px;font-size:12.5px">Quick Copy · Full page</button>
  </div>
</div>

<div id="popover-copy" class="popover" role="dialog" aria-label="Copy to Figma">
  <div class="pop-head">
    <h3 class="pop-title">Copy to Figma</h3>
    <button id="copy-pop-close" class="dock-btn icon-only" style="width:28px;height:28px" aria-label="Close copy panel">${icon20("close", 16)}</button>
  </div>

  <div class="copy-step-label">1. What to copy</div>
  <div class="scope-tabs" role="radiogroup" aria-label="What to copy">
    <button id="scope-element" role="radio" aria-checked="true">Component</button>
    <button id="scope-full" role="radio" aria-checked="false">Full page</button>
    <button id="scope-visible" role="radio" aria-checked="false">Visible area</button>
  </div>
  <div id="copy-scope-hint" class="pop-sub" style="margin-top:4px;font-size:11.5px">Click an element on the page to enable Component copy.</div>

  <div class="copy-step-label">2. How to copy</div>
  <div class="route-stack" role="radiogroup" aria-label="Copy route">
    <div id="route-card-quick" class="route-card" data-selected="true" data-disabled="false">
      <button id="mode-quick" class="route-trigger" role="radio" aria-checked="true">
        <span>
          <span class="route-head">Quick Copy <span class="badge-beta">Beta</span></span>
          <span class="route-desc">Paste straight into Figma with Ctrl/Cmd+V. No plugin needed. One screen size.</span>
        </span>
      </button>
      <div id="quick-disabled-reason" class="pop-sub" hidden style="color:var(--ui-warn);font-size:11.5px"></div>
      <div id="quick-sub" class="route-sub">
        <div class="row-wrap" style="justify-content:space-between">
          <span class="pop-sub" style="font-size:12px">Fonts</span>
          <div class="seg-tabs" role="group" aria-label="Quick Copy font mode">
            <button id="quick-font-arial" aria-pressed="true" style="padding:3px 8px;font-size:11.5px">Use Arial</button>
            <button id="quick-font-orig" aria-pressed="false" style="padding:3px 8px;font-size:11.5px">Keep original</button>
          </div>
        </div>
        <div id="quick-font-note" class="pop-sub" style="font-size:11px">Arial is installed on Windows and macOS, so editable text pastes visibly in Figma.</div>
        <div id="quick-budget-note" class="budget-banner" hidden>
          <span id="quick-budget-text"></span>
          <div><button id="quick-switch-adv" class="pop-btn" style="height:26px;font-size:11.5px" hidden>Switch to Copy to Figma</button></div>
        </div>
      </div>
    </div>

    <div id="route-card-plugin" class="route-card" data-selected="false">
      <button id="mode-plugin" class="route-trigger" role="radio" aria-checked="false">
        <span>
          <span class="route-head">Copy to Figma</span>
          <span class="route-desc">Deep capture: scrollables, lazy content, interaction states, vectors and design tokens. Needs the To Figma plugin.</span>
        </span>
      </button>
      <div id="adv-sub" class="route-sub" hidden>
        <div id="copy-adv-chips" class="size-chips" role="group" aria-label="Screen sizes"></div>
        <div class="row-wrap" style="justify-content:space-between">
          <button id="copy-edit-sizes" class="pop-btn" style="height:28px;font-size:12px">Edit sizes…</button>
          <button id="download" class="pop-btn" style="height:28px;font-size:12px">${icon20("download", 14)} Save as file</button>
        </div>
        <div class="copy-step-label" style="margin-top:4px">3. Deep capture</div>
        <div class="row-wrap" style="gap:6px 12px">
          <label class="pop-sub"><input type="checkbox" id="deep-horizontal" checked> Horizontal scrollables</label>
          <label class="pop-sub"><input type="checkbox" id="deep-vertical" checked> Vertical scrollables</label>
          <label class="pop-sub"><input type="checkbox" id="deep-lazy" checked> Load lazy content</label>
        </div>
        <div class="row-wrap" style="gap:6px 12px">
          <label class="pop-sub"><input type="checkbox" id="deep-prototype" checked> Interactive prototype</label>
          <label class="pop-sub"><input type="checkbox" id="deep-preserve-scroll" checked> Preserve scroll containers</label>
        </div>
        <div class="copy-step-label" style="margin-top:4px">4. Record interactions</div>
        <div class="row-wrap">
          <button id="record-start" class="pop-btn" style="height:28px;font-size:12px">Record interactions</button>
          <button id="record-stop" class="pop-btn primary" style="height:28px;font-size:12px" hidden>Stop &amp; keep</button>
          <button id="record-discard" class="pop-btn" style="height:28px;font-size:12px" hidden>Discard</button>
          <span id="record-status" class="pop-sub" role="status"></span>
        </div>
        <div id="record-note" class="pop-sub" style="font-size:11.5px">Interact with the page to capture menus, tabs, dialogs, expandables and carousel arrows. Sensitive inputs, payments, deletions and form submissions are ignored. Scroll containers play natively in Present mode.</div>
        <ul id="record-list" class="record-list" aria-label="Recorded interaction states"></ul>
      </div>
    </div>
  </div>

  <div class="copy-panel-foot">
    <div id="copy-panel-status" class="pop-sub" aria-live="polite"></div>
    <ul id="vp-states" role="list" aria-label="Screen size capture states"></ul>
    <button id="frame-retry" class="pop-btn" hidden style="width:100%;margin-bottom:6px">Reload page in separate frames &amp; retry</button>
    <div class="row-wrap">
      <button id="copy-panel-go" class="pop-btn primary" style="flex:1">Quick Copy · Component</button>
      <button id="retry-failed" class="pop-btn" hidden>Retry failed</button>
      <button id="recapture" class="pop-btn" hidden>Recapture</button>
      <button id="discard" class="pop-btn" hidden>Discard</button>
    </div>
  </div>
</div>

<div id="record-bar" role="status" aria-live="polite" hidden>
  <span id="record-bar-dot" aria-hidden="true"></span>
  <span id="record-bar-text">Recording interactions…</span>
  <button id="record-bar-stop" class="pop-btn primary" style="height:28px;font-size:12px">Stop &amp; keep</button>
  <button id="record-bar-discard" class="pop-btn" style="height:28px;font-size:12px">Discard</button>
</div>

<div id="popover-responsive" class="popover" role="dialog" aria-label="Screen sizes">
  <div class="pop-head">
    <div>
      <h3 class="pop-title">Screen Sizes</h3>
      <span class="pop-sub" id="vp-summary">1 selected</span>
    </div>
    <div class="row-wrap">
      <button id="vp-more" class="pop-btn" style="height:28px;font-size:12px" aria-expanded="false">All presets</button>
      <button id="vp-pop-close" class="dock-btn icon-only" style="width:28px;height:28px" aria-label="Close screen sizes">${icon20("close", 16)}</button>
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
    <div class="row-wrap">
      <button id="vp-all" class="pop-btn" style="height:28px;font-size:12px">All</button>
      <button id="vp-none" class="pop-btn" style="height:28px;font-size:12px">Clear</button>
      <button id="vp-preview-btn" class="pop-btn" style="height:28px;font-size:12px">Preview</button>
    </div>
    <button id="vp-apply-copy" class="pop-btn primary" style="height:28px;font-size:12px">Open Copy panel</button>
  </div>
  <div id="vp-preview-stage" class="row-wrap" hidden style="overflow-x:auto;padding:8px;background:var(--ui-elevated);border-radius:10px;border:1px solid var(--ui-border);max-height:200px"></div>
</div>

<div id="popover-warnings" class="popover" role="dialog" aria-label="Capture details and warnings">
  <div class="pop-head">
    <div>
      <h3 class="pop-title">Capture Details &amp; Warnings</h3>
      <span id="warn-summary" class="pop-sub">No issues recorded.</span>
    </div>
    <button id="warn-pop-close" class="dock-btn icon-only" style="width:28px;height:28px" aria-label="Close capture details">${icon20("close", 16)}</button>
  </div>
  <div id="warn-groups"></div>
  <div class="row-wrap" style="margin-top:8px">
    <button id="warn-retry-hidden" class="pop-btn" hidden>Wait longer for reveals &amp; copy again</button>
    <button id="warn-switch-adv" class="pop-btn primary" hidden>Use Copy to Figma</button>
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
      <button id="insp-close" class="dock-btn icon-only" style="width:28px;height:28px" aria-label="Close inspector">${icon20("close", 16)}</button>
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
      <button id="color-close" class="dock-btn icon-only" style="width:28px;height:28px" aria-label="Close colors">${icon20("close", 16)}</button>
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
      <button id="asset-close" class="dock-btn icon-only" style="width:28px;height:28px" aria-label="Close assets">${icon20("close", 16)}</button>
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
      <button id="more-close" class="dock-btn icon-only" style="width:28px;height:28px" aria-label="Close more tools">${icon20("close", 16)}</button>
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
      <button id="how-it-works-btn" class="pop-btn">How it works</button>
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
      <button id="copy-diagnostics" class="pop-btn">Copy diagnostics</button>
      <details><summary>Capture diagnostics</summary><pre class="code-out" id="diagnostics-report"></pre></details>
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
      <label title="Reload page in a separate frame when window size cannot fit preset; may reset unsaved page state"><input type="checkbox" id="allow-frame"> Reload page in a separate frame (may reset unsaved state)</label>
      <label><input type="checkbox" id="map-states"> Map hover states</label>
      <label><input type="checkbox" id="opt-hidden-opacity0"> Wait longer for reveals</label>
    </div>
    <div class="row-wrap" style="margin-bottom:8px">
      <label><input type="checkbox" id="priv-emails"> Redact emails</label>
      <label><input type="checkbox" id="priv-tokens"> Redact tokens</label>
      <button id="theme-capture-btn" class="pop-btn" style="height:28px;font-size:12px">Capture Light + Dark</button>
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
  </div>
</div>

<aside id="to-figma-dock" aria-label="To Figma design dock">
  <span id="dock-grip" tabindex="0" role="button" data-tip="Drag toolbar" aria-label="Drag toolbar">${icon20("grip", 16)}</span>
  <button id="dock-brand" type="button" aria-label="Capture page or component" aria-haspopup="dialog" aria-expanded="false" data-tip="Capture page or component">${LOGO_20}</button>
  <button id="tool-select" class="dock-btn" aria-pressed="true" data-tip="Select element (V)" aria-label="Select element">${icon20("cursor", 17)}<span>Select</span></button>
  <button id="inspect" class="dock-btn" aria-pressed="false" data-tip="Inspect styles (I)" aria-label="Inspect styles">${icon20("inspect", 17)}<span>Inspect</span></button>
  <button id="tool-measure" class="dock-btn" aria-pressed="false" data-tip="Measure distances (M)" aria-label="Measure distances">${icon20("measure", 17)}<span>Measure</span></button>
  <button id="tool-colors" class="dock-btn" aria-pressed="false" data-tip="Colors and tokens (C)" aria-label="Colors and tokens">${icon20("palette", 17)}<span>Colors</span></button>
  <button id="tool-responsive" class="dock-btn" aria-pressed="false" data-tip="Screen sizes" aria-label="Screen sizes">${icon20("responsive", 17)}<span>Sizes</span></button>
  <button id="tool-assets" class="dock-btn" aria-pressed="false" data-tip="Browse assets" aria-label="Browse assets">${icon20("assets", 17)}<span>Assets</span></button>
  <span class="dock-sep"></span>
  <div class="copy-split">
    <button id="copy-primary" disabled data-tip="Copy to Figma (Q)">${icon20("copy", 16)}<span>Quick Copy · Component</span></button>
    <button id="copy-chevron" aria-expanded="false" data-tip="Open Copy panel" aria-label="Open Copy panel">${icon20("chevronDown", 16)}</button>
  </div>
  <span class="dock-sep"></span>
  <button id="more-btn" class="dock-btn icon-only" aria-pressed="false" data-tip="More tools and settings" aria-label="More tools">${icon20("more", 17)}</button>
  <button id="exit" class="dock-btn icon-only" data-tip="Close toolbar (Esc)" aria-label="Close toolbar">${icon20("close", 17)}</button>
</aside>
<div id="dock-status" aria-live="polite">Nothing selected: click an element · Quick Copy, then Ctrl/Cmd+V in Figma</div>`;
}

export function attachDockChrome(
  shadow: ShadowRoot,
  onClickOutside: () => void,
  signal: AbortSignal,
  onDockMove?: () => void,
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
        onDockMove?.();
      }
    }).catch(() => {});
  }

  // Smooth dock drag with persistence (only from the dedicated 6-dot grip).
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
    onDockMove?.();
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

  // Accessible hover AND keyboard-focus tooltips above dock controls.
  let pointerActive = false;
  shadow.addEventListener("pointerdown", () => { pointerActive = true; }, { capture: true, signal });
  window.addEventListener("keydown", () => { pointerActive = false; }, { capture: true, signal });

  const showTip = (el: HTMLElement) => {
    const text = el.dataset.tip;
    if (!text) return;
    tip.textContent = text;
    tip.style.display = "block";
    const r = el.getBoundingClientRect();
    const tr = tip.getBoundingClientRect();
    tip.style.left = `${Math.max(8, Math.min(window.innerWidth - tr.width - 8, r.left + r.width / 2 - tr.width / 2))}px`;
    tip.style.top = `${Math.max(8, r.top - tr.height - 8)}px`;
  };
  const hideTip = () => { tip.style.display = "none"; };

  for (const el of shadow.querySelectorAll<HTMLElement>("[data-tip]")) {
    el.addEventListener("pointerenter", () => showTip(el), { signal });
    el.addEventListener("focus", () => {
      if (!pointerActive || el.matches(":focus-visible")) showTip(el);
    }, { signal });
    el.addEventListener("pointerleave", hideTip, { signal });
    el.addEventListener("blur", hideTip, { signal });
    el.addEventListener("click", hideTip, { signal });
  }

  // Click outside shadow dock/popovers closes open popovers cleanly.
  window.addEventListener("pointerdown", (e) => {
    const path = typeof e.composedPath === "function" ? e.composedPath() : [];
    const insideHost = path.includes(shadow.host) || e.target === shadow.host;
    if (!insideHost) onClickOutside();
  }, { signal });
}
