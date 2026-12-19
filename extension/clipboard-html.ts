/** Write Figma HTML without Chromium's asynchronous HTML serialization. Call only
 * from a user gesture in the extension-owned copy window. */
export function writeFigmaHtmlFromCopyEvent(html: string): boolean {
  let written = false;
  const onCopy = (event: ClipboardEvent) => {
    if (!event.clipboardData) return;
    event.preventDefault();
    event.clipboardData.setData("text/html", html);
    written = true;
  };
  document.addEventListener("copy", onCopy);
  try {
    return document.execCommand("copy") && written;
  } finally {
    document.removeEventListener("copy", onCopy);
  }
}
