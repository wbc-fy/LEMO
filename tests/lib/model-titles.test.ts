import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import ts from "typescript";
import { expect, it } from "vitest";
import { withKitTitle, matchesTitle, type KitTitles } from "@/lib/kitTitles";
import * as shared from "../../packages/model-library/kitTitles";
import { productScope } from "../../scripts/lib/product-scope.mjs";
import { SRC, walk } from "../perf/import-graph";

it("两站的列表、搜索和索引经旧入口消费同一份标题逻辑", () => {
  expect(withKitTitle).toBe(shared.withKitTitle);
  expect(matchesTitle).toBe(shared.matchesTitle);
  for (const entry of ["features/kits/libraryRows.ts", "lib/api/kits/search.ts", "lib/kitIndex.server.ts"]) {
    expect(walk([entry]).files.has(resolve(SRC, "lib/kitTitles.ts"))).toBe(true);
  }
  const path = "packages/model-library/kitTitles.ts";
  const body = readFileSync(resolve(SRC, "..", path), "utf8");
  expect(ts.preProcessFile(body, true, true).importedFiles).toEqual([]);
  expect(productScope([path]).targets).toEqual(["web-cn", "web-global", "android-cn", "pwa-cn", "android-global"]);
});

it("编号、原名、品牌、来源都一致才补译，保留档案其他字段和原对象", () => {
  const kit = { id: "one", name: "Z 01", brand: "A", sourceUrl: "source", localizedName: "旧名", extra: 42 };
  const titles: KitTitles = { one: { ...kit, title: "零号机" } };
  const changed = withKitTitle(kit, titles);
  expect(changed).toEqual({ ...kit, localizedName: "零号机" });
  expect(changed.extra).toBe(42);
  expect(kit.localizedName).toBe("旧名");
  for (const field of ["id", "name", "brand", "sourceUrl"]) {
    const stale = { ...kit, [field]: "different" };
    expect(withKitTitle(stale, titles)).toBe(stale);
  }
  expect(matchesTitle("Z 零号 01", titles)).toBe(true);
  expect(matchesTitle("Z 01", titles)).toBe(false);
  expect(matchesTitle("其他", titles)).toBe(false);
});
