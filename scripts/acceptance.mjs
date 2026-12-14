import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

export async function startAcceptanceApp(host = "127.0.0.1", port = 0) {
  const html = await readFile("fixtures/acceptance/index.html");
  const tide = await readFile("fixtures/tide.png");
  let requests = 0;
  const server = createServer((req, res) => {
    requests++;
    if (req.url === "/" || req.url === "/index.html") {
      res
        .writeHead(200, {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "private,max-age=3600",
        })
        .end(html);
      return;
    }
    if (req.url === "/tide.png") {
      res
        .writeHead(200, {
          "Content-Type": "image/png",
          "Cache-Control": "private,max-age=3600",
        })
        .end(tide);
      return;
    }
    res.writeHead(404).end();
  });
  await new Promise((resolve, reject) =>
    server.once("error", reject).listen(port, host, resolve),
  );
  const addr = server.address();
  return {
    port: addr.port,
    get requests() {
      return requests;
    },
    url: `http://${host}:${addr.port}/`,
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
  const app = await startAcceptanceApp("127.0.0.1", Number(process.argv[2] ?? 4175));
  console.log(app.url.replace("127.0.0.1", "localhost"));
}
