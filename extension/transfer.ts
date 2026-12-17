import { transferRoute, payloadHeader } from "../shared/transfer";
import { copyDirectFigmaPaste, type DirectPasteOptions, type DirectPasteOutcome } from "./figma-clipboard";
import type { Capture } from "../shared/schema";

export async function copyQuickToFigma(
  capture: Capture,
  signal: AbortSignal,
  report: (s: string) => void,
  options?: DirectPasteOptions,
): Promise<DirectPasteOutcome> {
  const outcome = await copyDirectFigmaPaste(capture, signal, options);
  report(outcome.message);
  return outcome;
}

export async function copyCapture(
  payload: string,
  signal: AbortSignal,
  report: (s: string) => void,
  budget?: number,
) {
  if (signal.aborted) return;
  const route = transferRoute(payload, budget);
  if (route.route === "file") {
    report(route.reason + " Use Save bundle or the local bridge.");
    return;
  }
  const header = payloadHeader(payload);
  const success = "Copied. Paste into the To Figma · Local plugin in Figma.";
  if (window.isSecureContext && navigator.clipboard) {
    try {
      await navigator.clipboard.writeText(payload);
      report(success);
      return;
    } catch {
      /* use the extension's own secure context */
    }
  }
  if (signal.aborted) return;
  const nonce = Array.from(crypto.getRandomValues(new Uint32Array(4))).join(
    "-",
  );
  function receive(port: chrome.runtime.Port) {
    if (
      port.name !== nonce ||
      port.sender?.id !== chrome.runtime.id ||
      !port.sender.url?.startsWith(chrome.runtime.getURL("copy.html") + "#")
    )
      return;
    release();
    const close = () => port.disconnect();
    signal.addEventListener("abort", close, { once: true });
    port.onDisconnect.addListener(() =>
      signal.removeEventListener("abort", close),
    );
    let cursor = 0;
    function next() {
      if (cursor >= payload.length) {
        port.postMessage(header);
        return;
      }
      const chunk = payload.slice(cursor, cursor + 1024 * 1024);
      cursor += chunk.length;
      port.postMessage(chunk);
    }
    port.onMessage.addListener((msg) => {
      if (msg === "next") next();
      if (msg === "copied") report(success);
    });
    next();
  }
  function release() {
    chrome.runtime.onConnect.removeListener(receive);
    signal.removeEventListener("abort", release);
    clearTimeout(timeout);
  }
  const timeout = setTimeout(() => {
    release();
    report("Copy window timed out. Click Copy again or save the bundle.");
  }, 30000);
  chrome.runtime.onConnect.addListener(receive);
  signal.addEventListener("abort", release, { once: true });
  report("Finish copying in the extension window.");
  try {
    const opened = await chrome.runtime.sendMessage({
      type: "open-copy",
      nonce,
    });
    if (!opened) throw Error();
  } catch {
    release();
    report(
      "Could not open the copy window. Reopen the extension and try again.",
    );
  }
}
