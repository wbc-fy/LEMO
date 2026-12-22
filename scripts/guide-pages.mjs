// 仅从标准输入接收核实过的导购详情链接。逐条返回，不跟随推广跳转。
import { readFileSync } from "node:fs";
import { accessCheck, download, parseGuide } from "./lib/kit-guides.mjs";
import { blocked } from "./lib/kit-market.mjs";

const check = accessCheck();
const rows = JSON.parse(readFileSync(0, "utf8"));
if (!Array.isArray(rows) || !rows.length || rows.length > 300) throw Error("清单数量不正确");
let stopped;
for (const row of rows) {
  let result;
  try {
    const url = row.url;
    if (!/^https:\/\/tao\.hooos\.com\/goods_[\w-]{1,160}\.html$/.test(url)) throw Error("链接不合规");
    const reason = stopped || await check(url);
    if (reason) result = {reason};
    else {
      const html = await download(url, 3_000_000);
      stopped = blocked(url, html);
      result = stopped ? {reason:stopped} : parseGuide(null, html, row);
    }
  } catch (error) {
    if (/^HTTP (403|429)/.test(error.message)) stopped = "访问受限";
    result = {reason: stopped || "页面读取失败"};
  }
  console.log(JSON.stringify({url:row.url, observed:Date.now(), ...result}));
}
