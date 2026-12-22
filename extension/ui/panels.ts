import { icon20, type IconName } from "./theme";
import {
  formatLength,
  inspectElement,
  inspectPageSummary,
  type LengthUnit,
} from "../toolkit/inspector";
import { extractColorTokens, type ColorTokenInventory } from "../toolkit/tokens";
import { discoverPageAssets, triggerAssetDownload, type PageAsset } from "../toolkit/assets";

interface PageAssetWithName extends PageAsset {
  name: string;
  svgMarkup?: string | undefined;
}
import { VIEWPORT_PRESETS, viewportKind, type ViewportKind } from "../../shared/viewports";

export interface ToastController {
  show(
    message: string,
    opts?: {
      durationMs?: number;
      actionLabel?: string;
      onAction?: () => void;
      secondaryLabel?: string;
      onSecondaryAction?: () => void;
    },
  ): void;
  hide(): void;
}

export function createToastController(shadow: ShadowRoot): ToastController {
  const toast = shadow.querySelector<HTMLElement>("#toast")!;
  const msg = shadow.querySelector<HTMLElement>("#toast-msg")!;
  const actionBtn = shadow.querySelector<HTMLButtonElement>("#toast-action")!;
  const actionBtn2 = shadow.querySelector<HTMLButtonElement>("#toast-action-2")!;
  const closeBtn = shadow.querySelector<HTMLButtonElement>("#toast-close")!;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const hide = () => {
    clearTimeout(timer);
    toast.classList.remove("open");
    actionBtn.hidden = true;
    actionBtn.onclick = null;
    actionBtn2.hidden = true;
    actionBtn2.onclick = null;
  };

  closeBtn.onclick = hide;

  return {
    hide,
    show(message, opts) {
      clearTimeout(timer);
      const firstLine = message.split("\n")[0].trim() || message.trim();
      msg.textContent = firstLine;
      msg.title = message;
      if (opts?.actionLabel && opts?.onAction) {
        actionBtn.textContent = opts.actionLabel;
        actionBtn.hidden = false;
        actionBtn.onclick = () => {
          opts.onAction?.();
        };
      } else {
        actionBtn.hidden = true;
        actionBtn.onclick = null;
      }
      if (opts?.secondaryLabel && opts?.onSecondaryAction) {
        actionBtn2.textContent = opts.secondaryLabel;
        actionBtn2.hidden = false;
        actionBtn2.onclick = () => {
          opts.onSecondaryAction?.();
        };
      } else {
        actionBtn2.hidden = true;
        actionBtn2.onclick = null;
      }
      toast.classList.add("open");
      const ttl = opts?.durationMs ?? (opts?.actionLabel || opts?.secondaryLabel ? 0 : 3400);
      if (ttl > 0) {
        timer = setTimeout(hide, ttl);
      }
    },
  };
}

function makeKvRow(label: string, value: string, onCopy: (val: string, label: string) => void): HTMLElement {
  const row = document.createElement("div");
  row.className = "kv-row";
  const k = document.createElement("span");
  k.textContent = label;
  const code = document.createElement("code");
  code.title = value;
  code.textContent = value;
  code.style.cssText = "font-family:var(--ui-mono);font-variant-numeric:tabular-nums";
  const cp = document.createElement("button");
  cp.className = "copy-mini";
  cp.textContent = "Copy";
  cp.onclick = () => onCopy(value, label);
  row.append(k, code, cp);
  return row;
}

export function readableElementLabel(el: Element): string {
  const aria = el.getAttribute("aria-label")?.trim();
  if (aria) return aria;
  const alt = el.getAttribute("alt")?.trim();
  if (alt) return alt;
  const role = el.getAttribute("role");
  if (role) return role[0].toUpperCase() + role.slice(1);
  switch (el.localName) {
    case "nav": return "Navigation";
    case "header": return "Header";
    case "footer": return "Footer";
    case "main": return "Main";
    case "aside": return "Sidebar";
    case "h1":
    case "h2":
    case "h3":
    case "h4": return "Heading";
    case "p": return "Paragraph";
    case "button": return "Button";
    case "a": return "Link";
    case "img": return "Image";
    case "svg": return "Vector Icon";
    case "article": return "Card";
    case "section": return "Section";
    default: return el.id ? `#${el.id}` : "Container";
  }
}

export function renderInspectorContent(
  shadow: ShadowRoot,
  active: Element | undefined,
  tab: "el" | "page",
  unit: LengthUnit,
  onCopy: (value: string, label: string) => void,
  onSelectCrumb: (el: Element) => void,
) {
  const get = <T extends HTMLElement = HTMLElement>(s: string) => shadow.querySelector<T>(s)!;
  get("#insp-el-body").hidden = tab !== "el";
  get("#insp-page-body").hidden = tab !== "page";

  if (tab === "page") {
    const p = inspectPageSummary();
    get("#insp-page-body").replaceChildren(
      ...[
        ["Title", p.title],
        ["Viewport", `${p.viewport.width} × ${p.viewport.height}`],
        ["Doc height", `${p.scrollHeight}px`],
        ["Elements", String(p.elementCount)],
        ["Media", `${p.imageCount} imgs · ${p.svgCount} svgs`],
        ["Fonts", p.fontFamilies.join(", ") || "system-ui"],
      ].map(([k, v]) => makeKvRow(k, v, onCopy)),
    );
    return;
  }

  if (!active) {
    get("#insp-sec-el").textContent = "Click an element on the page to inspect.";
    return;
  }

  const d = inspectElement(active);
  const fmt = (n: number) => formatLength(n, unit, d.rootFontSize, d.fontSize);

  get("#insp-sec-el").replaceChildren(
    makeKvRow("Name", d.name, onCopy),
    makeKvRow("Tag / Role", `${d.tag} (${d.role})`, onCopy),
  );

  // Raw DOM breadcrumbs live strictly inside the Inspector panel.
  const chain: Element[] = [];
  let cur: Element | null = active;
  while (cur && chain.length < 7) {
    if (getComputedStyle(cur).display !== "contents") chain.unshift(cur);
    cur = cur.parentElement;
  }
  const crumbsEl = get("#crumbs");
  crumbsEl.replaceChildren();
  chain.forEach((node, idx) => {
    if (idx > 0) {
      const sep = document.createElement("span");
      sep.textContent = "›";
      crumbsEl.append(sep);
    }
    const b = document.createElement("button");
    b.textContent = node.getAttribute("aria-label") || node.localName;
    b.onclick = () => onSelectCrumb(node);
    crumbsEl.append(b);
  });

  get("#insp-sec-layout").replaceChildren(
    makeKvRow("Dimensions", `${fmt(d.width)} × ${fmt(d.height)}`, onCopy),
    makeKvRow("Position", `${d.position} (${fmt(d.x)}, ${fmt(d.y)})`, onCopy),
    makeKvRow("Display", `${d.display}${d.display === "flex" ? ` ${d.flexDirection}` : ""}`, onCopy),
    makeKvRow("Align / Gap", `${d.alignItems} · ${d.gap}`, onCopy),
  );

  get("#insp-sec-spacing").replaceChildren(
    makeKvRow("Padding", d.padding.map(fmt).join(" "), onCopy),
    makeKvRow("Margin", d.margin.map(fmt).join(" "), onCopy),
    makeKvRow("Overflow", d.overflow, onCopy),
  );

  get("#insp-sec-type").replaceChildren(
    makeKvRow("Font", `${d.fontFamily} ${fmt(d.fontSize)}`, onCopy),
    makeKvRow("Weight", d.fontWeight, onCopy),
    makeKvRow("Line / Track", `${d.lineHeight} · ${d.letterSpacing}`, onCopy),
    makeKvRow("Text Color", d.color, onCopy),
  );

  get("#insp-sec-appear").replaceChildren(
    makeKvRow("Fill", d.background, onCopy),
    makeKvRow("Border", `${d.borderWidth.map(fmt).join(" ")} · ${d.borderColor}`, onCopy),
    makeKvRow("Radius", d.borderRadius, onCopy),
    makeKvRow("Shadow", d.boxShadow, onCopy),
    makeKvRow("Opacity", String(d.opacity), onCopy),
  );

  const cssHost = get("#insp-sec-css");
  if (!d.authoredRules.length) {
    cssHost.textContent = "Computed styles active (no matching same-origin rules).";
  } else {
    cssHost.replaceChildren(
      ...d.authoredRules.slice(0, 4).map((rule) =>
        makeKvRow(
          rule.selector,
          rule.declarations.map((x) => `${x.prop}: ${x.value}`).join("; "),
          onCopy,
        ),
      ),
    );
  }
}

export function renderColorsPanel(
  shadow: ShadowRoot,
  selected: Element | undefined,
  onCopy: (value: string, label: string) => void,
): ColorTokenInventory {
  const inv = extractColorTokens(selected ?? null);
  const contrastEl = shadow.querySelector<HTMLElement>("#color-contrast")!;
  if (inv.contrastSample) {
    const c = inv.contrastSample;
    contrastEl.textContent = `Contrast ${c.fgHex} on ${c.bgHex} · ${c.ratio}:1 (${c.level})`;
  } else {
    contrastEl.textContent = "Select an element to measure WCAG contrast.";
  }

  shadow.querySelector<HTMLElement>("#color-list")!.replaceChildren(
    ...inv.palette.slice(0, 14).map((item) => {
      const btn = document.createElement("button");
      btn.className = "swatch";
      btn.title = `${item.hex} · ${item.rgb} · ${item.hsl}`;
      const chip = document.createElement("span");
      chip.className = "swatch-chip";
      chip.style.background = item.hex;
      const meta = document.createElement("span");
      meta.style.cssText = "display:flex;flex-direction:column;min-width:0";
      const hex = document.createElement("strong");
      hex.style.fontSize = "12px";
      hex.textContent = item.hex;
      const tag = document.createElement("span");
      tag.className = "pop-sub";
      tag.style.cssText = "font-size:11px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap";
      tag.textContent = item.source === "css-var" ? (item.tokenName || "token") : `inferred · ${item.usage}`;
      meta.append(hex, tag);
      btn.append(chip, meta);
      btn.onclick = () => onCopy(item.hex, "color");
      return btn;
    }),
  );

  shadow.querySelector<HTMLElement>("#type-list")!.replaceChildren(
    ...inv.typography.slice(0, 4).map((t) =>
      makeKvRow(t.family, `${t.size}/${t.lineHeight} · ${t.weight}`, onCopy),
    ),
  );
  return inv;
}

export function renderAssetsPanel(
  shadow: ShadowRoot,
  filter: "all" | "img" | "svg" | "background",
  onCopySource?: (markup: string, name: string) => void,
): PageAssetWithName[] {
  const all = discoverPageAssets(80) as PageAssetWithName[];
  const shown =
    filter === "all"
      ? all
      : all.filter((a) => (filter === "img" ? a.kind === "img" || a.kind === "canvas" || a.kind === "poster" : a.kind === filter));
  shadow.querySelector<HTMLElement>("#asset-summary")!.textContent =
    `${shown.length} asset${shown.length === 1 ? "" : "s"}${filter === "all" ? "" : ` (${filter.toUpperCase()})`}`;
  shadow.querySelector<HTMLElement>("#asset-grid")!.replaceChildren(
    ...shown.map((asset) => {
      const card = document.createElement("div");
      card.className = "asset-card";
      const thumb = document.createElement("div");
      thumb.className = "asset-thumb";
      const img = document.createElement("img");
      img.src = asset.previewUrl;
      img.alt = asset.name;
      // Handle SVG preview errors
      if (asset.kind === "svg") {
        img.style.background = "linear-gradient(45deg, var(--ui-elevated) 25%, transparent 25%), linear-gradient(-45deg, var(--ui-elevated) 25%, transparent 25%), linear-gradient(45deg, transparent 75%, var(--ui-elevated) 75%), linear-gradient(-45deg, transparent 75%, var(--ui-elevated) 75%)";
        img.style.backgroundSize = "20px 20px";
        img.onerror = () => {
          img.style.display = "none";
          const err = document.createElement("span");
          err.className = "pop-sub";
          err.style.fontSize = "11px";
          err.style.color = "var(--ui-accent)";
          err.textContent = "Preview failed";
          thumb.append(err);
        };
      }
      thumb.append(img);

      const name = document.createElement("div");
      name.style.cssText = "font-size:12px;font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap";
      name.textContent = asset.name;

      const foot = document.createElement("div");
      foot.className = "row-wrap";
      foot.style.justifyContent = "space-between";
      const dims = document.createElement("span");
      dims.className = "pop-sub";
      dims.style.cssText = "font-size:11px;font-family:var(--ui-mono);font-variant-numeric:tabular-nums";
      dims.textContent = `${asset.format} · ${asset.width}×${asset.height}`;
      const actions = document.createElement("div");
      actions.className = "row-wrap";
      actions.style.gap = "4px";
      const dl = document.createElement("button");
      dl.className = "copy-mini";
      dl.textContent = "Save";
      dl.onclick = () => triggerAssetDownload(asset);
      actions.append(dims, dl);
      if (asset.kind === "svg" && asset.svgMarkup && onCopySource) {
        const viewSrc = document.createElement("button");
        viewSrc.className = "copy-mini";
        viewSrc.textContent = "View Source";
        const svgMarkup: string = asset.svgMarkup;
        viewSrc.onclick = () => onCopySource!(svgMarkup, name.textContent || "svg");
        actions.append(viewSrc);
      }
      foot.append(actions);
      card.append(thumb, name, foot);
      return card;
    }),
  );
  return all;
}

const VP_ICONS: Record<ViewportKind, IconName> = {
  desktop: "desktop",
  tablet: "tablet",
  mobile: "mobile",
};

export function renderResponsiveCards(
  shadow: ShadowRoot,
  showAll: boolean,
  selectedIds: string[],
  sizes: Record<string, [number, number]>,
  onChange: () => void,
) {
  const PRIMARY = ["desktop", "tablet-portrait", "mobile"];
  const shown = showAll
    ? VIEWPORT_PRESETS
    : VIEWPORT_PRESETS.filter((p) => PRIMARY.includes(p.id));
  const pop = shadow.querySelector<HTMLElement>("#popover-responsive")!;
  pop.classList.toggle("expanded", showAll);
  const moreBtn = shadow.querySelector<HTMLButtonElement>("#vp-more")!;
  moreBtn.textContent = showAll ? "Fewer presets" : "All presets";
  moreBtn.setAttribute("aria-expanded", String(showAll));
  shadow.querySelector<HTMLElement>("#vp-custom")!.hidden = false;

  const grid = shadow.querySelector<HTMLElement>("#vp-grid")!;
  grid.replaceChildren(
    ...shown.map((preset) => {
      const [w, h] = sizes[preset.id] ?? [preset.width, preset.height];
      const checked = selectedIds.includes(preset.id);
      const row = document.createElement("div");
      row.className = `vp-row${checked ? " selected" : ""}`;
      row.innerHTML = `<label>${icon20(VP_ICONS[viewportKind(preset.id)], 18)}<input type="checkbox" data-vp="${preset.id}"${checked ? " checked" : ""}><span class="name">${preset.label}</span></label>
<span class="dims">${w}×${h}</span>
<span class="vp-dims-inputs"><input type="number" data-w="${preset.id}" min="240" max="3840" value="${w}" aria-label="${preset.label} width"><span>×</span><input type="number" data-h="${preset.id}" min="240" max="3840" value="${h}" aria-label="${preset.label} height"></span>`;
      return row;
    }),
    (() => {
      const checked = selectedIds.includes("current");
      const row = document.createElement("div");
      row.className = `vp-row${checked ? " selected" : ""}`;
      row.innerHTML = `<label>${icon20("desktop", 18)}<input type="checkbox" data-vp="current"${checked ? " checked" : ""}><span class="name">Current viewport</span></label>
<span class="dims" id="vp-current-size">${window.innerWidth}×${window.innerHeight}</span>`;
      return row;
    })(),
  );

  for (const input of grid.querySelectorAll<HTMLInputElement>("input")) {
    input.addEventListener("change", () => {
      const id = input.dataset.vp;
      if (id) {
        if (input.checked && !selectedIds.includes(id)) selectedIds.push(id);
        else if (!input.checked) {
          const i = selectedIds.indexOf(id);
          if (i >= 0) selectedIds.splice(i, 1);
        }
      }
      const dimId = input.dataset.w || input.dataset.h;
      if (dimId) {
        const row = input.closest(".vp-row")!;
        const wInput = row.querySelector<HTMLInputElement>("[data-w]")!;
        const hInput = row.querySelector<HTMLInputElement>("[data-h]")!;
        const clampDim = (val: number, fallback: number) =>
          Number.isFinite(val) ? Math.max(240, Math.min(3840, Math.round(val))) : fallback;
        const [prevW, prevH] = sizes[dimId] ?? [1920, 1080];
        const nw = clampDim(wInput.valueAsNumber, prevW);
        const nh = clampDim(hInput.valueAsNumber, prevH);
        wInput.value = String(nw);
        hInput.value = String(nh);
        sizes[dimId] = [nw, nh];
        const dimsEl = row.querySelector<HTMLElement>(".dims");
        if (dimsEl) dimsEl.textContent = `${nw}×${nh}`;
        if (!selectedIds.includes(dimId)) selectedIds.push(dimId);
        row.querySelector<HTMLInputElement>("[data-vp]")!.checked = true;
      }
      onChange();
    });
  }
}

export function renderCopySizeChips(
  shadow: ShadowRoot,
  selectedIds: string[],
  sizes: Record<string, [number, number]>,
  custom: { on: boolean; width: number; height: number },
  onToggle: (id: string) => void,
) {
  const host = shadow.querySelector<HTMLElement>("#copy-adv-chips");
  if (!host) return;
  const presets: Array<{ id: string; label: string }> = [
    { id: "current", label: `Current (${window.innerWidth}×${window.innerHeight})` },
    { id: "desktop", label: `Desktop (${(sizes["desktop"] ?? [1920, 1080]).join("×")})` },
    { id: "tablet-portrait", label: `Tablet (${(sizes["tablet-portrait"] ?? [768, 1024]).join("×")})` },
    { id: "mobile", label: `Mobile (${(sizes["mobile"] ?? [390, 844]).join("×")})` },
  ];
  const primaryIds = new Set(presets.map((p) => p.id));
  for (const preset of VIEWPORT_PRESETS) {
    if (!primaryIds.has(preset.id) && selectedIds.includes(preset.id)) {
      const [w, h] = sizes[preset.id] ?? [preset.width, preset.height];
      presets.push({ id: preset.id, label: `${preset.label} (${w}×${h})` });
    }
  }
  if (custom.on || selectedIds.includes("custom")) {
    presets.push({ id: "custom", label: `Custom (${custom.width}×${custom.height})` });
  }
  host.replaceChildren(
    ...presets.map((p) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "size-chip";
      b.dataset.copyVp = p.id;
      b.setAttribute("aria-pressed", String(selectedIds.includes(p.id)));
      b.textContent = p.label;
      b.onclick = () => onToggle(p.id);
      return b;
    }),
  );
}

export interface WarningGroupView {
  title: string;
  items: string[];
  suggestion?: string;
}

export function renderWarningsDetails(
  shadow: ShadowRoot,
  opts: {
    capture?: {
      warnings?: string[];
      meta?: {
        status?: string;
        options?: { maxNodes?: number };
        textIntegrity?: {
          domVisibleTextNodes: number;
          capturedTextLayers: number;
          skipped: Record<string, number>;
          skeletonsDetected?: number;
          settledTimedOut?: boolean;
        };
        truncation?: {
          nodesOmitted?: number;
          scrollClamped?: boolean;
          imagesDownscaled?: number;
          inaccessibleFrames?: number;
          reasons?: string[];
        };
      };
    };
    requestedFonts?: string[];
    extraWarnings?: string[];
  },
) {
  const summaryEl = shadow.querySelector<HTMLElement>("#warn-summary");
  const groupsEl = shadow.querySelector<HTMLElement>("#warn-groups");
  const retryHiddenBtn = shadow.querySelector<HTMLButtonElement>("#warn-retry-hidden");
  const switchAdvBtn = shadow.querySelector<HTMLButtonElement>("#warn-switch-adv");
  if (!summaryEl || !groupsEl) return;

  const ti = opts.capture?.meta?.textIntegrity;
  const trunc = opts.capture?.meta?.truncation;
  const rawWarnings = [...(opts.capture?.warnings ?? []), ...(opts.extraWarnings ?? [])];
  const groups: WarningGroupView[] = [];

  // Text group
  const textItems: string[] = [];
  if (ti) {
    textItems.push(
      `Captured ${ti.capturedTextLayers} text layers out of ${ti.domVisibleTextNodes} DOM text nodes in the captured state.`,
    );
    const skippedReasons = Object.entries(ti.skipped).filter(([, n]) => n > 0);
    for (const [reason, n] of skippedReasons) {
      const label =
        reason === "opacity0"
          ? `${n} hidden by opacity: 0 (animation or reveal state)`
          : reason === "visibilityHidden"
            ? `${n} hidden (visibility: hidden)`
            : reason === "displayNone"
              ? `${n} hidden (display: none)`
              : reason === "contentVisibilityHidden"
                ? `${n} hidden (content-visibility: hidden)`
                : reason === "transparentFill"
                  ? `${n} skipped (transparent text fill)`
                  : reason === "privateField"
                    ? `${n} omitted (private or editable field)`
                    : reason === "textSecurity"
                      ? `${n} omitted (text-security)`
                      : reason === "nodeLimit"
                        ? `${n} omitted at node limit`
                        : reason === "clipped"
                          ? `${n} clipped or off-screen in this state (for example, inactive carousel slides)`
                          : `${n} skipped (${reason})`;
      textItems.push(label);
    }
    if (ti.settledTimedOut) {
      textItems.push("Page animations or loading indicators took longer than the wait cap; some late content may be missing.");
    }
    if ((ti.skeletonsDetected ?? 0) > 0) {
      textItems.push(`${ti.skeletonsDetected} skeleton/loading placeholder(s) were tagged as skeleton layers.`);
    }
  }
  for (const w of rawWarnings) {
    if (/text|inline|opacity|gradient text|skeleton|loading/i.test(w)) textItems.push(w);
  }
  if (textItems.length) {
    groups.push({
      title: "Text & Readiness",
      items: [...new Set(textItems)],
      suggestion: ti?.skipped?.opacity0 ? "Click 'Include hidden text' below if animated copy was still faded out." : undefined,
    });
  }

  // Fonts group
  const fontItems: string[] = [];
  if (opts.requestedFonts?.length) {
    fontItems.push(
      `Figma may ask to replace: ${opts.requestedFonts.join(", ")}. Choose a replacement in Figma and press Replace fonts.`,
    );
  }
  if (fontItems.length) {
    groups.push({
      title: "Fonts",
      items: fontItems,
      suggestion: "Tip: Switch Quick Copy Fonts to 'Use Arial' to paste without replacement prompts.",
    });
  }

  // Vectors & Images group
  const mediaItems = rawWarnings.filter((w) => /svg|vector|image|canvas|background|surface|asset/i.test(w));
  if (mediaItems.length) {
    groups.push({
      title: "Images & Vectors",
      items: [...new Set(mediaItems)],
      suggestion: "Use Copy to Figma for editable vector layers and full plugin asset handling.",
    });
  }

  // Size / Truncation group
  const sizeItems = rawWarnings.filter((w) => /node|truncat|limit|budget|scroll|clip/i.test(w));
  const omitted = trunc?.nodesOmitted ?? 0;
  if (omitted > 0) {
    const maxNodes = opts.capture?.meta?.options?.maxNodes;
    sizeItems.unshift(
      maxNodes ? `Truncated at ${maxNodes} nodes (${omitted} elements omitted).` : `Truncated (${omitted} elements omitted).`,
    );
  }
  if ((trunc?.imagesDownscaled ?? 0) > 0) {
    sizeItems.push(`${trunc?.imagesDownscaled} oversized image(s) downscaled.`);
  }
  if (trunc?.scrollClamped) sizeItems.push("Scroll capture clamped at the configured limit.");
  if ((trunc?.inaccessibleFrames ?? 0) > 0) sizeItems.push(`${trunc?.inaccessibleFrames} inaccessible frame(s) omitted.`);
  for (const reason of trunc?.reasons ?? []) sizeItems.push(reason);
  if (sizeItems.length) {
    groups.push({
      title: "Size & Limits",
      items: [...new Set(sizeItems)],
      suggestion: "Select a smaller component or switch to Copy to Figma for multi-section/full-page imports.",
    });
  }

  // Other warnings
  const covered = new Set([...textItems, ...mediaItems, ...sizeItems]);
  const otherItems = rawWarnings.filter((w) => !covered.has(w));
  if (otherItems.length) {
    groups.push({
      title: "Layout & Styles",
      items: [...new Set(otherItems)],
    });
  }

  if (retryHiddenBtn) retryHiddenBtn.hidden = !(ti && (ti.skipped.opacity0 ?? 0) > 0);
  if (switchAdvBtn) switchAdvBtn.hidden = !(omitted > 0 || mediaItems.length > 0);

  if (!groups.length) {
    summaryEl.textContent = "All visible content captured with no warnings.";
    groupsEl.innerHTML = "";
    return;
  }

  summaryEl.textContent = `${groups.length} notice group${groups.length === 1 ? "" : "s"}`;
  groupsEl.replaceChildren(
    ...groups.map((g) => {
      const box = document.createElement("div");
      box.className = "warn-group";
      const h = document.createElement("h4");
      h.textContent = g.title;
      const ul = document.createElement("ul");
      for (const item of g.items) {
        const li = document.createElement("li");
        li.textContent = item;
        ul.append(li);
      }
      box.append(h, ul);
      if (g.suggestion) {
        const s = document.createElement("div");
        s.className = "warn-suggestion";
        s.textContent = g.suggestion;
        box.append(s);
      }
      return box;
    }),
  );
}
