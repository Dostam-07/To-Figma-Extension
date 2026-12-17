export const prefix = "TO-FIGMA/1 ";

/**
 * Clipboard budget in bytes of the UTF-8 encoded payload. Browsers and the OS
 * clipboard start refusing (or thrashing) well before the theoretical maximum,
 * so the picker asks for a file or the bridge instead of writing above this.
 */
export const SAFE_CLIPBOARD_BYTES = 24 * 1024 * 1024;

export function payloadBytes(text: string): number {
  // TextEncoder is available in browsers and Node.js 11+
  return new TextEncoder().encode(text).length;
}

/** FNV-1a over UTF-16 code units: cheap, stable, and enough to catch truncation. */
export function payloadChecksum(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

export function chunkText(text: string, size = 1024 * 1024): string[] {
  const chunks: string[] = [];
  for (let at = 0; at < text.length; at += size)
    chunks.push(text.slice(at, at + size));
  return chunks;
}

export type PayloadHeader = {
  bytes: number;
  chars: number;
  checksum: string;
  chunks: number;
};

export function payloadHeader(text: string, size = 1024 * 1024): PayloadHeader {
  return {
    bytes: payloadBytes(text),
    chars: text.length,
    checksum: payloadChecksum(text),
    chunks: Math.max(1, Math.ceil(text.length / size)),
  };
}

/** Never accept a partial transfer: length, byte count and checksum must agree. */
export function verifyPayload(
  chunks: string[],
  header: PayloadHeader,
  format: "bundle" | "html" = "bundle",
): { ok: true; text: string } | { ok: false; error: string } {
  const text = chunks.join("");
  if (chunks.length !== header.chunks)
    return {
      ok: false,
      error: `Received ${chunks.length} of ${header.chunks} parts.`,
    };
  if (text.length !== header.chars)
    return {
      ok: false,
      error: `Payload is ${text.length} characters, expected ${header.chars}.`,
    };
  if (payloadBytes(text) !== header.bytes)
    return { ok: false, error: "Payload byte count mismatch." };
  if (payloadChecksum(text) !== header.checksum)
    return { ok: false, error: "Payload checksum mismatch. Capture again." };
  if (format === "bundle" && !text.startsWith(prefix))
    return { ok: false, error: "Payload is not a To Figma bundle." };
  if (format === "html" && (!text.includes("(figmeta)") || !text.includes("(figma)")))
    return { ok: false, error: "Payload is not a native Figma envelope." };
  return { ok: true, text };
}

/** Decide how a bundle should leave the browser. */
export type TransferRoute = "clipboard" | "file";
export function transferRoute(
  text: string,
  budget = SAFE_CLIPBOARD_BYTES,
): { route: TransferRoute; bytes: number; budget: number; reason?: string } {
  const bytes = payloadBytes(text);
  if (bytes <= budget) return { route: "clipboard", bytes, budget };
  return {
    route: "file",
    bytes,
    budget,
    reason: `The bundle is ${(bytes / (1024 * 1024)).toFixed(1)} MB, above the ${(budget / (1024 * 1024)).toFixed(0)} MB clipboard budget.`,
  };
}
