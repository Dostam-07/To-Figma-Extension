/**
 * Design system tokens, crisp 20px uniform outline icons, and CSS for the
 * single-row To Figma browser design dock and contextual workspace.
 */

export const UI_FONT = 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
export const UI_MONO = '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

export const LOGO_20 =
  `<svg width="20" height="20" viewBox="0 0 512 512" aria-hidden="true">` +
  `<g transform="translate(20 60)">` +
  `<path fill="#FFFFFF" stroke="#FFFFFF" stroke-width="10" d="M76 226C67 283 89 316 126 315C173 313 211 256 216 202C222 156 200 131 165 131C122 131 85 176 76 226Z"/>` +
  `<path fill="#F24E1E" fill-rule="evenodd" d="M4 229C4 133 39 67 112 48C186 28 246 67 256 141C270 226 247 318 187 366C154 393 105 394 66 371C21 344 0 292 4 229ZM76 226C67 283 89 316 126 315C173 313 211 256 216 202C222 156 200 131 165 131C122 131 85 176 76 226Z"/>` +
  `<path fill="#FFFFFF" stroke="#FFFFFF" stroke-width="10" d="M254 177C234 232 244 263 275 270C314 279 363 249 397 198C435 141 424 95 394 79C351 56 285 102 254 177Z"/>` +
  `<path fill="#A259FF" fill-rule="evenodd" d="M212 181C217 90 258 20 328 5C402 -11 459 35 469 112C482 206 452 293 390 329C333 362 274 348 241 304C215 270 205 229 212 181ZM254 177C234 232 244 263 275 270C314 279 363 249 397 198C435 141 424 95 394 79C351 56 285 102 254 177Z"/>` +
  `<circle fill="#202020" cx="166" cy="224" r="34"/>` +
  `<circle fill="#202020" cx="354" cy="168" r="34"/>` +
  `</g></svg>`;

export type IconName =
  | "grip"
  | "cursor"
  | "inspect"
  | "measure"
  | "palette"
  | "responsive"
  | "assets"
  | "copy"
  | "chevronDown"
  | "more"
  | "close"
  | "up"
  | "down"
  | "full"
  | "visible"
  | "desktop"
  | "tablet"
  | "mobile"
  | "custom"
  | "grid"
  | "motion"
  | "code"
  | "history"
  | "settings"
  | "bridge"
  | "download";

export function icon20(name: IconName, size = 20): string {
  const paths: Record<IconName, string> = {
    grip: '<circle cx="9" cy="6" r="1.35" fill="currentColor" stroke="none"/><circle cx="15" cy="6" r="1.35" fill="currentColor" stroke="none"/><circle cx="9" cy="12" r="1.35" fill="currentColor" stroke="none"/><circle cx="15" cy="12" r="1.35" fill="currentColor" stroke="none"/><circle cx="9" cy="18" r="1.35" fill="currentColor" stroke="none"/><circle cx="15" cy="18" r="1.35" fill="currentColor" stroke="none"/>',
    cursor: '<path d="M5 3l13 7.5-5.5 1.8-2.2 5.7L5 3z"/>',
    inspect: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L20 20M8 10.5h5"/>',
    measure: '<path d="M3 8h18v8H3zM7 8v3M11 8v4M15 8v3M19 8v3"/>',
    palette: '<rect x="4" y="4" width="9" height="16" rx="2"/><path d="M13 6.5l5.5 1.8a2 2 0 0 1 1.3 2.5l-2.6 8.2a2 2 0 0 1-2.5 1.3L13 19.7"/><circle cx="8.5" cy="15.5" r="1.1" fill="currentColor" stroke="none"/>',
    responsive: '<rect x="2" y="4" width="14" height="11" rx="2"/><rect x="14" y="9" width="8" height="11" rx="1.5"/><path d="M6 19h5"/>',
    assets: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="M21 16l-5-5-4 4-3-3-6 6"/>',
    copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
    chevronDown: '<path d="M6 9l6 6 6-6"/>',
    more: '<circle cx="5" cy="12" r="1.5" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.5" fill="currentColor" stroke="none"/>',
    close: '<path d="M18 6L6 18M6 6l12 12"/>',
    up: '<path d="M12 19V5M6 11l6-6 6 6"/>',
    down: '<path d="M12 5v14M6 13l6 6 6-6"/>',
    full: '<path d="M4 9V5a1 1 0 0 1 1-1h4M20 9V5a1 1 0 0 0-1-1h-4M4 15v4a1 1 0 0 0 1 1h4M20 15v4a1 1 0 0 1-1 1h-4"/>',
    visible: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="12" cy="12" r="2.5"/>',
    desktop: '<rect x="2" y="4" width="20" height="13" rx="2"/><path d="M8 20h8M12 17v3"/>',
    tablet: '<rect x="5" y="2" width="14" height="20" rx="2"/><circle cx="12" cy="18" r="1" fill="currentColor" stroke="none"/>',
    mobile: '<rect x="7" y="2" width="10" height="20" rx="2"/><circle cx="12" cy="18" r="1" fill="currentColor" stroke="none"/>',
    custom: '<path d="M12 5v14M5 12h14"/>',
    grid: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18M15 3v18M3 9h18M3 15h18"/>',
    motion: '<path d="M3 17l5-10 4 6 3-4 6 8"/>',
    code: '<path d="M8 9l-4 3 4 3M16 9l4 3-4 3M13 7l-2 10"/>',
    history: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.77 1 1.51 1H21a2 2 0 1 1 0 4h-.09c-.74 0-1.25.4-1.51 1z"/>',
    bridge: '<path d="M4 17v-5a8 8 0 0 1 16 0v5M2 17h20M8 12v5M16 12v5"/>',
    download: '<path d="M12 3v12M7 10l5 5 5-5M4 19h16"/>',
  };
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name]}</svg>`;
}

export const DOCK_STYLES = `<style>
:host{
  --ui-bg:#1C1C1C;
  --ui-elevated:#252525;
  --ui-hover:#333333;
  --ui-border:#3A3A3A;
  --ui-ink:#F5F5F5;
  --ui-muted:#A3A3A3;
  --ui-accent:#ED795F;
  --ui-accent-hover:#F18A73;
  --ui-accent-ink:#171717;
  --ui-accent-text:#F08A73;
  --ui-accent-soft:rgba(237,121,95,0.16);
  --ui-mono:${UI_MONO};
  --ui-shadow:0 12px 32px rgba(0,0,0,0.42),0 1px 0 rgba(255,255,255,0.05) inset;
  --ui-pop-shadow:0 18px 44px rgba(0,0,0,0.48);
  --ui-multi:#F59E0B;
  --ui-ok:#4ADE80;
  --ui-warn:#FBBF24;
  --ui-err:#F87171;
  --dur:140ms cubic-bezier(0.2,0.8,0.2,1);
}
:host([data-theme="light"]){
  --ui-bg:#FFFFFF;
  --ui-elevated:#FAFAFA;
  --ui-hover:#F0F0F0;
  --ui-border:#E5E5E5;
  --ui-ink:#171717;
  --ui-muted:#737373;
  --ui-accent-text:#B8442A;
  --ui-accent-soft:rgba(237,121,95,0.13);
  --ui-shadow:0 12px 30px rgba(23,23,23,0.12),0 0 0 1px rgba(23,23,23,0.04);
  --ui-pop-shadow:0 18px 44px rgba(23,23,23,0.16);
}
@media(prefers-color-scheme:light){
  :host([data-theme="system"]){
    --ui-bg:#FFFFFF;
    --ui-elevated:#FAFAFA;
    --ui-hover:#F0F0F0;
    --ui-border:#E5E5E5;
    --ui-ink:#171717;
    --ui-muted:#737373;
    --ui-accent-text:#B8442A;
    --ui-accent-soft:rgba(237,121,95,0.13);
    --ui-shadow:0 12px 30px rgba(23,23,23,0.12);
    --ui-pop-shadow:0 18px 44px rgba(23,23,23,0.16);
  }
}
*{box-sizing:border-box;font-family:${UI_FONT};font-size:13px;line-height:1.4}
[hidden]{display:none!important}
@media(prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important}}

#grid-overlay{position:fixed;inset:0;pointer-events:none;display:none;z-index:0}
#measure-svg{position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;display:none;z-index:1}
#parent-box{position:fixed;outline:1px dashed var(--ui-muted);background:transparent;display:none}
#hover-box{position:fixed;outline:1.5px dashed var(--ui-accent);background:var(--ui-accent-soft);display:none}
#box{position:fixed;outline:2px solid var(--ui-accent);background:var(--ui-accent-soft);display:none}
.multi-box{position:fixed;outline:2px dashed var(--ui-multi);background:rgba(245,158,11,0.08)}
#scroll-tag{position:absolute;top:6px;right:6px;background:var(--ui-bg);color:var(--ui-accent);border:1px solid var(--ui-border);padding:3px 8px;border-radius:6px;font-size:12px;font-weight:600;display:none}

/* Floating hover dimension badge */
#hud{position:fixed;background:var(--ui-bg);color:var(--ui-ink);border:1px solid var(--ui-border);padding:4px 10px;border-radius:8px;font-size:11px;font-weight:500;font-family:var(--ui-mono);font-variant-numeric:tabular-nums;white-space:nowrap;box-shadow:var(--ui-shadow);display:none;pointer-events:none}

/* Contextual selection bar anchored beside selected node */
#sel-bar{position:fixed;display:none;align-items:center;gap:4px;height:40px;padding:4px 6px;background:var(--ui-bg);color:var(--ui-ink);border:1px solid var(--ui-border);border-radius:10px;box-shadow:var(--ui-shadow);pointer-events:auto;z-index:4;max-width:calc(100vw - 24px)}
#sel-bar .sel-label{padding:0 8px 0 6px;font-size:12.5px;font-weight:600;color:var(--ui-ink);white-space:nowrap;max-width:220px;overflow:hidden;text-overflow:ellipsis}
#sel-bar .sel-sep{width:1px;height:18px;background:var(--ui-border);margin:0 2px}
#sel-bar button{height:30px;padding:0 8px;border:0;border-radius:7px;background:transparent;color:var(--ui-muted);cursor:pointer;display:inline-flex;align-items:center;gap:4px;font-size:12.5px;font-weight:500;transition:background var(--dur),color var(--dur)}
#sel-bar button:hover:not(:disabled){background:var(--ui-hover);color:var(--ui-ink)}
#sel-bar button:disabled{opacity:.38;cursor:not-allowed}
#sel-bar button[aria-pressed="true"]{background:var(--ui-accent-soft);color:var(--ui-accent)}

/* Single-row floating dock (Height 52px, outer padding 6px, outer radius 15px) */
#to-figma-dock{position:fixed;bottom:28px;left:50%;transform:translateX(-50%);height:52px;padding:6px 8px;width:max-content;max-width:calc(100vw - 24px);display:flex;align-items:center;gap:4px;background:var(--ui-bg);color:var(--ui-ink);border:1px solid var(--ui-border);border-radius:15px;box-shadow:var(--ui-shadow);pointer-events:auto;z-index:10;transition:box-shadow var(--dur)}
#dock-grip{width:24px;height:38px;display:inline-flex;align-items:center;justify-content:center;border-radius:7px;color:var(--ui-muted);cursor:grab;user-select:none;flex:none}
#dock-grip:hover{background:var(--ui-hover);color:var(--ui-ink)}
#dock-grip:active{cursor:grabbing}
#dock-brand{width:30px;height:38px;padding:0;border:0;border-radius:8px;background:transparent;display:inline-flex;align-items:center;justify-content:center;user-select:none;flex:none;cursor:pointer;transition:background var(--dur)}
#dock-brand:hover,#dock-brand[aria-expanded="true"]{background:var(--ui-hover)}
.dock-sep{width:1px;height:22px;background:var(--ui-border);margin:0 3px;flex:none}
.dock-btn{width:auto;min-width:36px;height:38px;padding:0 9px;border:0;border-radius:8px;background:transparent;color:var(--ui-muted);display:inline-flex;align-items:center;justify-content:center;gap:5px;font-size:12.5px;font-weight:500;white-space:nowrap;cursor:pointer;flex:none;transition:background var(--dur),color var(--dur)}
.dock-btn.icon-only{width:36px;padding:0}
.dock-btn:hover:not(:disabled){background:var(--ui-hover);color:var(--ui-ink)}
.dock-btn[aria-pressed="true"]{background:var(--ui-accent-soft);color:var(--ui-accent)}
.dock-btn:disabled{opacity:.38;cursor:not-allowed}
button:focus-visible,input:focus-visible,[tabindex]:focus-visible{outline:2px solid var(--ui-accent);outline-offset:2px}

/* Always-visible target & next-step status strip */
#dock-status{position:fixed;bottom:4px;left:50%;transform:translateX(-50%);padding:2px 10px;border-radius:999px;background:var(--ui-bg);color:var(--ui-muted);border:1px solid var(--ui-border);font-size:11.5px;line-height:1.35;white-space:nowrap;max-width:calc(100vw - 24px);overflow:hidden;text-overflow:ellipsis;pointer-events:none;z-index:9;box-shadow:0 4px 12px rgba(0,0,0,0.2)}
#dock-status strong{color:var(--ui-ink);font-weight:600;font-size:11.5px}

/* First-run 3-step coach marks outside any popover */
#onboard-bar{position:fixed;bottom:88px;left:50%;transform:translateX(-50%);width:max-content;max-width:min(94vw,660px);padding:10px 14px;border-radius:12px;background:var(--ui-bg);color:var(--ui-ink);border:1px solid var(--ui-border);box-shadow:var(--ui-pop-shadow);display:flex;align-items:center;gap:12px;pointer-events:auto;z-index:10}
.coach-steps{display:flex;align-items:center;gap:10px;flex-wrap:wrap;font-size:12px;color:var(--ui-ink)}
.coach-step{display:inline-flex;align-items:center;gap:6px;white-space:nowrap}
.coach-num{width:18px;height:18px;border-radius:999px;background:var(--ui-accent);color:var(--ui-accent-ink);font-size:11px;font-weight:700;display:inline-flex;align-items:center;justify-content:center;flex:none}

/* Unified Copy Split Button */
.copy-split{display:inline-flex;align-items:center;background:var(--ui-accent);border-radius:8px;height:38px;overflow:hidden;flex:none;margin:0 2px}
.copy-split button{border:0;background:transparent;color:var(--ui-accent-ink);height:38px;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;transition:background var(--dur)}
.copy-split button:hover:not(:disabled){background:var(--ui-accent-hover)}
.copy-split button:disabled{opacity:.48;cursor:not-allowed}
#copy-primary{padding:0 12px;font-size:13px;font-weight:600;gap:6px;white-space:nowrap}
#copy-chevron{width:28px;border-left:1px solid rgba(23,23,23,0.18)}

/* Dock tooltip */
#dock-tooltip{position:fixed;display:none;padding:5px 10px;border-radius:8px;background:var(--ui-elevated);color:var(--ui-ink);border:1px solid var(--ui-border);box-shadow:var(--ui-shadow);font-size:12.5px;font-weight:500;white-space:nowrap;pointer-events:none;z-index:20}

/* Transient Toast / Progress pill */
#toast{position:fixed;top:16px;left:50%;transform:translateX(-50%);display:none;align-items:center;gap:10px;padding:8px 14px;border-radius:10px;background:var(--ui-bg);color:var(--ui-ink);border:1px solid var(--ui-border);box-shadow:var(--ui-pop-shadow);font-size:13px;font-weight:500;pointer-events:none;z-index:15;max-width:min(90vw,480px)}
#toast.open{display:flex}
#toast-msg{min-width:0;line-height:1.35;overflow-wrap:anywhere}
#toast-action{padding:4px 10px;border:0;border-radius:7px;background:var(--ui-accent);color:var(--ui-accent-ink);font-size:12.5px;font-weight:600;cursor:pointer;pointer-events:auto;flex:none}
#toast-action-2{padding:4px 10px;border:1px solid var(--ui-border);border-radius:7px;background:var(--ui-elevated);color:var(--ui-ink);font-size:12.5px;font-weight:500;cursor:pointer;pointer-events:auto;flex:none}
#toast-close{width:26px;height:26px;border:0;border-radius:6px;background:transparent;color:var(--ui-muted);cursor:pointer;display:inline-flex;align-items:center;justify-content:center;pointer-events:auto}
#toast-close:hover{background:var(--ui-hover);color:var(--ui-ink)}

/* Shared Floating Popover System */
.popover{position:fixed;bottom:88px;left:50%;transform:translateX(-50%);width:max-content;min-width:300px;max-width:min(94vw,540px);max-height:calc(100vh - 112px);overflow-y:auto;padding:16px;border-radius:14px;background:var(--ui-bg);color:var(--ui-ink);border:1px solid var(--ui-border);box-shadow:var(--ui-pop-shadow);pointer-events:auto;z-index:12;display:none}
.popover.open{display:block}
.pop-head{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:10px}
.pop-title{font-size:14px;font-weight:600;color:var(--ui-ink);margin:0}
.pop-sub{font-size:12.5px;color:var(--ui-muted)}

/* Capture menu: page/component choice + device selector */
.capture-popover{width:min(94vw,368px);min-width:320px}
.capture-choice-grid{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:12px}
.capture-choice{display:flex;align-items:center;gap:9px;padding:10px 11px;border:1px solid var(--ui-border);border-radius:10px;background:var(--ui-elevated);color:var(--ui-ink);text-align:left;cursor:pointer;transition:background var(--dur),border-color var(--dur)}
.capture-choice:hover{background:var(--ui-hover)}
.capture-choice[aria-pressed="true"]{border-color:var(--ui-accent);background:var(--ui-accent-soft)}
.capture-choice-icon{display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:8px;background:var(--ui-bg);color:var(--ui-accent);flex:none}
.capture-choice-text{display:flex;flex-direction:column;gap:2px;min-width:0}
.capture-choice-text strong{font-size:12.5px;font-weight:600;line-height:1.25}
.capture-choice-text small{font-size:11px;line-height:1.3;color:var(--ui-muted)}
.device-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin-bottom:8px}
.device-choice{display:flex;flex-direction:column;align-items:center;gap:3px;padding:9px 6px;border:1px solid var(--ui-border);border-radius:10px;background:var(--ui-elevated);color:var(--ui-muted);cursor:pointer;transition:background var(--dur),border-color var(--dur),color var(--dur)}
.device-choice:hover{background:var(--ui-hover);color:var(--ui-ink)}
.device-choice[aria-checked="true"]{border-color:var(--ui-accent);background:var(--ui-accent-soft);color:var(--ui-ink)}
.device-choice strong{font-size:12px;font-weight:600}
.device-choice small{font-size:10.5px;color:var(--ui-muted);font-variant-numeric:tabular-nums}
.capture-device-row{justify-content:space-between;gap:8px;margin-bottom:12px}
#device-current[aria-pressed="true"]{border-color:var(--ui-accent);color:var(--ui-accent)}
.capture-menu-foot{display:flex;gap:8px;align-items:center;padding-top:10px;border-top:1px solid var(--ui-border)}

/* Dedicated Inspector Side Panel */
#panel-inspector{position:fixed;top:16px;right:16px;bottom:88px;left:auto;transform:none;width:336px;max-width:calc(100vw - 32px);max-height:none;z-index:11}

/* Clean controls inside popovers */
.seg-tabs{display:inline-flex;padding:3px;border-radius:8px;background:var(--ui-elevated);border:1px solid var(--ui-border);gap:2px}
.seg-tabs button{padding:5px 10px;border:0;border-radius:6px;background:transparent;color:var(--ui-muted);font-size:12.5px;font-weight:500;cursor:pointer;transition:background var(--dur),color var(--dur)}
.seg-tabs button[aria-pressed="true"]{background:var(--ui-hover);color:var(--ui-ink)}
.pop-btn{height:34px;padding:0 12px;border:1px solid var(--ui-border);border-radius:8px;background:var(--ui-elevated);color:var(--ui-ink);font-size:13px;font-weight:500;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:6px;transition:background var(--dur)}
.pop-btn:hover:not(:disabled){background:var(--ui-hover)}
.pop-btn.primary{background:var(--ui-accent);border-color:var(--ui-accent);color:var(--ui-accent-ink);font-weight:600}
.pop-btn.primary:hover:not(:disabled){background:var(--ui-accent-hover)}
.pop-btn:disabled{opacity:.42;cursor:not-allowed}

/* Explicit Copy Panel */
.copy-step-label{font-size:11.5px;font-weight:600;color:var(--ui-muted);text-transform:uppercase;letter-spacing:.04em;margin:10px 0 6px}
.copy-step-label:first-of-type{margin-top:0}
.scope-tabs{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:4px;padding:3px;border-radius:9px;background:var(--ui-elevated);border:1px solid var(--ui-border)}
.scope-tabs button{padding:6px 8px;border:0;border-radius:7px;background:transparent;color:var(--ui-muted);font-size:12.5px;font-weight:500;cursor:pointer;transition:background var(--dur),color var(--dur)}
.scope-tabs button[aria-checked="true"]{background:var(--ui-hover);color:var(--ui-ink);font-weight:600}
.scope-tabs button:disabled{opacity:.42;cursor:not-allowed}
.route-stack{display:flex;flex-direction:column;gap:8px}
.route-card{border:1px solid var(--ui-border);border-radius:10px;background:var(--ui-elevated);padding:10px 12px;display:flex;flex-direction:column;gap:6px;transition:border-color var(--dur),background var(--dur)}
.route-card[data-selected="true"]{border-color:var(--ui-accent);background:var(--ui-accent-soft)}
.route-card[data-disabled="true"]{opacity:.58}
.route-trigger{display:flex;align-items:flex-start;justify-content:space-between;gap:8px;width:100%;padding:0;border:0;background:transparent;color:var(--ui-ink);text-align:left;cursor:pointer}
.route-trigger:disabled{cursor:not-allowed}
.route-head{display:flex;align-items:center;gap:6px;font-size:13px;font-weight:600;color:var(--ui-ink)}
.badge-beta{padding:1px 6px;border-radius:999px;background:var(--ui-accent-soft);color:var(--ui-accent-text);border:1px solid var(--ui-accent);font-size:10.5px;font-weight:600}
.route-desc{font-size:12px;color:var(--ui-muted);display:block;margin-top:2px}
.route-sub{border-top:1px solid var(--ui-border);padding-top:8px;display:flex;flex-direction:column;gap:6px}
.size-chips{display:flex;flex-wrap:wrap;gap:4px}
.size-chip{padding:4px 8px;border:1px solid var(--ui-border);border-radius:7px;background:var(--ui-bg);color:var(--ui-ink);font-size:11.5px;font-weight:500;cursor:pointer}
.size-chip[aria-pressed="true"]{border-color:var(--ui-accent);background:var(--ui-accent-soft);font-weight:600}
.budget-banner{padding:7px 9px;border-radius:8px;background:var(--ui-bg);border:1px solid var(--ui-border);font-size:12px;color:var(--ui-muted);display:flex;flex-direction:column;gap:4px}
.record-list{list-style:none;margin:2px 0 0;padding:0;display:flex;flex-direction:column;gap:4px;max-height:132px;overflow-y:auto}
.record-list li{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:5px 8px;border-radius:7px;background:var(--ui-bg);border:1px solid var(--ui-border);font-size:11.5px;color:var(--ui-ink)}
.record-list li span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.record-list li button{height:22px;padding:0 7px;font-size:11px;flex:none}
#record-bar{position:fixed;bottom:88px;left:50%;transform:translateX(-50%);display:flex;align-items:center;gap:8px;padding:8px 10px;border-radius:12px;background:var(--ui-bg);color:var(--ui-ink);border:1px solid var(--ui-warn);box-shadow:var(--ui-pop-shadow);pointer-events:auto;z-index:14;max-width:calc(100vw - 24px);font-size:12.5px;font-weight:500}
#record-bar[hidden]{display:none}
#record-bar-dot{width:8px;height:8px;border-radius:999px;background:var(--ui-warn);flex:none;animation:recordPulse 1.2s ease-in-out infinite}
@keyframes recordPulse{0%,100%{opacity:1}50%{opacity:.35}}
.budget-banner.warn{border-color:var(--ui-warn);color:var(--ui-ink)}
.copy-panel-foot{position:sticky;bottom:-16px;z-index:2;background:var(--ui-bg);margin-top:10px;padding:10px 0 16px;border-top:1px solid var(--ui-border);display:flex;flex-direction:column;gap:8px}
.warn-group{border:1px solid var(--ui-border);border-radius:9px;background:var(--ui-elevated);padding:8px 10px;margin-bottom:8px}
.warn-group h4{margin:0 0 4px;font-size:12.5px;font-weight:600;color:var(--ui-ink)}
.warn-group ul{margin:0;padding-left:16px;font-size:12px;color:var(--ui-muted)}
.warn-group li{margin:2px 0}
.warn-suggestion{margin-top:4px;font-size:11.5px;color:var(--ui-accent-text);font-weight:500}

/* Copy Menu Items (legacy fallback list) */
.menu-list{display:flex;flex-direction:column;gap:2px}
.menu-item{width:100%;padding:8px 12px;border:0;border-radius:8px;background:transparent;color:var(--ui-ink);display:flex;align-items:center;justify-content:space-between;gap:10px;cursor:pointer;text-align:left;transition:background var(--dur)}
.menu-item:hover{background:var(--ui-hover)}
.menu-item[aria-checked="true"]{background:var(--ui-accent-soft)}
.menu-item .m-title{font-size:13px;font-weight:500;display:block}
.menu-item .m-desc{font-size:12px;color:var(--ui-muted);display:block}
.menu-divider{height:1px;background:var(--ui-border);margin:6px 0}

/* Responsive Device Cards */
.vp-cards{display:grid;grid-template-columns:repeat(2,minmax(216px,1fr));gap:8px;margin-bottom:10px}
#popover-responsive.expanded .vp-cards{grid-template-columns:1fr}
.vp-row{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 12px;border-radius:10px;background:var(--ui-elevated);border:1px solid var(--ui-border);cursor:pointer;transition:background var(--dur),border-color var(--dur)}
.vp-row:hover{background:var(--ui-hover)}
.vp-row.selected{border-color:var(--ui-accent);background:var(--ui-accent-soft)}
.vp-row label{display:flex;align-items:center;gap:8px;min-width:0;flex:1;cursor:pointer}
.vp-row input[type="checkbox"]{accent-color:var(--ui-accent);width:15px;height:15px;margin:0;cursor:pointer;flex:none}
.vp-row .name{font-size:13px;font-weight:500;color:var(--ui-ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.vp-row .dims{font-size:11px;color:var(--ui-muted);font-family:var(--ui-mono);font-variant-numeric:tabular-nums;white-space:nowrap}
.vp-dims-inputs{display:none;align-items:center;gap:4px;flex:none}
#popover-responsive.expanded .vp-dims-inputs{display:inline-flex}
#popover-responsive.expanded .vp-row label{flex:1 1 auto}
#popover-responsive.expanded .vp-row .name{overflow:visible;text-overflow:clip}
#popover-responsive.expanded .vp-row .dims{display:none}
.vp-dims-inputs input{width:68px;padding:3px 6px;border-radius:6px;border:1px solid var(--ui-border);background:var(--ui-bg);color:var(--ui-ink);font-size:11px;text-align:right}
#vp-states{list-style:none;margin:8px 0 0;padding:0;display:flex;flex-direction:column;gap:4px;font-size:12.5px}
#vp-states li{display:flex;align-items:center;gap:8px}
#vp-states b{font-size:12px;text-transform:capitalize}
#vp-states .captured{color:var(--ui-ok)}
#vp-states .failed{color:var(--ui-err)}
#vp-states .cancelled{color:var(--ui-warn)}
#vp-states .capturing{color:var(--ui-accent-text)}
#vp-states .pending{color:var(--ui-muted)}

/* Collapsible Inspector Sections */
details.insp-sec{border-top:1px solid var(--ui-border);padding:8px 0}
details.insp-sec summary{cursor:pointer;font-size:13px;font-weight:600;color:var(--ui-ink);list-style:none;display:flex;align-items:center;justify-content:space-between;padding:2px 0}
.kv-row{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:5px 8px;margin-top:4px;border-radius:7px;background:var(--ui-elevated);font-size:12.5px}
.kv-row span{color:var(--ui-muted);white-space:nowrap}
.kv-row code{font-family:${UI_MONO};font-size:12px;color:var(--ui-ink);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:155px}
.copy-mini{padding:3px 8px;border:0;border-radius:6px;background:var(--ui-hover);color:var(--ui-ink);font-size:12px;cursor:pointer}
.copy-mini:hover{background:var(--ui-accent);color:var(--ui-accent-ink)}
#crumbs{display:flex;align-items:center;gap:4px;flex-wrap:wrap;margin-top:6px}
#crumbs button{padding:3px 7px;border:0;border-radius:6px;background:var(--ui-elevated);color:var(--ui-muted);font-size:12px;cursor:pointer}
#crumbs button:last-child{background:var(--ui-hover);color:var(--ui-ink);font-weight:600}

/* Colors & Assets */
.swatch-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;margin-top:8px}
.swatch{display:flex;align-items:center;gap:8px;padding:6px 8px;border:1px solid var(--ui-border);border-radius:8px;background:var(--ui-elevated);cursor:pointer;text-align:left}
.swatch:hover{background:var(--ui-hover)}
.swatch-chip{width:22px;height:22px;border-radius:5px;border:1px solid var(--ui-border);flex:none}
.asset-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:8px}
.asset-card{display:flex;flex-direction:column;gap:5px;padding:8px;border:1px solid var(--ui-border);border-radius:9px;background:var(--ui-elevated)}
.asset-thumb{height:64px;display:flex;align-items:center;justify-content:center;background:var(--ui-bg);border-radius:6px;overflow:hidden}
.asset-thumb img{max-width:100%;max-height:100%;object-fit:contain}
.code-out{padding:8px;border-radius:8px;background:var(--ui-elevated);border:1px solid var(--ui-border);font:12px/1.45 ${UI_MONO};color:var(--ui-ink);max-height:150px;overflow:auto;white-space:pre-wrap}
.row-wrap{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
input[type="number"],input[type="text"]{padding:4px 8px;border-radius:7px;border:1px solid var(--ui-border);background:var(--ui-elevated);color:var(--ui-ink);font-size:12.5px}
input[type="checkbox"]{accent-color:var(--ui-accent);cursor:pointer}
.more-overflow{display:none;gap:6px;margin-bottom:8px}
@media(max-width:920px){
  .dock-btn{padding:0 6px;gap:4px;font-size:12px}
}
@media(max-width:840px){
  .dock-btn{padding:0 8px;gap:4px}
  .dock-btn span{display:none}
  #to-figma-dock{gap:2px}
}
@media(max-width:580px){
  #tool-measure,#tool-colors,#tool-assets{display:none}
  .dock-btn span{display:none}
  .more-overflow{display:flex;flex-wrap:wrap}
  .vp-cards{grid-template-columns:1fr}
  #panel-inspector{width:calc(100vw - 24px);left:12px;right:12px}
  #to-figma-dock{padding:6px;gap:2px;max-width:calc(100vw - 16px)}
  #dock-grip{width:20px}
  .dock-btn{width:34px;height:36px;padding:0}
  .dock-sep{margin:0 2px}
  #copy-primary{padding:0 9px;font-size:12.5px}
  #copy-chevron{width:24px}
  #sel-bar{max-width:calc(100vw - 16px);overflow-x:auto}
  #sel-bar button span{display:none}
  #onboard-bar{max-width:calc(100vw - 16px);flex-wrap:wrap}
}
</style>`;
