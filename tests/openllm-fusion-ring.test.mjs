import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { plugin } from "./contract.mjs";
import { conicTransform } from "../shared/gradient.ts";

const artifact = "artifacts/capture-ui-live/openllm.tofigma";

function fusionRings(root) {
  const rings = [];
  const visit = (layer, ancestors) => {
    if (!layer) return;
    const path = [...ancestors, layer.name || layer.kind || "layer"];
    if (
      layer.gradient?.type === "conic" &&
      ancestors.includes("OpenLLM Fusion")
    ) {
      rings.push({ layer, path: path.join(" / ") });
    }
    for (const child of layer.children || []) visit(child, path);
  };
  visit(root, []);
  return rings;
}

test(
  "real OpenLLM Fusion ring data keeps conic from-angle and center in the plugin renderer",
  { timeout: 90000 },
  async (t) => {
    if (!existsSync(artifact)) {
      t.skip(
        `Real capture artifact ${artifact} is not present; run a live OpenLLM capture to enable this check.`,
      );
      return;
    }
    const raw = readFileSync(artifact, "utf8").replace(/^TO-FIGMA\/1 /, "");
    const capture = JSON.parse(raw);
    assert.match(capture.meta?.sourceUrl ?? "", /^https:\/\/www\.openllm\.sh\//);
    assert.equal(capture.meta?.status, "complete");
    const rings = fusionRings(capture.root);
    assert.equal(rings.length, 2, rings.map((entry) => entry.path).join("\n"));
    const ring = rings[0].layer;
    assert.deepEqual(ring.box, { x: 21, y: 21, w: 14, h: 14 });
    assert.equal(ring.gradient.angle, 200);
    assert.equal(ring.gradient.position, "center");
    assert.deepEqual(ring.gradient.conic, { cx: 0.5, cy: 0.5 });
    assert.equal(ring.gradient.stops.length, 7);

    const expected = conicTransform(ring.gradient, ring.box.w, ring.box.h);
    const recorder = plugin({ availableFonts: ["Inter", "Arial"] });
    await recorder.send({
      type: "import",
      channel: "openllm-fusion-ring",
      requestId: "openllm-fusion-ring",
      raw: "TO-FIGMA/1 " + raw,
      mode: "smart",
      confirmed: true,
    });
    const done = recorder.messages.at(-1);
    assert.equal(done.done, true, done.status);
    const angular = recorder.nodes.filter(
      (node) =>
        !node.removed &&
        node.fills?.some((paint) => paint.type === "GRADIENT_ANGULAR"),
    );
    assert.equal(angular.length, 2, "plugin must paint both Fusion rings");

    for (const node of angular) {
      assert.equal(node.width, ring.box.w);
      assert.equal(node.height, ring.box.h);
      const fill = node.fills.find((paint) => paint.type === "GRADIENT_ANGULAR");
      assert.equal(fill.gradientStops.length, ring.gradient.stops.length);
      for (let index = 0; index < ring.gradient.stops.length; index++) {
        const actual = fill.gradientStops[index];
        const source = ring.gradient.stops[index];
        assert.ok(Math.abs(actual.position - source.position) < 1e-6);
        for (const channel of ["r", "g", "b", "a"]) {
          assert.ok(
            Math.abs(actual.color[channel] - source.color[channel]) < 1e-6,
            `stop ${index} ${channel}`,
          );
        }
      }
      const [m00, m01, m02] = fill.gradientTransform[0];
      const [m10, m11, m12] = fill.gradientTransform[1];
      for (let row = 0; row < 2; row++) {
        for (let col = 0; col < 3; col++) {
          assert.ok(
            Math.abs(
              fill.gradientTransform[row][col] - expected[row][col],
            ) < 1e-6,
            `native transform ${JSON.stringify(fill.gradientTransform)} != ${JSON.stringify(expected)}`,
          );
        }
      }

      // CSS center maps to Figma's unit gradient origin.
      const cx = ring.gradient.conic.cx;
      const cy = ring.gradient.conic.cy;
      const originX = m00 * cx + m01 * cy + m02;
      const originY = m10 * cx + m11 * cy + m12;
      assert.ok(Math.abs(originX - 0.5) < 1e-6, `center x ${originX}`);
      assert.ok(Math.abs(originY - 0.5) < 1e-6, `center y ${originY}`);

      // The CSS from-200deg ray must land on Figma's 0-radian (+x) ray.
      const theta = (ring.gradient.angle * Math.PI) / 180;
      const point = [
        cx + (4 * Math.sin(theta)) / ring.box.w,
        cy - (4 * Math.cos(theta)) / ring.box.h,
      ];
      const gx = m00 * point[0] + m01 * point[1] + m02;
      const gy = m10 * point[0] + m11 * point[1] + m12;
      assert.ok(Math.abs(gy - 0.5) < 1e-6, `from-angle ray y ${gy}`);
      assert.ok(gx > 0.5, `from-angle ray x ${gx}`);
    }
  },
);
