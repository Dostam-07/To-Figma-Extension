import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { runInNewContext } from "node:vm";
import { routeKey } from "../shared/identity.ts";

async function module(file, globals = {}) {
  const { outputFiles } = await build({
    entryPoints: [file],
    bundle: true,
    write: false,
    format: "iife",
    globalName: "api",
    platform: "browser",
  });
  return runInNewContext(outputFiles[0].text + ";api", {
    structuredClone,
    TextEncoder,
    TextDecoder,
    console,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    ...globals,
  });
}
test("responsive measured block text keeps its captured column width", async () => {
  const { applySizing } = await module("plugin/responsive.ts");
  const count = {
    kind: "text",
    box: { x: 0, y: 0, w: 346, h: 18 },
    text: { value: "6", line: 18 },
    children: [],
  };
  const root = { kind: "frame", children: [count] };
  const nativeCount = {
    type: "TEXT",
    width: 346,
    set textAutoResize(mode) {
      this.resizeMode = mode;
      if (mode === "WIDTH_AND_HEIGHT") this.width = 13;
    },
  };
  applySizing(new Map([
    [root, { node: { type: "FRAME" }, stack: null }],
    [count, { node: nativeCount, stack: null }],
  ]), root);
  assert.equal(nativeCount.resizeMode, "HEIGHT");
  assert.equal(nativeCount.width, count.box.w);
  assert.equal(nativeCount.layoutSizingHorizontal, undefined);
});

test("session retry preserves ordering, duplicate labels and completed results on cancellation", async () => {
  const s = await module("shared/session.ts");
  const capture = {
    root: {
      kind: "frame",
      name: "Fixture",
      children: [],
      box: { x: 0, y: 0, w: 390, h: 844 },
    },
    assets: [],
    warnings: [],
  };
  const views = ["one", "two", "three"].map((id, i) => ({
    id,
    label: "Same label",
    width: i === 2 ? 0 : 390 + i * 50,
    height: i === 2 ? 0 : 844,
  }));
  const config = {
    sessionId: "trial",
    routeKey: "route",
    scope: { mode: "full", targets: [] },
    viewports: views,
  };
  let state = s.newSession(config, { width: 1200, height: 800 });
  config.scope.mode = "element";
  assert.equal(state.config.scope.mode, "full");
  assert.equal(state.viewports[2].resolved.width, 1200);
  const result = (i) => ({
    capture: { ...capture, meta: { ...capture.meta, captureId: "id" + i } },
    measured: { width: 390, height: 844 },
    method: "live-tab",
  });
  state = s.applyResults(
    state,
    { one: result(1), two: result(2) },
    { three: "failed" },
  );
  state = s.applyResults(state, {}, {}, ["three"]);
  assert.equal(s.capturedCount(state), 2);
  state = s.applyResults(state, {}, { three: "failed again" });
  state = s.applyResults(state, { three: result(3) }, {});
  assert.deepEqual(
    JSON.parse(s.sessionBundle(state).slice(11)).variants.map(
      (v) => v.meta.captureId,
    ),
    ["id1", "id2", "id3"],
  );
  for (const width of [undefined, NaN, Infinity, -1, 1.5, 200, 4000])
    assert.equal(
      s.validateViewports([{ id: "bad", width, height: 844 }], {
        width: 1200,
        height: 800,
      }).ok,
      false,
    );
});

test("cancel the active viewport at each step and restore only after it stops", async () => {
  const url = "http://localhost:4175/",
    key = await routeKey(url);
  for (const stopAt of [1, 2, 3]) {
    const data = {},
      abort = new AbortController(),
      events = [];
    let step = 0,
      finishCapture;
    const measured = { width: 900, height: 800 };
    const tab = { id: 1, windowId: 2, url, active: true };
    const chrome = {
      storage: {
        session: {
          async get(k) {
            return k === null ? { ...data } : { [k]: data[k] };
          },
          async set(v) {
            Object.assign(data, v);
          },
          async remove(k) {
            delete data[k];
          },
        },
      },
      windows: {
        async get() {
          return {
            id: 2,
            state: "normal",
            type: "normal",
            width: 900,
            height: 880,
            left: 0,
            top: 0,
          };
        },
      },
      tabs: {
        async get() {
          return tab;
        },
        async getZoom() {
          return 1;
        },
        async sendMessage(_tab, msg) {
          switch (msg.type) {
            case "read-metrics":
              return {
                innerWidth: 900,
                innerHeight: 800,
                availableWidth: 1920,
                availableHeight: 1080,
                key,
              };
            case "save-scroll":
              return { ok: true };
            case "restore-scroll":
              events.push("restore");
              return { ok: true };
            case "cancel-capture":
              if (finishCapture) {
                events.push("capture stopped");
                finishCapture({ ok: false });
                finishCapture = undefined;
              }
              return { ok: true };
            case "capture-live-tab":
              step += 1;
              if (step === stopAt)
                return new Promise((r) => {
                  finishCapture = r;
                  setTimeout(() => abort.abort(), 0);
                });
              return {
                ok: true,
                capture: {
                  meta: { viewport: measured, routeKey: key, sourceUrl: url },
                },
              };
            default:
              throw Error("Unexpected message " + msg.type);
          }
        },
      },
    };
    const runner = await module("extension/viewport-job.ts", { chrome, URL });
    const ids = ["d", "t", "m"];
    const result = await runner.captureViewports(
      { tabId: 1, documentId: "fixture", key, url },
      {
        sessionId: "job-" + stopAt,
        ownerId: "owner",
        scope: { mode: "full", targets: [] },
        options: {},
        viewports: ids.map((id) => ({ id, label: id, ...measured })),
      },
      { progress() {}, state() {}, captured() {}, failed() {} },
      abort.signal,
    );
    assert.deepEqual(Object.keys(result.results), ids.slice(0, stopAt - 1));
    assert.equal(
      JSON.stringify(result.cancelled),
      JSON.stringify(ids.slice(stopAt - 1)),
    );
    assert.deepEqual(events, ["capture stopped", "restore"]);
    assert.deepEqual(data, {});
  }
});
test("coordinator atomically excludes same-window claims and protects recovery ownership", async () => {
  const data = {};
  const storage = {
    async get(k) {
      await new Promise((r) => setTimeout(r, 2));
      return k === null ? { ...data } : { [k]: data[k] };
    },
    async set(v) {
      Object.assign(data, v);
    },
    async remove(k) {
      delete data[k];
    },
  };
  const c = await module("extension/capture-lock.ts", {
    chrome: { storage: { session: storage } },
  });
  const request = (id, windowId = 1) => ({
    ownerId: id,
    sessionId: id,
    requestId: id,
    tabId: 1,
    windowId,
  });
  const results = await Promise.all(
    ["a", "b"].map((id) => c.acquireLock(request(id))),
  );
  assert.equal(results.filter((x) => x.ok).length, 1);
  assert.ok((await c.acquireLock(request("other-window", 2))).ok);
  await c.releaseLock("intruder", "a");
  assert.equal((await c.acquireLock(request("c"))).reason, "busy");
  await c.releaseLock("a", "a");
  assert.ok((await c.acquireLock(request("c"))).ok);
});
test("transfer validates byte counts, corruption, missing chunks and clipboard budget", async () => {
  const t = await module("shared/transfer.ts");
  for (const size of [32, 1e6, 13e6]) {
    const raw = t.prefix + "é".repeat(size);
    const header = t.payloadHeader(raw),
      parts = t.chunkText(raw);
    assert.ok(t.verifyPayload(parts, header).ok);
    assert.equal(t.verifyPayload(parts, { ...header, bytes: 0 }).ok, false);
    assert.equal(
      t.transferRoute(raw).route,
      size === 13e6 ? "file" : "clipboard",
    );
    assert.equal(t.verifyPayload(parts.slice(1), header).ok, false);
    assert.equal(
      t.verifyPayload(["x" + raw.slice(1)], { ...header, chunks: 1 }).ok,
      false,
    );
  }
});
