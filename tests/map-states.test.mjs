import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { openPicker } from "./viewport-host.mjs";

function serve(html) {
  return new Promise((done) => {
    const server = createServer((_, res) => {
      res.writeHead(200, { "content-type": "text/html" });
      res.end(html);
    });
    server.listen(0, "127.0.0.1", () =>
      done({ server, url: "http://127.0.0.1:" + server.address().port }),
    );
  });
}

// Synthetic shapes only: no geographic data, coordinates or tile imagery.
const page = `<!doctype html>
<style>
  body { margin: 0; font: 14px sans-serif; }
  #map-container { width: 320px; height: 220px; }
  #tooltip { position: fixed; left: 24px; top: 240px; width: 160px; height: 44px; padding: 6px; background: #222; color: #fff; }
  .district-outline { fill: none; stroke: rgb(172, 170, 170); stroke-width: 0.1px; }
</style>
<div id="map-container" class="map-container" aria-label="Map">
  <svg viewBox="0 0 320 220" width="320" height="220">
    <path class="state-path" d="M10 10h90v70h-90z" fill="#b8c4d6"></path>
    <path class="state-path" d="M130 20h120v80h-120z" fill="#c9d8c2"></path>
    <path class="district-outline" d="M0 0h320v220H0z"></path>
  </svg>
</div>
<div id="tooltip" role="tooltip" style="opacity:0"><strong>Nothing</strong><span>0</span></div>
<script>
  const tooltip = document.querySelector("#tooltip");
  const names = ["Region A", "Region B"];
  for (const [index, path] of Array.from(document.querySelectorAll(".state-path")).entries()) {
    path.addEventListener("pointerover", () => {
      tooltip.innerHTML = "<div><strong>" + names[index] + "</strong></div><div>" + (index + 1) * 10 + "</div>";
      tooltip.style.opacity = "1";
    });
    path.addEventListener("pointerout", () => {
      tooltip.style.opacity = "0";
    });
  }
</script>`;

test(
  "map hover states become labeled variants with prototype interaction paths",
  { timeout: 90000 },
  async (t) => {
    const source = await serve(page);
    t.after(() => source.server.close());
    const host = await openPicker("chromium", source.url);
    t.after(() => host.ctx.close());
    const { page: tab, ui, paste } = host;

    await ui("select", { on: ["current"], scope: "full" });
    const enabled = await host.worker.evaluate(async (tabId) => {
      const [out] = await chrome.scripting.executeScript({
        target: { tabId },
        func: () => {
          const root = chrome.dom.openOrClosedShadowRoot(
            document.querySelector("[data-to-figma-overlay]"),
          );
          const box = root.querySelector("#map-states");
          if (!box) return false;
          box.checked = true;
          box.dispatchEvent(new Event("change", { bubbles: true }));
          return box.checked;
        },
      });
      return out?.result;
    }, host.tabId);
    assert.equal(enabled, true);

    for (let i = 0; i < 120; i++) {
      const info = await ui("panel");
      if (
        !info.copyDisabled &&
        !/^(?:Reading|Capturing)/.test(info.status) &&
        !/Capturing/.test(info.copy)
      )
        break;
      await tab.waitForTimeout(100);
    }
    const copied = await host.copyExisting();
    assert.match(copied.status, /Copied\./);
    const raw = await paste();
    assert.ok(raw.startsWith("TO-FIGMA/1 "));
    const capture = JSON.parse(raw.slice(11));

    assert.deepEqual(
      capture.variants?.map((variant) => variant.label),
      ["Default", "Region A", "Region B"],
    );
    assert.equal(capture.interactions?.length, 2);
    assert.deepEqual(
      capture.interactions.map((item) => ({
        variant: item.variant,
        trigger: item.trigger,
        label: item.label,
        svgPath: item.svgPath,
      })),
      [
        { variant: 1, trigger: "ON_HOVER", label: "Region A", svgPath: [0] },
        { variant: 2, trigger: "ON_HOVER", label: "Region B", svgPath: [1] },
      ],
    );
    for (const item of capture.interactions) {
      let node = capture.variants[0].root;
      for (const index of item.layerPath) node = node.children[index];
      assert.equal(node.kind, "svg");
      assert.equal(node.map?.role, "vector");
      // A stylesheet border-only outline must keep fill="none" instead of
      // inheriting the root fill and painting over every state.
      const outline = /<path[^>]*district-outline[^>]*>/.exec(node.svg)?.[0] ?? "";
      assert.match(outline, /fill="none"/);
      assert.match(outline, /stroke="rgb\(172, 170, 170\)"/);
    }
    const layers = (node) => [node, ...node.children.flatMap(layers)];
    const tooltipText = (variant) =>
      layers(variant.root)
        .filter((node) => node.kind === "text")
        .map((node) => node.text?.value ?? "")
        .join("\n");
    assert.match(tooltipText(capture.variants[1]), /Region A/);
    assert.match(tooltipText(capture.variants[2]), /Region B/);
  },
);
