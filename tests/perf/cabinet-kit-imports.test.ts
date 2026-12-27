import { readdirSync } from "node:fs";
import { relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { firstCycle, SRC, walk } from "./import-graph";

const cabinet = "features/cabinet/";
const kits = "features/kits/";

describe("展柜与资料库的静态依赖", () => {
  it("展柜模块不经由子组件反向引入自身", () => {
    const entries = readdirSync(resolve(SRC, cabinet))
      .filter((name) => /\.tsx?$/.test(name))
      .map((name) => cabinet + name);
    const { edges } = walk(entries);
    expect(firstCycle(edges).map(file => relative(SRC, file))).toEqual([]);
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
