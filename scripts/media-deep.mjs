import { mkdir } from "node:fs/promises";
import { openPicker } from "../tests/viewport-host.mjs";

/**
 * Regenerates the deep-capture product screenshots from the real extension on
 * https://shikshagraha.org/. No staged UI, no synthetic page: the picker is
 * injected by the toolbar action, the element is selected on the live page, and
 * each image is a browser screenshot of that session.
 *
 * Run: node scripts/media-deep.mjs
 */
const url = process.argv[2] ?? "https://shikshagraha.org/";
if (!/^https?:\/\//.test(url)) throw Error("Supply an authorized HTTP(S) page.");
await mkdir("docs/media", { recursive: true });
const log = (...a) => console.log(...a);

const host = await openPicker("chromium", url, {
  viewport: { width: 1440, height: 1000 },
  gotoTimeout: 60000,
});
const { ui, page } = host;
const waitFor = async (read, pred, label, attempts = 240) => {
  let v;
  for (let i = 0; i < attempts; i++) {
    v = await read();
    if (pred(v)) return v;
    await page.waitForTimeout(250);
  }
  throw Error(label + " timed out: " + JSON.stringify(v).slice(0, 400));
};
try {
  await page.waitForTimeout(5000);
  const navRect = await ui("rect", { selector: ".nav-menu" });
  const toggleRect = await ui("rect", { selector: "#w-dropdown-toggle-1" });
  await page.mouse.click(toggleRect.x + toggleRect.w / 2, toggleRect.y + toggleRect.h / 2);
  await page.waitForTimeout(400);
  let st = await ui("picker-state");
  for (let i = 0; i < 6; i++) {
    const r = st.targetRect;
    if (Math.abs(r.w - navRect.w) < 4 && Math.abs(r.h - navRect.h) < 4) break;
    await page.keyboard.press("ArrowUp");
    await page.waitForTimeout(200);
    st = await ui("picker-state");
  }
  if (!(Math.abs(st.targetRect.w - navRect.w) < 6 && Math.abs(st.targetRect.h - navRect.h) < 6))
    throw Error("could not select the live navigation component");
  log("selected", st.scopeHint);

  // 1. Copy to Figma panel with deep capture options on a real component.
  await ui("set-route", { route: "advanced" });
  await ui("clear-status");
  const opened = await ui("open-copy");
  if (!opened) throw Error("Copy panel did not open for the copy-panel screenshot");
  await page.waitForTimeout(900);
  await page.screenshot({ path: "docs/media/copy-panel-copy-to-figma.png" });
  log("wrote docs/media/copy-panel-copy-to-figma.png");

  // 2. Several screen sizes: Quick Copy disabled with a one-line reason.
  await ui("select", {
    on: ["desktop", "tablet-portrait", "mobile"],
    off: ["current"],
  });
  await page.waitForTimeout(500);
  await page.screenshot({ path: "docs/media/copy-panel-multi-disabled.png" });
  log("wrote docs/media/copy-panel-multi-disabled.png");
  await ui("select", { on: ["current"], off: ["desktop", "tablet-portrait", "mobile"] });
  await page.waitForTimeout(600);

  // 3. Record real page interactions: expand the Media dropdown and stop.
  await ui("set-route", { route: "advanced" });
  await ui("open-copy");
  await ui("click-id", { id: "record-start" });
  await waitFor(
    () => ui("record-info"),
    (r) => r.recording && /^Recording interactions/.test(r.barText),
    "baseline recording ready",
  );
  await page.bringToFront();
  await page.screenshot({ path: "docs/media/record-bar.png" });
  log("wrote docs/media/record-bar.png");
  await page.mouse.click(toggleRect.x + toggleRect.w / 2, toggleRect.y + toggleRect.h / 2);
  await waitFor(() => ui("record-info"), (r) => r.list.length >= 1, "recorded state");
  await ui("click-id", { id: "record-bar-stop" });
  await waitFor(() => ui("record-info"), (r) => !r.recording && r.panelOpen, "review panel");
  await page.waitForTimeout(600);
  await page.screenshot({ path: "docs/media/record-interactions.png" });
  log("wrote docs/media/record-interactions.png", (await ui("record-info")).list);
} finally {
  await host.ctx.close();
}
