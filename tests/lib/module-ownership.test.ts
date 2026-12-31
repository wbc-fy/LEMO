// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { productScope } from "../../scripts/lib/product-scope.mjs";

const files = (dir:string) => readdirSync(dir,{recursive:true,encoding:"utf8"})
  .filter(file => /\.tsx?$/.test(file)).map(file => dir+"/"+file.replaceAll("\\","/"));
const source = (file:string) => readFileSync(file,"utf8");

it("小乐服务不反向加载网页，管理面板只通过实名导出接入宿主", () => {
  for (const file of [...files("services/ai"), ...files("apps/admin")]) {
    const text = source(file);
    if (file.startsWith("apps/admin/host/")) {
      expect(text,file).not.toMatch(/export\s+\*|["']@\/lib\/api["']/);
    } else {
      expect(text,file).not.toMatch(/["'](?:@\/|(?:\.\.\/)+src\/)/);
    }
    expect(productScope([file]).unknown,file).toEqual([]);
  }
});

it("原工具、引用与网页入口仍指向服务的同一实现", async () => {
  expect((await import("@/lib/tools/scale")).calculateScale).toBe((await import("../../services/ai/tools/scale")).calculateScale);
  expect((await import("@/lib/knowledge/citation-types")).citationMarkerNumber)
    .toBe((await import("../../services/ai/knowledge/citation-types")).citationMarkerNumber);
});
