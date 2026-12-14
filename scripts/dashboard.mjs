import { createServer } from "node:http";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { PNG } from "pngjs";

function echo() {
  const png = new PNG({ width: 440, height: 200 });
  for (let y = 0; y < 200; y++)
    for (let x = 0; x < 440; x++) {
      const index = 4 * (y * 440 + x);
      const rings = Math.hypot(x - 226, y + 18);
      const color = rings % 28 < 11 ? [195, 248, 125] : [30, 78, 62];
      png.data.set([...color, 255], index);
    }
  return PNG.sync.write(png);
}
export async function resources() {
  const files = new Map();
  for (const file of ["index.html", "studio.css", "studio.js", "orbit.svg"]) {
    files.set(
      "/dashboard/" + file,
      await readFile("fixtures/dashboard/" + file),
    );
  }
  for (const weight of [400, 600]) {
    files.set(
      "/dashboard/Inter-" + weight + ".woff2",
      await readFile(
        "node_modules/@fontsource/inter/files/inter-latin-" +
          weight +
          "-normal.woff2",
      ),
    );
  }
  files.set("/tide.png", await readFile("fixtures/tide.png"));
  files.set("/dashboard/echo.png", echo());
  return files;
}
export function mime(path) {
  return {
    html: "text/html; charset=utf-8",
    css: "text/css",
    js: "text/javascript",
    woff2: "font/woff2",
    svg: "image/svg+xml",
    png: "image/png",
  }[path.split(".").at(-1)];
}
export async function standalone(files) {
  const base = "artifacts/local/";
  await mkdir(base, { recursive: true });
  function uri(path) {
    return (
      "data:" + mime(path) + ";base64," + files.get(path).toString("base64")
    );
  }
  const css = files
    .get("/dashboard/studio.css")
    .toString()
    .replace(
      /url\(\.\/([^)]+)\)/g,
      (_, file) => "url(" + uri("/dashboard/" + file) + ")",
    );
  const js = files
    .get("/dashboard/studio.js")
    .toString()
    .replace("../tide.png", uri("/tide.png"));
  const html = files
    .get("/dashboard/index.html")
    .toString()
    .replace(
      '<link rel="stylesheet" href="./studio.css">',
      () => "<style>" + css + "</style>",
    )
    .replace(
      '<script src="studio.js"></script>',
      () => "<script>" + js + "</script>",
    )
    .replace("./orbit.svg", uri("/dashboard/orbit.svg"));
  await writeFile(base + "dashboard.html", html);
  await writeFile(
    base + "Inter-LICENSE.txt",
    await readFile("node_modules/@fontsource/inter/LICENSE"),
  );
}
export async function dashboard(host = "127.0.0.1", port = 0, files) {
  files ??= await resources();
  let requests = 0;
  const server = createServer((req, res) => {
    requests++;
    const path = req.url === "/" ? "/dashboard/index.html" : req.url;
    if (req.url === "/") {
      res.writeHead(302, { Location: "/dashboard/index.html" }).end();
      return;
    }
    if (!files.has(path)) {
      res.writeHead(404).end();
      return;
    }
    res
      .writeHead(200, {
        "Content-Type": mime(path),
        "Cache-Control": "private,max-age=3600",
      })
      .end(files.get(path));
  });
  await new Promise((resolve, reject) =>
    server.once("error", reject).listen(port, host, resolve),
  );
  const address = server.address();
  return {
    host,
    port: address.port,
    get requests() {
      return requests;
    },
    url:
      "http://" +
      (host === "::1" ? "[::1]" : host) +
      ":" +
      address.port +
      "/dashboard/index.html",
    stop: () =>
      new Promise((resolve) => {
        server.close(resolve);
        server.closeAllConnections();
      }),
  };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const files = await resources();
  await standalone(files);
  const app = await dashboard(
    "127.0.0.1",
    Number(process.argv[2] ?? 4174),
    files,
  );
  console.log(app.url.replace("127.0.0.1", "localhost"));
}
