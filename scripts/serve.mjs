// Minimal static server for the built preview (supports video seeking). usage: node scripts/serve.mjs [port]
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
const root = path.resolve("dist"), port = +(process.argv[2] ?? 4173);
const types = { ".html": "text/html; charset=utf-8", ".mp4": "video/mp4", ".jpg": "image/jpeg", ".json": "application/json" };
http.createServer((req, res) => {
  const file = path.join(root, decodeURIComponent(req.url.split("?")[0]).replace(/\/$/, "/index.html"));
  if (!file.startsWith(root) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); return res.end(); }
  const size = fs.statSync(file).size, type = types[path.extname(file)] ?? "application/octet-stream";
  const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range ?? "");
  const a = m ? +m[1] : 0, b = m && m[2] ? +m[2] : size - 1;
  res.writeHead(m ? 206 : 200, { "Content-Type": type, "Content-Length": b - a + 1, "Accept-Ranges": "bytes", ...(m ? { "Content-Range": `bytes ${a}-${b}/${size}` } : {}) });
  fs.createReadStream(file, { start: a, end: b }).pipe(res);
}).listen(port, () => console.log(`http://localhost:${port}`));
