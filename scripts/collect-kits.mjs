// 仅读取摩动核两页公开目录中的品番与名称，结果待运营复核。
import { writeFileSync } from "node:fs";

const products = new Map();
for (const [prefix, productType] of [["MNP","拼装"],["MNQ","成品"]]) {
  const sourceUrl = "https://www.mdhtoy.com/" + prefix + ".html";
  const response = await fetch(sourceUrl, { signal: AbortSignal.timeout(15000), redirect:"error" });
  if (!response.ok) throw new Error(sourceUrl + " " + response.status);
  const html = await response.text();
  const before = products.size;
  for (const [,productNo,title] of html.matchAll(/<p>\s*(MN[PQ]-XH\d+[A-Z]*)\s*[|-]\s*([^<>]+?)\s*<\/p>/g)) {
    if (!productNo.startsWith(prefix) || title.includes("敬请期待")) continue;
    const name = productNo + " " + title.replaceAll("-", " ");
    if (products.has(productNo) && products.get(productNo).name !== name) throw new Error("品番冲突 " + productNo);
    products.set(productNo, {name,brand:"摩动核",productNo,productType,grade:"other",aliases:"星甲魂将传 MOTOR NUCLEAR",sourceUrl});
  }
  if (before === products.size) throw new Error("未识别到商品，请检查目录结构 " + sourceUrl);
}
const rows = [...products.values()];
for (let i = 0; i < rows.length; i += 100) {
  const file = "kit-review-" + (1 + i / 100) + ".json";
  writeFileSync(file, JSON.stringify(rows.slice(i, i + 100),null,2), {flag:"wx"});
  console.log(file, rows.slice(i,i+100).length);
}
