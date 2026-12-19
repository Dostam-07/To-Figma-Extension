import { mkdir, writeFile, readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { createHash } from "node:crypto";
const dir = resolve(process.argv[2] || "artifacts/live-" + Date.now());
const holdBrowserMs = Math.max(
  0,
  Math.min(120_000, Number(process.argv[6]) || 0),
);
const packageName = "To-Figma-Browser-Extension.zip";
const packageDir = resolve(process.env.TO_FIGMA_PACKAGE_DIR || "dist");
const zip = resolve(packageDir, packageName);
const sha = createHash("sha256")
  .update(await readFile(zip))
  .digest("hex");
if (
  !(await readFile(resolve(packageDir, "SHA256SUMS.txt"), "utf8")).includes(
    sha + "  " + packageName,
  )
)
  throw Error("Extension ZIP checksum mismatch");
await mkdir(resolve(dir, ".."), { recursive: true });
await mkdir(dir);
execFileSync("tar", ["-xf", zip, "-C", dir]);
process.env.TO_FIGMA_EXTENSION_DIR = resolve(dir, "extension");
const { openPicker } = await import("../tests/viewport-host.mjs");
import { sites, sizes, cases } from "./live-matrix.mjs";
const walk = (root) => [root, ...root.children.flatMap(walk)];
for (const i of process.argv[3] || "012345")
  for (const j of process.argv[4] || "012")
    for (const k of process.argv[5] || "012345") {
      const url = sites[i],
        [width, height] = sizes[j],
        [route, scope] = cases[k].split("-");
      const id = [i, width, route, scope].join("-");
      const path = resolve(dir, id);
      const report = {
        url,
        width,
        height,
        route,
        scope,
        browserMode: "headed",
        started: new Date().toISOString(),
        packageSha256: sha,
      };
      let host;
      try {
        host = await openPicker("chromium", url, {
          viewport: { width, height },
          gotoTimeout: 35000,
          domReady: true,
          headed: true,
        });
        const { page, ui, ctx } = host;
        report.source = new URL(page.url()).origin;
        report.document = await page.evaluate(() => performance.timeOrigin);
        await page.waitForTimeout(1500);
        await page
          .screenshot({
            path: path + ".png",
            timeout: 5000,
            style: "[data-to-figma-overlay] { visibility: hidden !important; }",
          })
          .catch(() => {});
        if (scope === "element") {
          const point = await page.evaluate(() => {
            for (const el of document.querySelectorAll(
              "h1,h2,p,header a,nav a,main a,button,svg",
            )) {
              const b = el.getBoundingClientRect();
              const x = b.left + b.width / 2,
                y = b.top + b.height / 2;
              if (
                b.width > 12 &&
                b.height > 8 &&
                y > 0 &&
                y < innerHeight - 110 &&
                x > 0 &&
                x < innerWidth &&
                el.contains(document.elementFromPoint(x, y))
              )
                return { x, y };
            }
          });
          if (!point) throw Error("No visible component target");
          await page.mouse.move(point.x, point.y);
          await page.mouse.click(point.x, point.y);
        } else await ui("select", { on: ["current"], scope });
        await host.setRoute(route);
        await page.waitForTimeout(300);
        const before = await ui("panel");
        report.action = before.copy;
        if (before.copyDisabled) throw Error("Copy disabled");
        await page.bringToFront();
        await page.mouse.click(before.point.x, before.point.y);
        Object.assign(
          report,
          await page.evaluate(() => ({
            focused: document.hasFocus(),
            activation: navigator.userActivation.isActive,
          })),
        );
        for (
          let t = 0, deadline = Date.now() + 75000;
          Date.now() < deadline;
          t++
        ) {
          await page.waitForTimeout(150);
          const { status, states, copy, progress } = await ui("panel");
          if (status !== report.status) console.log(id, status);
          report.status = status;
          report.states = states;
          const popup = ctx
            .pages()
            .find(
              (p) =>
                p.url().startsWith("chrome-extension://") &&
                p.url().includes("copy.html"),
            );
          if (popup && !report.popup) {
            report.popup = true;
            await popup.bringToFront();
            await popup
              .locator("button:enabled")
              .first()
              .click({ timeout: 30000 })
              .catch(async (e) => {
                report.popupMessage = await popup.locator("p").innerText();
                throw e;
              });
            await popup
              .waitForEvent("close", { timeout: 6000 })
              .catch(() => {});
            if (popup.isClosed()) {
              report.confirmationClosed = true;
              report.status = (await ui("panel")).status;
              break;
            }
            await page.bringToFront();
          }
          if (
            !/^Capturing|^Retrying/i.test(copy + progress) &&
            /copied|failed|nothing was captured|ready to save|could not|cancelled|too large/i.test(
              status,
            )
          )
            break;
        }
        let diagnostic = await ui("diagnostics");
        for (
          let attempt = 0;
          report.confirmationClosed &&
          attempt < 20 &&
          (!diagnostic || JSON.parse(diagnostic).stage === "transfer prepared");
          attempt++
        ) {
          await page.waitForTimeout(100);
          diagnostic = await ui("diagnostics");
        }
        if (diagnostic) {
          const d = JSON.parse(diagnostic);
          Object.assign(report, {
            request: d.requestId,
            identity: d.documentId,
            stage: d.stage,
            completeness: d.completeness,
            counts: d.counts,
            reportedBytes: d.clipboard.bytes,
            warningCount: d.warnings.length,
          });
          if (d.stage !== "clipboard written") {
            report.error =
              d.error || "Clipboard write unconfirmed at " + d.stage;
            process.exitCode = 1;
          }
        }
        if (
          !report.error &&
          !report.confirmationClosed &&
          !/copied/i.test(report.status)
        )
          throw Error("Clipboard write unconfirmed");
        if (route === "plugin") {
          const downloaded = page
            .waitForEvent("download", { timeout: 8000 })
            .catch(() => null);
          await ui("click-id", { id: "download" });
          const file = await downloaded;
          if (file) {
            await file.saveAs(path + ".bundle.json");
            report.fileHash = createHash("sha256")
              .update(await readFile(path + ".bundle.json"))
              .digest("hex");
          }
        }
        // The system clipboard can still contain a previous case's payload.
        // Read it only after this case reports a confirmed write.
        if (report.error) throw Error(report.error);
        const reader = await ctx.newPage();
        await reader.bringToFront();
        await reader.evaluate(() => {
          document.addEventListener(
            "paste",
            (e) => {
              e.preventDefault();
              window.payload = {
                types: [...e.clipboardData.types],
                html: e.clipboardData.getData("text/html"),
                text: e.clipboardData.getData("text/plain"),
              };
            },
            { once: true },
          );
        });
        await reader.keyboard.press("Control+v");
        const data = await reader.evaluate(() => window.payload);
        report.mime = data?.types;
        report.textBytes = Buffer.byteLength(data?.text || "");
        report.htmlBytes = Buffer.byteLength(data?.html || "");
        const raw = (route === "quick" ? data?.html : data?.text) ?? "";
        if (
          route === "quick"
            ? !report.mime?.includes("text/html") ||
              !raw.includes('data-metadata="<!--(figmeta)') ||
              !raw.includes('data-buffer="<!--(figma)') ||
              !raw.includes("(/figma)-->")
            : !raw.startsWith("TO-FIGMA/1 ")
        )
          throw Error("Paste event did not contain the expected clipboard format");
        report.hash = createHash("sha256").update(raw).digest("hex");
        if (route === "plugin") {
          report.fileMatches = report.fileHash === report.hash;
          if (!report.fileMatches)
            throw Error("Downloaded file missing or different from clipboard");
        }
        await writeFile(
          path + (route === "quick" ? ".html.txt" : ".bundle.txt"),
          raw,
        );
        if (route === "plugin") {
          const { root, meta, assets, warnings } = JSON.parse(raw.slice(11)),
            nodes = walk(root);
          if (
            Date.parse(meta.capturedAt) < Date.parse(report.started) ||
            meta.viewport.width !== width ||
            meta.viewport.height !== height ||
            meta.scope !== (scope === "element" ? "selection" : scope)
          )
            throw Error("Capture timestamp, scope or viewport mismatch");
          Object.assign(report, {
            time: meta.capturedAt,
            scopeActual: meta.scope,
            viewport: meta.viewport,
            root: root.box,
            scroll: root.scroll?.height,
            layers: nodes.length,
            texts: nodes.filter((n) => n.kind === "text").length,
            assets: assets.length,
            completeness: meta.status,
            reasons: meta.captureCompleteness?.reasons,
            truncationReasons: meta.truncation?.reasons,
            warnings: warnings.length,
            retained: nodes.reduce(
              (s, n) => s + (n.scroll?.traversal?.retained || 0),
              0,
            ),
          });
        }
      } catch (e) {
        report.error = e.message.split("\n")[0];
        process.exitCode = 1;
      } finally {
        console.log(JSON.stringify(report));
        await writeFile(path + ".json", JSON.stringify(report, null, 2));
        if (holdBrowserMs > 0 && host?.ctx) {
          console.log(`Keeping the live browser open for ${holdBrowserMs} ms for native paste verification.`);
          await new Promise((resolve) => setTimeout(resolve, holdBrowserMs));
        }
        await host?.ctx.close();
      }
    }
