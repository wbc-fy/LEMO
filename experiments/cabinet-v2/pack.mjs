// 从仓库演示素材生成可直接打开的单文件。输出目录由调用方指定。
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
const read = (name) => readFileSync(new URL(name, import.meta.url), "utf8");
let html = read("index.html").replace(
  /<link rel="stylesheet" href="([^"]+)"\s*\/?>/g,
  (_, path) => "<style>" + read(path) + "</style>",
);
html = html.replace(/<script src="(\w+\.js)"><\/script>/g, (_, file) => {
  const js = read(file).replace(
    /\.\.\/\.\.\/public\/[\w/-]+\.(webp|svg)/g,
    (path, ext) =>
      "data:image/" +
      (ext === "svg" ? "svg+xml" : ext) +
      ";base64," +
      readFileSync(new URL(path, import.meta.url)).toString("base64"),
  );
  return "<script>" + js + "</script>";
});
if (
  html.includes('<link rel="stylesheet"') ||
  html.includes("<script src=") ||
  html.includes("../../public/")
) {
  throw new Error("文件仍有外部依赖，打包中止");
}
if (process.argv[3]) {
  const data = JSON.parse(readFileSync(process.argv[3], "utf8"));
  html = html.replace(
    /(<script id="catalog" type="application\/json">)\s*\[\]\s*<\/script>/,
    (_, open) => open + JSON.stringify(data).replaceAll("<", "\\u003c") + "</script>",
  );
  if (!html.includes(data[0].id)) throw Error("资料库写入失败");
}
writeFileSync(process.argv[2] || fileURLToPath(new URL("../../../展柜2.2精修.html", import.meta.url)), html);
