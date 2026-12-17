import { verifyPayload, type PayloadHeader } from "../shared/transfer";
// A page-owned copy event could reveal the design to site scripts on HTTP.
// Keep fallback writes inside a dedicated extension document instead.
const [id, nonce] = location.hash.slice(1).split("/");
const button = document.querySelector("button")!;
const info = document.querySelector("p")!;
const port = chrome.tabs.connect(Number(id), { frameId: 0, name: nonce });
let payload = "";
let parts: string[] = [];
let format: "bundle" | "html" = "bundle";
port.onMessage.addListener((part) => {
  if (typeof part === "string") {
    parts.push(part);
    port.postMessage("next");
    return;
  }
  format = part?.format === "html" ? "html" : "bundle";
  const verified = verifyPayload(parts, part as PayloadHeader, format);
  parts = [];
  if (!verified.ok) {
    port.disconnect();
    return;
  }
  payload = verified.text;
  button.disabled = false;
  info.textContent =
    format === "html"
      ? "Browser requires a click here to copy native Figma HTML. Close to discard."
      : "Browser needs a separate copy action. Close to discard.";
});
port.onDisconnect.addListener(() => {
  void chrome.runtime.lastError;
  payload = "";
  button.disabled = true;
  info.textContent = "Selection closed. Select again.";
});
button.onclick = async (e) => {
  if (!e.isTrusted || !payload) return;
  try {
    if (format === "html") {
      if (typeof ClipboardItem === "undefined" || typeof navigator.clipboard?.write !== "function") {
        throw new Error("ClipboardItem HTML API unavailable in this browser");
      }
      await navigator.clipboard.write([
        new ClipboardItem({ "text/html": new Blob([payload], { type: "text/html" }) }),
      ]);
    } else {
      await navigator.clipboard.writeText(payload);
    }
    const flushMs = Math.max(450, Math.min(1200, 400 + Math.round(payload.length / (1024 * 1024)) * 30));
    payload = "";
    button.disabled = true;
    info.textContent = "Copied. Closing window…";
    setTimeout(() => {
      port.postMessage("copied");
      setTimeout(() => window.close(), 50);
    }, flushMs);
  } catch (err) {
    const detail = err instanceof Error && err.message ? ` (${err.message})` : "";
    info.textContent = `Clipboard write blocked${detail}. Focus this window and try again.`;
  }
};
window.addEventListener("pagehide", () => {
  payload = "";
  port.disconnect();
});
