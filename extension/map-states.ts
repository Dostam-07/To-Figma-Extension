import { mapContainerOf } from "./map-model";

export type HoverState = {
  label: string;
  trigger: "ON_HOVER";
  svg: Element;
  svgPath?: number[];
  apply: () => Promise<void>;
  release: () => Promise<void>;
};

const stateSurfaces =
  '[role="tooltip"],[id*="tooltip" i],[class*="tooltip" i],[id*="popup" i],[class*="popup" i],[role="dialog"],.leaflet-popup,.maplibregl-popup,.mapboxgl-popup,.gm-style-iw';

function pathInside(el: Element, svg: Element): number[] | undefined {
  const path: number[] = [];
  let node: Element | null = el;
  while (node && node !== svg) {
    const parent: Element | null = node.parentElement;
    if (!parent) return;
    path.unshift(Array.from(parent.children).indexOf(node));
    node = parent;
  }
  return node === svg ? path : undefined;
}

function visible(el: Element) {
  const rect = el.getBoundingClientRect();
  if (rect.width < 1 || rect.height < 1) return false;
  const style = getComputedStyle(el);
  return (
    style.display !== "none" &&
    style.visibility !== "hidden" &&
    Number(style.opacity) > 0.05 &&
    style.contentVisibility !== "hidden"
  );
}

function signature(doc: Document) {
  const parts: string[] = [];
  for (const el of Array.from(doc.querySelectorAll(stateSurfaces))) {
    const rect = el.getBoundingClientRect();
    if (!visible(el)) continue;
    parts.push(
      [el.localName, el.id, (el.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 80), Math.round(rect.width), Math.round(rect.height)].join("|"),
    );
  }
  return parts.join("\n");
}

function stateLabel(doc: Document, base: string, target: Element) {
  let label = "";
  for (const el of Array.from(doc.querySelectorAll(stateSurfaces))) {
    if (!visible(el)) continue;
    const text = (el.textContent ?? "").replace(/\s+/g, " ").trim();
    if (!text || !text.slice(0, 80)) continue;
    if (!base.includes(text.slice(0, 80))) {
      // Prefer the tooltip's first visible line so variant names stay short.
      const inner = (el as HTMLElement).innerText ?? text;
      label =
        inner
          .split(/\r?\n/)
          .map((line) => line.replace(/\s+/g, " ").trim())
          .find(Boolean) ?? text;
      break;
    }
  }
  if (!label)
    label =
      target.getAttribute("aria-label") ??
      target.getAttribute("title") ??
      target.getAttribute("data-name") ??
      "";
  return label.trim().slice(0, 60);
}

function dispatch(el: Element, type: string, x: number, y: number) {
  const bubbles = !["pointerenter", "pointerleave", "mouseenter", "mouseleave"].includes(type);
  const init = {
    bubbles,
    cancelable: true,
    composed: true,
    clientX: x,
    clientY: y,
    view: el.ownerDocument.defaultView,
    pointerId: 1,
    pointerType: "mouse",
    isPrimary: true,
  } as PointerEventInit;
  const event =
    type.startsWith("pointer") && typeof PointerEvent !== "undefined"
      ? new PointerEvent(type, init)
      : new MouseEvent(type, init);
  el.dispatchEvent(event);
}

async function settle(ms = 80) {
  await new Promise<void>((done) =>
    requestAnimationFrame(() =>
      requestAnimationFrame(() => setTimeout(done, ms)),
    ),
  );
}

function hover(el: Element, on: boolean) {
  const rect = el.getBoundingClientRect();
  const x = rect.left + rect.width / 2;
  const y = rect.top + rect.height / 2;
  const types = on
    ? ["pointerover", "pointerenter", "mouseover", "mouseenter", "pointermove", "mousemove"]
    : ["pointerout", "pointerleave", "mouseout", "mouseleave"];
  for (const type of types) dispatch(el, type, x, y);
}

export async function discoverHoverStates(
  doc: Document,
  root: Element,
  maxStates: number,
  signal: AbortSignal,
): Promise<HoverState[]> {
  if (maxStates < 1) return [];
  const containers = new Set<Element>();
  for (const el of [root, ...Array.from(root.querySelectorAll("*"))]) {
    if (el.localName === "path" || el.localName === "svg") {
      const container = mapContainerOf(el, el.ownerDocument.defaultView!);
      if (container) containers.add(container);
    }
  }
  const candidates: Element[] = [];
  for (const container of containers) {
    for (const el of Array.from(container.querySelectorAll("path, circle, rect, polygon, [role='button']"))) {
      if (candidates.includes(el)) continue;
      if (el.closest("a[href]") || el.closest("input,textarea,select,form")) continue;
      if (el.localName === "button" && /zoom|layer|locat|fullscreen|pan/i.test(el.getAttribute("aria-label") ?? "")) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width < 2 || rect.height < 2) continue;
      const svg = el.closest("svg");
      if (!svg) continue;
      candidates.push(el);
      if (candidates.length >= 80) break;
    }
    if (candidates.length >= 80) break;
  }
  if (!candidates.length) return [];
  const base = signature(doc);
  const states: HoverState[] = [];
  const seen = new Set<string>([base]);
  try {
    for (const el of candidates) {
      signal.throwIfAborted();
      if (states.length >= maxStates) break;
      const svg = el.closest("svg")!;
      const path = pathInside(el, svg);
      if (!path?.length) continue;
      hover(el, true);
      await settle();
      const current = signature(doc);
      const label = stateLabel(doc, base, el) || `State ${states.length + 1}`;
      hover(el, false);
      await settle(40);
      if (current === base || seen.has(current)) continue;
      seen.add(current);
      const svgPath = path;
      states.push({
        label,
        trigger: "ON_HOVER",
        svg,
        svgPath,
        apply: async () => {
          hover(el, true);
          await settle();
        },
        release: async () => {
          hover(el, false);
          dispatch(doc.body, "mousemove", 1, 1);
          await settle(40);
        },
      });
    }
  } finally {
    if (signature(doc) !== base) {
      dispatch(doc.body, "mousemove", 1, 1);
      await settle(60);
    }
  }
  return states;
}
