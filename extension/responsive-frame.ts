import { captureSelection, type CaptureOptions } from "./capture";
import { bounded } from "./wait";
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
  const frameSizeGuards =
    "max-width:none!important;max-height:none!important;min-width:0!important;min-height:0!important;box-sizing:border-box!important;aspect-ratio:auto!important;transform:none!important;zoom:1!important";
  const hiddenStyle = `position:fixed!important;left:-24000px!important;top:0!important;width:${width}px!important;height:${height}px!important;border:0!important;opacity:0!important;pointer-events:none!important;${frameSizeGuards}`;
  iframe.style.cssText = hiddenStyle;
  const url = location.href;
  let frameLoading = false;
  try {
    const loaded = new Promise<void>((ok, fail) => {
      iframe.onload = () => ok();
      iframe.onerror = () => fail(Error("Live frame blocked"));
    });
    iframe.src = url;
    document.documentElement.append(iframe);
    await bounded(loaded, signal, 6000).catch(err => {
      signal.throwIfAborted();
      if (!iframe.contentDocument?.body?.childElementCount) throw err;
      frameLoading = true;
    });
    const win = iframe.contentWindow;
    if (!win || !iframe.contentDocument?.body)
      throw Error("Cannot access live frame");
    signal.throwIfAborted();
    const origin = location.origin;
    const pathname = location.pathname;
    const validate = () => {
      if (
        win.location.origin !== origin ||
        win.location.pathname !== pathname ||
        Math.abs(win.innerWidth - width) > 2 ||
        Math.abs(win.innerHeight - height) > 2 ||
        location.href !== url
      )
        throw Error("Live frame route or size changed");
    };
    validate();
    // A fresh same-origin frame fires its `load` event before deferred page
    // bootstraps (reveal libraries, font swaps, style-in-js) have finished.
    // Give them a short bounded window so the first scroll step sees the same
    // page state a real loaded tab would.
    await bounded(
      new Promise<void>((done) => setTimeout(done, 350)),
      signal,
      1500,
    );
    const targetWarnings: string[] = frameLoading ? ['Frame load timed out. Captured available content.'] : [];
    const roots: Element[] = [];
    for (const ref of scope?.targets || []) {
      const found = resolveTarget(win.document, ref);
      if (!found.ok) throw Error(found.reason);
      if (found.warning) targetWarnings.push(found.warning);
      roots.push(found.element);
    }
    let stagedSurface = false;
    const stageSurface = async (surface: Element) => {
      stagedSurface = true;
      const savedScroll: Array<[Element, number, number]> = [];
      for (let node: Element | null = surface; node; node = node.parentElement) {
        savedScroll.push([node, node.scrollLeft, node.scrollTop]);
      }
      const winX = win.scrollX;
      const winY = win.scrollY;
      surface.scrollIntoView({
        block: "center",
        inline: "center",
        behavior: "instant",
      });
      await new Promise<void>((done) =>
        requestAnimationFrame(() => requestAnimationFrame(() => done())),
      );
      const surfaceRect = surface.getBoundingClientRect();
      const viewW = document.documentElement.clientWidth;
      const viewH = document.documentElement.clientHeight;
      // Keep the sample clear of native scrollbars and bring both leading
      // and trailing edges into the drawable area whenever the surface fits.
      const stageOffset = (start: number, end: number, limit: number) =>
        end - start > limit ? -start : Math.max(-start, Math.min(0, limit - end));
      const stageLeft = stageOffset(surfaceRect.left, surfaceRect.right, viewW);
      const stageTop = stageOffset(surfaceRect.top, surfaceRect.bottom, viewH);
      // The isolated frame normally sits offscreen and transparent. Bring it
      // on screen only long enough for the compositor crop, then restore.
      iframe.style.cssText = `position:fixed!important;left:${stageLeft}px!important;top:${stageTop}px!important;margin:0!important;width:${width}px!important;height:${height}px!important;border:0!important;opacity:1!important;pointer-events:none!important;z-index:2147483647!important;background:#fff!important;${frameSizeGuards}`;
      await new Promise<void>((done) =>
        requestAnimationFrame(() => requestAnimationFrame(() => done())),
      );
      return () => {
        iframe.style.cssText = hiddenStyle;
        for (const [node, left, top] of savedScroll)
          if (node.isConnected && (node.scrollLeft !== left || node.scrollTop !== top))
            node.scrollTo({ left, top, behavior: "instant" });
        if (win.scrollX !== winX || win.scrollY !== winY)
          win.scrollTo({ left: winX, top: winY, behavior: "instant" });
      };
    };
    const cap = await captureSelection(
      roots.length ? roots : [win.document.body],
      signal,
      progress,
      requestPublicImages,
      { ...options, stageSurface: options.stageSurface ?? stageSurface },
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
    if (stagedSurface)
      cap.warnings.push(
        "Graphical surface captured by staging the independent live frame on screen",
      );
    if (frameLoading && cap.meta?.status==="complete") {cap.meta.status="partial";cap.meta.captureCompleteness={complete:false,reasons:targetWarnings};}
    cap.warnings.push(...targetWarnings);
    return cap;
  } finally {
    iframe.onload = iframe.onerror = null;
    iframe.remove();
  }
}
