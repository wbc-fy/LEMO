import { existsSync, readFileSync, readdirSync } from "node:fs";
import { resolve, sep } from "node:path";
import { expect, it } from "vitest";

// 只核对项目地图的仓库内入口，不联网，也不把业务分组和目录数量写死在测试中。
const map = readFileSync("docs/MODULES.md", "utf8");
const links = [...map.matchAll(/\]\(([^)\s#]+)(?:#[^)]*)?\)/g)]
  .map(match => match[1])
  .filter(path => !/^[a-z]+:/i.test(path))
  .map(path => resolve("docs", decodeURIComponent(path)));

it("项目地图指向的代码、部署说明和验收用例应当存在", () => {
  expect(links.filter(path => !existsSync(path))).toEqual([]);
});

it("首页问题能跳转到对应的业务章节", () => {
  const headings = new Set([...map.matchAll(/^## (.+)$/gm)].map(match => match[1].trim().toLowerCase().replace(/ +/g, "-")));
  const anchors = [...map.matchAll(/\]\(#([^)]+)\)/g)].map(match => decodeURIComponent(match[1]));
  expect(anchors.length).toBeGreaterThan(0);
  expect(anchors.filter(anchor => !headings.has(anchor))).toEqual([]);
});

it.each(["src/features", "src/lib/api"])("项目地图覆盖 %s 的每个业务目录或具体入口", root => {
  const features = readdirSync(root, { withFileTypes: true }).filter(entry => entry.isDirectory());
  const missing = features.filter(entry => {
    const dir = resolve(root, entry.name);
    return !links.some(path => path === dir || path.startsWith(dir + sep));
  });
  expect(missing.map(entry => entry.name)).toEqual([]);
});
