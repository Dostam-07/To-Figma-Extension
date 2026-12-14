import { captureSelection, type CaptureOptions } from "./capture";
import { bounded, stable } from "./wait";
import { routeKey } from "../shared/identity";
import { resolveTarget } from "./element-target";
import type { Scope } from "../shared/session";

/**
 * Render the same page in an isolated live frame at an exact size. Used only when
 * the browser window cannot reach the requested viewport; the returned capture
 * says so in its warnings so the difference from a real resize stays visible.
 */
export async function captureViewportInIframe(
  width: number,
  height: number,
  signal: AbortSignal,
  progress: (n: number) => void,
  requestPublicImages: boolean,
  options: CaptureOptions,
  scope?: Scope,
) {
  signal.throwIfAborted();
  const iframe = document.createElement("iframe");
  iframe.setAttribute("data-to-figma-overlay", "");
  iframe.setAttribute("aria-hidden", "true");
  iframe.tabIndex = -1;
  iframe.style.cssText = `position:fixed!important;left:-24000px!important;top:0!important;width:${width}px!important;height:${height}px!important;border:0!important;opacity:0!important;pointer-events:none!important`;
  const url = location.href;
  try {
    const loaded = new Promise<void>((ok, fail) => {
      iframe.onload = () => ok();
      iframe.onerror = () => fail(Error("Live frame blocked"));
    });
    iframe.src = url;
    document.documentElement.append(iframe);
    await bounded(loaded, signal, 6000);
    const win = iframe.contentWindow;
    if (!win || !iframe.contentDocument?.body)
      throw Error("Cannot access live frame");
    await stable(win, signal);
    const validate = () => {
      if (
        win.location.href !== url ||
        win.innerWidth !== width ||
        win.innerHeight !== height ||
        location.href !== url
      )
        throw Error("Live frame route or size changed");
    };
    validate();
    const targetWarnings: string[] = [];
    const roots: Element[] = [];
    for (const ref of scope?.targets || []) {
      const found = resolveTarget(win.document, ref);
      if (!found.ok) throw Error(found.reason);
      if (found.warning) targetWarnings.push(found.warning);
      roots.push(found.element);
    }
    const cap = await captureSelection(
      roots.length ? roots : [win.document.body],
      signal,
      progress,
      requestPublicImages,
      options,
    );
    validate();
    if (cap.meta?.routeKey !== (await routeKey(url)))
      throw Error("Wrong frame URL");
    cap.meta!.captureType = "live-iframe";
    cap.warnings.push(
      "Independent live frame " +
        width +
        " × " +
        height +
        ". Unsaved page state may differ.",
    );
    cap.warnings.push(...targetWarnings);
    return cap;
  } finally {
    iframe.onload = iframe.onerror = null;
    iframe.remove();
  }
}
