import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { initialReleases, releaseKey } from "@/lib/kitReleases";
import { productTags } from "@/lib/collectionTags";
import { resolveProduct } from "@/lib/releaseProduct";
import { GET } from "@/app/api/kit-releases/resolve/route";
import type { Kit } from "@/lib/types";

const fixture = JSON.parse(readFileSync("mobile/android/app/src/testDebug/resources/cabinet-contract.json","utf8"));
const {key, product} = fixture.release;
const release = initialReleases.find(r => releaseKey(r) === key)!;
const kit = { name:release.name, brand:release.brand, jan:release.jan, id:product.kitId } as Kit;
const index = vi.hoisted(() => vi.fn());
vi.mock("@/lib/kitIndex.server", () => ({kitIndex:index}));

it("两个安装包使用网页日历同一份目录，不能按名称或异站标识绑定", () => {
  expect(new Set(initialReleases.map(r => r.jan)).size).toBe(initialReleases.length);
  expect(initialReleases.length).toBeGreaterThan(0);
  expect(readFileSync("mobile/android/shared/catalog.gradle","utf8")).toContain("src/lib/kitReleaseSeed.json");
  for (const app of ["app","pocket"]) {
    expect(readFileSync("mobile/android/"+app+"/build.gradle","utf8")).toContain("shared/catalog.gradle");
  }
  expect(productTags(kit)).toMatchObject(product);
  expect(resolveProduct(release,[{kit},{kit}])).toBeNull();
  for (const wrong of [{brand:"寿屋"},{jan:""},{id:"kit:"+kit.id}])
    expect(resolveProduct(release,[{kit:{...kit,...wrong}}])).toBeNull();
});

it("原生按公开发行键取得 Web 的型号和产品线，不存在与服务失败分开处理", async () => {
  const get = (id:string) => GET(new Request("https://example.invalid/api/kit-releases/resolve?key="+id));
  expect((await get("invalid")).status).toBe(400);
  expect((await (await get("koto-0000000000000")).json()).product).toBeNull();
  expect(index).not.toHaveBeenCalled();
  index.mockResolvedValueOnce({entries:[{kit}]});
  expect(await (await get(key)).json()).toEqual(fixture.release);
  index.mockRejectedValueOnce(Error());
  expect((await get(key)).status).toBe(503);
});
