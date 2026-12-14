import { verifyPayload, type PayloadHeader } from "../shared/transfer";
// A page-owned copy event could reveal the design to site scripts on HTTP.
// Keep fallback writes inside a dedicated extension document instead.
const [id, nonce] = location.hash.slice(1).split("/");
const button = document.querySelector("button")!;
const info = document.querySelector("p")!;
const port = chrome.tabs.connect(Number(id), { frameId: 0, name: nonce });
let payload = "";
let parts: string[] = [];
port.onMessage.addListener((part) => {
  if (typeof part === "string") {
    parts.push(part);
    port.postMessage("next");
    return;
  }
  const verified = verifyPayload(parts, part as PayloadHeader);
  parts = [];
  if (!verified.ok) {
    port.disconnect();
    return;
  }
  payload = verified.text;
  button.disabled = false;
  info.textContent =
    "Your browser requires a separate copy action for this page. Close this window to discard the temporary copy.";
});
port.onDisconnect.addListener(() => {
  void chrome.runtime.lastError;
  payload = "";
  button.disabled = true;
  info.textContent = "Selection closed or changed. Select the element again.";
});
button.onclick = async (e) => {
  if (!e.isTrusted || !payload) return;
  try {
    await navigator.clipboard.writeText(payload);
    port.postMessage("copied");
    payload = "";
    button.disabled = true;
    info.textContent = "Copied. Closing window…";
    setTimeout(() => window.close(), 150);
  } catch {
    info.textContent =
      "Clipboard write blocked. Focus this window and try again.";
  }
};
window.addEventListener("pagehide", () => {
  payload = "";
  port.disconnect();
});
