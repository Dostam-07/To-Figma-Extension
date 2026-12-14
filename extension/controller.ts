import { bundleCaptures } from "../shared/bundle";
import { viewportRequest, type ViewportRequest } from "../shared/viewports";
import type { Scope } from "../shared/session";
import type { Capture } from "../shared/schema";
import {
  captureViewports,
  live,
  pause,
  restore,
  send,
  type Channel,
  type JobOptions,
} from "./viewport-job";

export type Pair = Channel & {
  endpoint: string;
  token: string;
  workerId: string;
};
type Job = {
  requestId: string;
  key: string;
  viewports: { label: string; width: number; height: number }[];
  options: JobOptions & { scope?: Scope };
};
export { live, pause, restore, send };
export type { Channel };

export async function api(p: Pair, path: string, body: unknown) {
  const r = await fetch(p.endpoint + path, {
    method: "POST",
    redirect: "error",
    credentials: "omit",
    signal: AbortSignal.timeout(8000),
    headers: {
      "Content-Type": "application/json",
      "X-To-Figma-Token": p.token,
      "X-Client-Id": p.workerId,
    },
    body: JSON.stringify(body),
  }).catch(() => {
    throw Error(
      "Bridge unreachable. Check port, local network permission and launcher.",
    );
  });
  const data = await r.json();
  if (!r.ok) throw Error(data.error || "Bridge rejected request");
  return data;
}

const channelOf = (p: Pair): Channel => ({
  tabId: p.tabId,
  documentId: p.documentId,
  key: p.key,
  url: p.url,
});

/** Bridge-driven capture. The loop, lock and restoration are shared with the picker's own job. */
export async function execute(p: Pair, job: Job, signal: AbortSignal) {
  if (job.key !== p.key) return;
  const id = job.requestId;
  const path = "/api/jobs/" + id + "/";
  const { t } = await live(p);
  if (!t.active) throw Error("Make the paired tab active.");
  const { claim } = await api(p, path + "claim", {});
  const post = (action: string, data = {}) =>
    api(p, path + action, { claim, ...data });
  let aborted = false;
  let renewing = false;
  const controller = new AbortController();
  const forward = () => controller.abort(signal.reason);
  signal.addEventListener("abort", forward, { once: true });
  if (signal.aborted) controller.abort();
  function cancel() {
    aborted = true;
    controller.abort();
    void send(p, { type: "cancel-capture", requestId: id }).catch(() => {});
  }
  function check() {
    if (aborted || signal.aborted) throw Error("Capture cancelled.");
  }
  controller.signal.addEventListener("abort", cancel, { once: true });
  const watch = setInterval(async () => {
    if (renewing || aborted) return;
    renewing = true;
    try {
      await post("renew");
    } catch {
      cancel();
    } finally {
      renewing = false;
    }
  }, 350);
  signal.addEventListener("abort", cancel, { once: true });

  let restoration = "";
  let step = 0;
  try {
    const viewports: ViewportRequest[] = job.viewports.map((v, i) =>
      viewportRequest("job-" + i, v.label, v.width, v.height),
    );
    const outcome = await captureViewports(
      channelOf(p),
      {
        sessionId: id,
        ownerId: p.workerId,
        viewports: viewports.map((v) => ({
          id: v.id,
          label: v.label,
          width: v.width,
          height: v.height,
        })),
        scope: job.options.scope ?? { mode: "full", targets: [] },
        options: job.options,
      },
      {
        progress: () => {
          step += 1;
          void post("progress", { status: "capturing", step }).catch(() => {});
        },
        state: () => {},
        captured: () => {},
        failed: () => {},
      },
      controller.signal,
    );
    if (outcome.busy)
      throw Error(
        "Another capture is using this browser window. Finish or cancel it first.",
      );
    restoration = outcome.restoration;
    check();
    await live(p);
    const captured = outcome.viewports
      .map((v) => ({ label: v.label, capture: outcome.results[v.id]?.capture }))
      .filter(
        (entry): entry is { label: string; capture: Capture } =>
          !!entry.capture,
      );
    if (!captured.length) {
      const reasons = Object.values(outcome.failures);
      throw Error(
        reasons.length
          ? "No exact viewport available. " + reasons.join(" ")
          : "No exact viewport available. Check zoom or allow independent live frames.",
      );
    }
    await post("progress", { status: "processing" });
    check();
    const raw = bundleCaptures(captured, id);
    const size = 256 * 1024;
    for (let start = 0; start < raw.length; start += size) {
      check();
      await post("chunk", {
        index: start / size,
        data: raw.slice(start, start + size),
      });
    }
    check();
    await live(p);
    // The bridge validates `failed` as job viewport indices and maps them to labels.

    await post("result", {
      count: Math.ceil(raw.length / size),
      failed: Object.keys(outcome.failures)
        .map((id) => outcome.viewports.findIndex((v) => v.id === id))
        .filter((i) => i >= 0),
      restoration,
    });
  } catch (e) {
    await post("result", {
      error:
        (e instanceof Error ? e.message : "Capture failed") + " " + restoration,
    }).catch(() => {});
    if (restoration) throw Error(restoration);
  } finally {
    clearInterval(watch);
    signal.removeEventListener("abort", forward);
    signal.removeEventListener("abort", cancel);
    controller.signal.removeEventListener("abort", cancel);
  }
}
