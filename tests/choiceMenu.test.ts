import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

it("全站单选菜单使用站内控件，禁止原生下拉框", () => {
  const pages = readdirSync("src", { recursive:true, encoding:"utf8" })
    .filter(file => file.endsWith(".tsx"));
  expect(pages.length).toBeGreaterThan(0);
  expect(pages.filter(file => /<select\b/.test(readFileSync(join("src",file),"utf8")))).toEqual([]);
});
