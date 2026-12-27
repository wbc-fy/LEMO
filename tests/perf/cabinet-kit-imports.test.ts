import { readdirSync } from "node:fs";
import { relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { SRC, walk } from "./import-graph";

const cabinet = "features/cabinet/";
const kits = "features/kits/";

describe("展柜与资料库的静态依赖", () => {
  it("展柜模块不经由子组件反向引入自身", () => {
    const entries = readdirSync(resolve(SRC, cabinet))
      .filter((name) => /\.tsx?$/.test(name))
      .map((name) => cabinet + name);
    const { edges } = walk(entries);
    const done = new Set<string>();
    const path: string[] = [];
    function visit(file: string) {
      if (done.has(file)) return;
      const start = path.indexOf(file);
      if (start !== -1) {
        const cycle = [...path.slice(start), file];
        throw new Error(cycle.map((item) => relative(SRC, item)).join(" → "));
      }
      path.push(file);
      for (const dep of edges.get(file) ?? []) visit(dep);
      path.pop();
      done.add(file);
    }
    for (const entry of entries) visit(resolve(SRC, entry));
  });

  it.each(["AddItemSheet", "OfflineEditor"])("%s 不加载日志界面和同步代码", (entry) => {
    const { files } = walk([cabinet + entry + ".tsx"]);
    for (const module of ["Journal.tsx", "useJournal.ts", "useCloudJournal.ts"]) {
      expect(files).not.toContain(resolve(SRC, cabinet, module));
    }
  });

  it.each(["Library", "KitDetail", "WatchList", "KitCard"])("%s 不加载采集核验表、绑定面板或其他页面", (entry) => {
    const { files } = walk([kits + entry + ".tsx"]);
    const forbidden = [
      "lib/modelSync.ts",
      "lib/reviewedEditions.mjs",
      "features/modparts/KitSelector.tsx",
      cabinet + "CabinetKitPicker.tsx",
      cabinet + "AddItemSheet.tsx",
      ...["Library", "KitDetail", "WatchList"].filter((name) => name !== entry).map((name) => kits + name + ".tsx"),
    ];
    const hits = forbidden.filter((file) => files.has(resolve(SRC, file)));
    expect(hits).toEqual([]);
  });
});
