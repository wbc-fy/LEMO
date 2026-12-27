import { readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { expect, it } from "vitest";
import { firstCycle, SRC, staticImports, walk } from "./import-graph";

it("全站源码没有静态值导入循环，包含未从首页引用的页面与子目录", () => {
  const entries = readdirSync(SRC, { recursive: true, encoding: "utf8" }).filter(file =>
    /\.[cm]?[jt]sx?$/.test(file) && !/\.d\.[cm]?ts$/.test(file));
  expect(entries).toContain(join("lib", "config.ts"));
  const { edges } = walk(entries);
  expect(firstCycle(edges).map(file => relative(SRC, file))).toEqual([]);
}, 60_000);

it("返回真正的循环路径，共享依赖和类型导入不构成循环", () => {
  const edges = new Map([["a", ["b", "c"]], ["b", ["c"]], ["c", []]]);
  expect(firstCycle(edges)).toEqual([]);
  edges.set("c", ["b"]);
  expect(firstCycle(edges)).toEqual(["b", "c", "b"]);
  expect(firstCycle(new Map([["x", ["x"]]]))).toEqual(["x", "x"]);
  expect(staticImports("x.ts", `
    import type { A } from "./a";
    import { type B } from "./b";
    export { type C } from "./c";
    export * from "./d";
    import "./side-effect";
    import { type E, F } from "./f";
    import("./later");
  `)).toEqual(["./d", "./side-effect", "./f"]);
});
