/**
 * Design system tokens, crisp 20px uniform outline icons, and CSS for the
 * single-row To Figma browser design dock and contextual workspace.
 */

export const UI_FONT = 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
export const UI_MONO = '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

export const LOGO_20 =
  `<svg width="20" height="20" viewBox="0 0 1024 1024" aria-hidden="true">` +
  `<rect width="1024" height="1024" rx="220" fill="#1C1C1C"/>` +
  `<g fill="none" stroke-width="64" stroke-linecap="round" stroke-linejoin="round">` +
  `<rect x="174" y="238" width="234" height="176" rx="34" stroke="#F5F5F5"/>` +
  `<rect x="174" y="424" width="234" height="176" rx="34" stroke="#F5F5F5"/>` +
  `<rect x="174" y="610" width="234" height="176" rx="34" stroke="#F5F5F5"/>` +
  `<path d="M510 512H622" stroke="#ED795F"/>` +
  `<path d="M582 470L628 512L582 554" stroke="#ED795F"/>` +
  `<path d="M746 238H684C648 238 620 266 620 302V350C620 386 648 414 684 414H746V238Z" stroke="#ED795F"/>` +
  `<rect x="746" y="238" width="124" height="176" rx="62" stroke="#ED795F"/>` +
  `<path d="M746 424H684C648 424 620 452 620 488V536C620 572 648 600 684 600H746V424Z" stroke="#ED795F"/>` +
  `<circle cx="808" cy="512" r="64" stroke="#ED795F"/>` +
  `<path d="M746 610H684C648 610 620 638 620 674V722C620 758 648 786 684 786C718 786 746 758 746 722V610Z" stroke="#ED795F"/>` +
  `</g></svg>`;

export type IconName =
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
    cursor: '<path d="M5 3l13 7.5-5.5 1.8-2.2 5.7L5 3z"/>',
    inspect: '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M9 3v18M3 9h18"/>',
    measure: '<path d="M3 8h18v8H3zM7 8v3M11 8v4M15 8v3M19 8v3"/>',
    palette: '<circle cx="12" cy="12" r="9"/><circle cx="9" cy="10" r="1.2" fill="currentColor" stroke="none"/><circle cx="14.5" cy="9.5" r="1.2" fill="currentColor" stroke="none"/><circle cx="15" cy="14.5" r="1.2" fill="currentColor" stroke="none"/>',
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
  --ui-accent-text:#B8442A;
  --ui-accent-soft:rgba(237,121,95,0.16);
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

/* Single-row floating dock (Height 52px, outer padding 7px, outer radius 15px) */
#to-figma-dock{position:fixed;bottom:20px;left:50%;transform:translateX(-50%);height:52px;padding:7px 8px;width:max-content;max-width:calc(100vw - 24px);display:flex;align-items:center;gap:4px;background:var(--ui-bg);color:var(--ui-ink);border:1px solid var(--ui-border);border-radius:15px;box-shadow:var(--ui-shadow);pointer-events:auto;z-index:10;transition:box-shadow var(--dur)}
#dock-grip{width:36px;height:38px;display:inline-flex;align-items:center;justify-content:center;border-radius:8px;cursor:grab;user-select:none;flex:none}
#dock-grip:active{cursor:grabbing}
.dock-sep{width:1px;height:22px;background:var(--ui-border);margin:0 4px;flex:none}
.dock-btn{width:38px;height:38px;padding:0;border:0;border-radius:8px;background:transparent;color:var(--ui-muted);display:inline-flex;align-items:center;justify-content:center;cursor:pointer;flex:none;transition:background var(--dur),color var(--dur)}
.dock-btn:hover:not(:disabled){background:var(--ui-hover);color:var(--ui-ink)}
.dock-btn[aria-pressed="true"]{background:var(--ui-accent-soft);color:var(--ui-accent)}
.dock-btn:disabled{opacity:.38;cursor:not-allowed}
button:focus-visible,input:focus-visible{outline:2px solid var(--ui-accent);outline-offset:2px}

/* Unified Copy Split Button */
.copy-split{display:inline-flex;align-items:center;background:var(--ui-accent);border-radius:8px;height:38px;overflow:hidden;flex:none;margin:0 2px}
.copy-split button{border:0;background:transparent;color:var(--ui-accent-ink);height:38px;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;transition:background var(--dur)}
.copy-split button:hover:not(:disabled){background:var(--ui-accent-hover)}
.copy-split button:disabled{opacity:.48;cursor:not-allowed}
#copy-primary{padding:0 13px;font-size:13.5px;font-weight:600;gap:6px;white-space:nowrap}
#copy-chevron{width:28px;border-left:1px solid rgba(23,23,23,0.16)}

/* Dock tooltip */
#dock-tooltip{position:fixed;display:none;padding:5px 10px;border-radius:8px;background:var(--ui-elevated);color:var(--ui-ink);border:1px solid var(--ui-border);box-shadow:var(--ui-shadow);font-size:12.5px;font-weight:500;white-space:nowrap;pointer-events:none;z-index:20}

/* Transient Toast / Progress pill */
#toast{position:fixed;top:16px;left:50%;transform:translateX(-50%);display:none;align-items:center;gap:10px;padding:8px 14px;border-radius:10px;background:var(--ui-bg);color:var(--ui-ink);border:1px solid var(--ui-border);box-shadow:var(--ui-pop-shadow);font-size:13px;font-weight:500;pointer-events:none;z-index:15;max-width:min(90vw,480px)}
#toast.open{display:flex}
#toast-msg{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#toast-action{padding:4px 10px;border:0;border-radius:7px;background:var(--ui-accent);color:var(--ui-accent-ink);font-size:12.5px;font-weight:600;cursor:pointer;pointer-events:auto;flex:none}
#toast-action-2{padding:4px 10px;border:1px solid var(--ui-border);border-radius:7px;background:var(--ui-elevated);color:var(--ui-ink);font-size:12.5px;font-weight:500;cursor:pointer;pointer-events:auto;flex:none}
#toast-close{width:26px;height:26px;border:0;border-radius:6px;background:transparent;color:var(--ui-muted);cursor:pointer;display:inline-flex;align-items:center;justify-content:center;pointer-events:auto}
#toast-close:hover{background:var(--ui-hover);color:var(--ui-ink)}

/* Shared Floating Popover System */
.popover{position:fixed;bottom:84px;left:50%;transform:translateX(-50%);width:max-content;min-width:280px;max-width:min(94vw,520px);max-height:calc(100vh - 108px);overflow-y:auto;padding:16px;border-radius:14px;background:var(--ui-bg);color:var(--ui-ink);border:1px solid var(--ui-border);box-shadow:var(--ui-pop-shadow);pointer-events:auto;z-index:12;display:none}
.popover.open{display:block}
.pop-head{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:10px}
.pop-title{font-size:14px;font-weight:600;color:var(--ui-ink);margin:0}
.pop-sub{font-size:12.5px;color:var(--ui-muted)}

/* Dedicated Inspector Side Panel */
#panel-inspector{position:fixed;top:16px;right:16px;bottom:84px;left:auto;transform:none;width:336px;max-width:calc(100vw - 32px);max-height:none;z-index:11}

/* Clean controls inside popovers */
.seg-tabs{display:inline-flex;padding:3px;border-radius:8px;background:var(--ui-elevated);border:1px solid var(--ui-border);gap:2px}
.seg-tabs button{padding:5px 10px;border:0;border-radius:6px;background:transparent;color:var(--ui-muted);font-size:12.5px;font-weight:500;cursor:pointer;transition:background var(--dur),color var(--dur)}
.seg-tabs button[aria-pressed="true"]{background:var(--ui-hover);color:var(--ui-ink)}
.pop-btn{height:34px;padding:0 12px;border:1px solid var(--ui-border);border-radius:8px;background:var(--ui-elevated);color:var(--ui-ink);font-size:13px;font-weight:500;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:6px;transition:background var(--dur)}
.pop-btn:hover:not(:disabled){background:var(--ui-hover)}
.pop-btn.primary{background:var(--ui-accent);border-color:var(--ui-accent);color:var(--ui-accent-ink);font-weight:600}
.pop-btn.primary:hover:not(:disabled){background:var(--ui-accent-hover)}
.pop-btn:disabled{opacity:.42;cursor:not-allowed}

/* Copy Menu Items */
.menu-list{display:flex;flex-direction:column;gap:2px}
.menu-item{width:100%;padding:8px 12px;border:0;border-radius:8px;background:transparent;color:var(--ui-ink);display:flex;align-items:center;justify-content:space-between;gap:10px;cursor:pointer;text-align:left;transition:background var(--dur)}
.menu-item:hover{background:var(--ui-hover)}
.menu-item[aria-checked="true"]{background:var(--ui-accent-soft)}
.menu-item .m-title{font-size:13px;font-weight:500;display:block}
.menu-item .m-desc{font-size:12px;color:var(--ui-muted);display:block}
.menu-divider{height:1px;background:var(--ui-border);margin:6px 0}

/* Responsive Device Cards */
.vp-cards{display:grid;grid-template-columns:repeat(2,minmax(216px,1fr));gap:8px;margin-bottom:10px}
.vp-row{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 12px;border-radius:10px;background:var(--ui-elevated);border:1px solid var(--ui-border);cursor:pointer;transition:background var(--dur),border-color var(--dur)}
.vp-row:hover{background:var(--ui-hover)}
.vp-row.selected{border-color:var(--ui-accent);background:var(--ui-accent-soft)}
.vp-row label{display:flex;align-items:center;gap:8px;min-width:0;flex:1;cursor:pointer}
.vp-row input[type="checkbox"]{accent-color:var(--ui-accent);width:15px;height:15px;margin:0;cursor:pointer;flex:none}
.vp-row .name{font-size:13px;font-weight:500;color:var(--ui-ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.vp-row .dims{font-size:11px;color:var(--ui-muted);font-family:var(--ui-mono);font-variant-numeric:tabular-nums;white-space:nowrap}
.vp-dims-inputs{display:none;align-items:center;gap:4px}
#popover-responsive.expanded .vp-dims-inputs{display:inline-flex}
#popover-responsive.expanded .vp-row .dims{display:none}
.vp-dims-inputs input{width:54px;padding:3px 5px;border-radius:6px;border:1px solid var(--ui-border);background:var(--ui-bg);color:var(--ui-ink);font-size:11px;text-align:right}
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
@media(max-width:580px){
  #tool-measure,#tool-colors,#tool-assets{display:none}
  .more-overflow{display:flex;flex-wrap:wrap}
  .vp-cards{grid-template-columns:1fr}
  #panel-inspector{width:calc(100vw - 24px);left:12px;right:12px}
  #to-figma-dock{padding:6px;gap:2px;max-width:calc(100vw - 16px)}
  #dock-grip{width:30px}
  .dock-btn{width:34px;height:36px}
  .dock-sep{margin:0 2px}
  #copy-primary{padding:0 9px;font-size:12.5px}
  #copy-chevron{width:24px}
  #sel-bar{max-width:calc(100vw - 16px);overflow-x:auto}
  #sel-bar button span{display:none}
}

/* Capture Bar - contextual bar above dock */
#capture-bar{position:fixed;bottom:78px;left:50%;transform:translateX(-50%);width:max-content;max-width:calc(100vw - 24px);padding:6px 8px;display:flex;align-items:center;gap:8px;background:var(--ui-bg);color:var(--ui-ink);border:1px solid var(--ui-border);border-radius:12px;box-shadow:var(--ui-pop-shadow);pointer-events:auto;z-index:11;transition:opacity var(--dur),transform var(--dur)}
.capture-bar-content{display:flex;align-items:center;gap:8px}
.capture-bar-title{font-size:12.5px;font-weight:600;color:var(--ui-muted);padding:0 8px;border-right:1px solid var(--ui-border)}
.capture-bar-groups{display:flex;align-items:center;gap:4px}
.capture-group{display:flex;align-items:center;gap:4px}
.capture-group-label{font-size:11px;font-weight:500;color:var(--ui-muted);padding:0 6px}
.capture-btn{display:inline-flex;align-items:center;gap:5px;height:34px;padding:0 12px;border:0;border-radius:8px;background:var(--ui-elevated);color:var(--ui-ink);font-size:12.5px;font-weight:500;cursor:pointer;transition:background var(--dur),color var(--dur),border-color var(--dur);border:1px solid transparent}
.capture-btn:hover:not(:disabled){background:var(--ui-hover)}
.capture-btn.primary{background:var(--ui-accent);color:var(--ui-accent-ink);font-weight:600}
.capture-btn.primary:hover:not(:disabled){background:var(--ui-accent-hover)}
.capture-btn.ghost{background:transparent;color:var(--ui-muted);padding:0 8px}
.capture-btn.ghost:hover{background:var(--ui-hover);color:var(--ui-ink)}
.capture-btn[aria-expanded="true"]{border-color:var(--ui-accent);background:var(--ui-accent-soft);color:var(--ui-accent-text)}
.capture-menu{position:absolute;bottom:100%;left:0;margin-bottom:4px;min-width:160px;padding:4px;border-radius:10px;background:var(--ui-bg);border:1px solid var(--ui-border);box-shadow:var(--ui-pop-shadow);display:flex;flex-direction:column;gap:2px;z-index:20}
.capture-menu button{width:100%;padding:8px 12px;border:0;border-radius:7px;background:transparent;color:var(--ui-ink);font-size:12.5px;text-align:left;cursor:pointer;transition:background var(--dur)}
.capture-menu button:hover{background:var(--ui-hover)}
.capture-menu button[aria-selected="true"]{background:var(--ui-accent-soft);color:var(--ui-accent-text);font-weight:500}
</style>`;
