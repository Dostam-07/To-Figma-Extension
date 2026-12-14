import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

export function serve(port = 0) {
  return new Promise((resolve, reject) => {
    const server = createServer(async (req, res) => {
      const img = req.url === "/tide.png";
      if (!img && req.url !== "/") {
        res.writeHead(404).end();
        return;
      }
      res.setHeader(
        "Content-Type",
        img ? "image/png" : "text/html; charset=utf-8",
      );
      try {
        res.end(await readFile("fixtures/" + (img ? "tide.png" : "card.html")));
      } catch {
        res.writeHead(500).end();
      }
    });
    server.on("error", reject);
    server.listen(port, "127.0.0.1", () =>
      resolve({
        server,
        url: "http://127.0.0.1:" + server.address().port + "/",
      }),
    );
  });
}
if (import.meta.url === pathToFileURL(process.argv[1]).href)
  console.log((await serve(4173)).url);