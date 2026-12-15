// 在仓库中运行 node experiments/cabinet-layout/serve.mjs。只提供编辑器，不开放目录访问。
import { createServer } from "node:http";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(path, import.meta.url));
const pictures = [
  "cabinet/comet",
  "cabinet/samurai",
  "cabinet/gt",
  "cabinet/blue",
  "toolbox/lm01-preview",
].map((name) => "data:image/webp;base64," + read("../../public/" + name + ".webp").toString("base64"));

function page() {
  return read("index.html")
    .toString()
    .replace("/* 样式 */", () => read("layout.css").toString())
    .replace("/* 编辑器 */", () => "const pictures=" + JSON.stringify(pictures) + ";\n" + read("editor.js"));
}

createServer((req, res) => {
  if (req.url !== "/" && req.url !== "/offline.html") return res.writeHead(404).end();
  if (req.url === "/offline.html")
    res.setHeader("Content-Disposition", "attachment; filename=cabinet-layout.html");
  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
  res.end(page());
}).listen(3348, "127.0.0.1", () => console.log("http://127.0.0.1:3348/"));
