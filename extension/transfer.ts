import { transferRoute, payloadHeader } from "../shared/transfer";
import { prepareDirectFigmaPaste, type DirectPasteOptions, type DirectPasteOutcome } from "./figma-clipboard";
import type { Capture } from "../shared/schema";

export type TransferStatus =
  | "copied"
  | "pending-popup"
  | "over-budget"
  | "unsupported"
  | "failed"
  | "aborted";

export type TransferResult = {
  status: TransferStatus;
  message: string;
  direct?: DirectPasteOutcome;
};

export type TransferReporter =
  | ((message: string) => void)
  | { onResult: (result: TransferResult) => void };

export interface CopyWindowContext {
  title?: string;
  route?: "quick" | "plugin";
}

function emitResult(reporter: TransferReporter, result: TransferResult): TransferResult {
  if (typeof reporter === "function") {
    reporter(result.message);
  } else {
    reporter.onResult(result);
  }
  return result;
}

export async function copyQuickToFigma(
  capture: Capture,
  signal: AbortSignal,
  reporter: TransferReporter,
  options?: DirectPasteOptions & { context?: CopyWindowContext },
): Promise<TransferResult> {
  if (signal.aborted) {
    return { status: "aborted", message: "Copy cancelled." };
  }
  let outcome: DirectPasteOutcome;
  try {
    // The async HTML clipboard API escapes Figma's marker delimiters in Chromium.
    // Write through a copy event in the extension-owned window instead.
    outcome = await prepareDirectFigmaPaste(capture, signal, options);
  } catch (error) {
    const msg = "Native serialization failed. " + String(error);
    return emitResult(reporter, { status: "failed", message: msg });
  }
  if (signal.aborted) {
    return { status: "aborted", message: "Copy cancelled." };
  }
  if (outcome.unsupported) {
    return emitResult(reporter, { status: "unsupported", message: outcome.message, direct: outcome });
  }
  if (outcome.overBudget) {
    return emitResult(reporter, { status: "over-budget", message: outcome.message, direct: outcome });
  }
  if (outcome.ok && outcome.result) {
    return await copyInPopup(outcome.result.html, signal, {
      onResult: result => emitResult(reporter,{...result,direct:outcome})
    }, "html", options?.context);
  }
  return emitResult(reporter, { status: "failed", message: outcome.message, direct: outcome });
}

export async function copyCapture(
  payload: string,
  signal: AbortSignal,
  reporter: TransferReporter,
  budget?: number,
  context?: CopyWindowContext,
): Promise<TransferResult> {
  if (signal.aborted) {
    return { status: "aborted", message: "Copy cancelled." };
  }
  const route = transferRoute(payload, budget);
  if (route.route === "file") {
    return emitResult(reporter, {
      status: "over-budget",
      message: route.reason + " Use Save as file.",
    });
  }
  const success = "Copied. Open To Figma · Local in Figma and paste into the Clipboard tab.";
  // Deep capture can finish after the click's transient activation expires.
  // Use a fresh click in our copy window instead of waiting on a site prompt.
  if (window.isSecureContext && navigator.userActivation?.isActive && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(payload);
      return emitResult(reporter, { status: "copied", message: success });
    } catch {
      /* use the extension's own secure context */
    }
  }
  return await copyInPopup(payload, signal, reporter, "bundle", context);
}

export async function copyInPopup(
  payload: string,
  signal: AbortSignal,
  reporter: TransferReporter,
  format: "bundle" | "html",
  context?: CopyWindowContext,
): Promise<TransferResult> {
  const header = { ...payloadHeader(payload), format };
  const success =
    format === "html"
      ? "Copied native Figma HTML. Click the Figma canvas and press Ctrl/Cmd+V."
      : "Copied. Open To Figma · Local in Figma and paste into the Clipboard tab.";
  if (signal.aborted) {
    return { status: "aborted", message: "Copy cancelled." };
  }
  const nonce = Array.from(crypto.getRandomValues(new Uint32Array(4))).join("-");
  let settled = false;

  function receive(port: chrome.runtime.Port) {
    if (
      port.name !== nonce ||
      port.sender?.id !== chrome.runtime.id ||
      !port.sender.url?.startsWith(chrome.runtime.getURL("copy.html") + "#")
    ) {
      return;
    }
    releaseConnect();
    let copied = false;
    const close = () => {
      try {
        port.disconnect();
      } catch {
        /* ignore */
      }
    };
    signal.addEventListener("abort", close, { once: true });
    port.onDisconnect.addListener(() => {
      signal.removeEventListener("abort", close);
      if (!copied && !settled && !signal.aborted) {
        settled = true;
        emitResult(reporter, {
          status: "failed",
          message: "Copy window closed before copying. Click Retry copy or Save as file.",
        });
      }
    });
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
      if (msg === "copied" && cursor === payload.length && !signal.aborted) {
        copied = true;
        settled = true;
        emitResult(reporter, { status: "copied", message: success });
      }
    });
    next();
  }

  function releaseConnect() {
    chrome.runtime.onConnect.removeListener(receive);
    signal.removeEventListener("abort", releaseConnect);
    clearTimeout(connectTimeout);
  }

  const connectTimeout = setTimeout(() => {
    releaseConnect();
    if (!settled && !signal.aborted) {
      settled = true;
      emitResult(reporter, {
        status: "failed",
        message: "Copy window timed out. Click Copy again or save the bundle.",
      });
    }
  }, 30000);

  chrome.runtime.onConnect.addListener(receive);
  signal.addEventListener("abort", releaseConnect, { once: true });
  const pending: TransferResult = {
    status: "pending-popup",
    message:
      format === "html"
        ? "One more click: confirm Quick Copy in the extension window."
        : "One more click: confirm Copy to Figma in the extension window.",
  };
  emitResult(reporter, pending);

  try {
    const opened = await chrome.runtime.sendMessage({
      type: "open-copy",
      nonce,
      context: context ?? {},
    });
    if (!opened) throw Error();
    return pending;
  } catch {
    releaseConnect();
    if (!settled && !signal.aborted) {
      settled = true;
      return emitResult(reporter, {
        status: "failed",
        message: "Could not open the copy window. Reopen the extension and try again.",
      });
    }
    return { status: "aborted", message: "Copy cancelled." };
  }
}
