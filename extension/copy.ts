import { verifyPayload, type PayloadHeader } from "../shared/transfer";
// A page-owned copy event could reveal the design to site scripts on HTTP.
// Keep fallback writes inside a dedicated extension document instead.
const [id, nonce, encodedContext] = location.hash.slice(1).split("/");
let context: { title?: string; route?: "quick" | "plugin" } = {};
try {
  const parsed = encodedContext ? JSON.parse(decodeURIComponent(encodedContext)) : {};
  if (parsed && typeof parsed === "object") {
    context = {
      title: typeof parsed.title === "string" ? parsed.title.slice(0, 120) : undefined,
      route: parsed.route === "quick" || parsed.route === "plugin" ? parsed.route : undefined,
    };
  }
} catch {
  context = {};
}
const heading = document.querySelector("h1")!;
const button = document.querySelector("button")!;
const info = document.querySelector("p")!;
const label = context.title || (context.route === "quick" ? "Quick Copy" : "Copy to Figma");
document.title = `${label} · To Figma`;
heading.textContent = label;
button.textContent = "Copy now";
info.textContent =
  context.route === "quick"
    ? "One more click: your browser needs you to confirm copying native Figma HTML here."
    : "One more click: your browser needs you to confirm copying your capture here.";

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
  const actionLabel = context.route === "quick" ? "Quick Copy" : "Copy to Figma";
  info.textContent =
    format === "html"
      ? `One more click: your browser needs you to confirm copying native Figma HTML for ${actionLabel}.`
      : "One more click: your browser needs you to confirm copying your capture here.";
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
