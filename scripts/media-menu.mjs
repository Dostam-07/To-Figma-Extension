import { mkdir } from "node:fs/promises";
import { openPicker } from "../tests/viewport-host.mjs";

/**
 * Regenerates the compact dock / capture-menu browser screenshots from the
 * shipping extension on a real page. Run: node scripts/media-menu.mjs
 */
const url = process.argv[2] ?? "https://shikshagraha.org/";
if (!/^https?:\/\//.test(url)) throw Error("Supply an authorized HTTP(S) page.");
await mkdir("docs/media", { recursive: true });
const log = (...a) => console.log(...a);

const host = await openPicker("chromium", url, {
  viewport: { width: 1280, height: 760 },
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
  await page.screenshot({ path: "docs/media/first-run-coach.png" });
  log("wrote docs/media/first-run-coach.png");
  await ui("click-id", { id: "onboard-dismiss" });
  await page.waitForTimeout(400);
  await page.screenshot({ path: "docs/media/browser-dock-dark.png" });
  log("wrote docs/media/browser-dock-dark.png");

  // Capture menu with Capture page selected and the device shortcuts visible.
  await ui("click-id", { id: "dock-brand" });
  await ui("click-id", { id: "capture-page" });
  await waitFor(
    () => ui("panel"),
    (p) => !/Capturing|Retrying/i.test(p.copy),
    "full page capture settle",
  );
  await page.waitForTimeout(500);
  await page.screenshot({ path: "docs/media/capture-menu.png" });
  log("wrote docs/media/capture-menu.png", await ui("picker-state"));

  // Pick a real component and show the Quick Copy panel states.
  await ui("click-id", { id: "capture-component" });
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
  log("selected", st.scopeHint);
  await ui("set-route", { route: "quick" });
  if (!(await ui("open-copy"))) throw Error("Copy panel did not open");
  await page.waitForTimeout(700);
  await page.screenshot({ path: "docs/media/copy-panel-quick.png" });
  log("wrote docs/media/copy-panel-quick.png");

  await ui("click-id", { id: "scope-full" });
  await waitFor(
    () => ui("panel"),
    (p) => !/Capturing|Retrying/i.test(p.copy),
    "full page quick panel",
  );
  await page.waitForTimeout(700);
  await page.screenshot({ path: "docs/media/copy-panel-fullpage.png" });
  log("wrote docs/media/copy-panel-fullpage.png");

  await ui("select", {
    on: ["desktop", "tablet-portrait", "mobile"],
    off: ["current"],
  });
  await page.waitForTimeout(500);
  await page.screenshot({ path: "docs/media/copy-panel-multi-disabled.png" });
  log("wrote docs/media/copy-panel-multi-disabled.png");
} finally {
  await host.ctx.close();
}
