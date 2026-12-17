import { chromium } from "playwright";
import { readFile, writeFile } from "node:fs/promises";

/**
 * Composes the GitHub social preview (1280x630) from the approved brand mark and
 * a genuine product screenshot. No stock art, no generated imagery: the two
 * inputs are docs/media/logo.svg and docs/media/element-selection.png.
 *
 * Output: docs/media/social-preview.png (upload it in repository settings).
 */
const logo = await readFile("docs/media/logo.svg", "utf8");
const shot = await readFile("docs/media/element-selection.png");
const shotData = `data:image/png;base64,${shot.toString("base64")}`;

const html = `<!doctype html>
<html><head><meta charset="utf-8"><style>
  :root{
    --ink:#140a2b; --paper:#f7f4fb; --violet:#2e0a5e; --violet-soft:#e9dff7;
    --coral:#ff6b52; --muted:#6b5f80;
    --font: ui-sans-serif, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
  }
  *{box-sizing:border-box;margin:0}
  body{width:1280px;height:630px;background:var(--paper);font-family:var(--font);color:var(--ink);overflow:hidden}
  .wrap{display:grid;grid-template-columns:1fr 1fr;height:100%}
  .left{padding:56px 48px 48px 64px;display:flex;flex-direction:column;justify-content:center;gap:20px}
  .brand{display:flex;align-items:center;gap:16px}
  .brand svg{width:64px;height:64px}
  .brand b{font-size:30px;letter-spacing:-.5px}
  h1{font-size:58px;line-height:1.05;letter-spacing:-1.6px;font-weight:800}
  p{font-size:21px;line-height:1.45;color:var(--muted);max-width:520px}
  .tags{display:flex;gap:10px;margin-top:8px;flex-wrap:wrap}
  .tag{font-size:15px;padding:7px 13px;border-radius:999px;background:#fff;border:1px solid #ddd3ec;color:var(--violet)}
  .right{position:relative;background:var(--violet-soft);display:flex;flex-direction:column;justify-content:center;gap:16px;padding:40px 44px}
  .right img{width:100%;display:block;border-radius:12px;box-shadow:0 18px 50px rgba(46,10,94,.24)}
  .caption{align-self:flex-start;font-size:15px;color:var(--violet);background:#fff;border-radius:8px;padding:8px 12px;box-shadow:0 4px 14px rgba(46,10,94,.14)}
</style></head>
<body>
  <div class="wrap">
    <div class="left">
      <div class="brand">${logo}<b>To Figma</b></div>
      <h1>From browser<br>to editable design</h1>
      <p>Open-source, local-first website-to-Figma converter. Native editable layers, Smart Auto Layout, responsive viewports and a browser design toolkit.</p>
      <div class="tags"><span class="tag">Chrome &amp; Edge</span><span class="tag">Figma Desktop</span><span class="tag">No account, no credits</span></div>
    </div>
    <div class="right">
      <span class="caption">Real capture on a live page</span>
      <img src="${shotData}" alt="">
    </div>
  </div>
</body></html>`;

const browser = await chromium.launch({ channel: "chromium" });
try {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 630 },
    deviceScaleFactor: 1,
  });
  await page.setContent(html, { waitUntil: "load" });
  await page.waitForTimeout(300);
  await page.screenshot({ path: "docs/media/social-preview.png" });
  const bytes = (await readFile("docs/media/social-preview.png")).length;
  console.log(`docs/media/social-preview.png ${(bytes / 1024).toFixed(0)} KB`);
  await writeFile("artifacts/social-preview.html", html);
} finally {
  await browser.close();
}
