import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ProductGallery from "@/features/kits/ProductGallery";
import { createHash } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import { coverForKit, coverSubset } from "@/lib/coverBatch";
import { officialPair, reviewed } from "@/lib/kitOfficials.mjs";
import { localOfficials, parseOfficials, visibleCovers } from "@/lib/kitRights.server";
import { coverKey } from "@/lib/publicKitCovers";
import type { Kit } from "@/lib/types";

// CI 默认模拟站点。这组测试需覆盖正式图库的服务端限制。
vi.mock("@/lib/config", async importOriginal => {
  const config = await importOriginal<typeof import("@/lib/config")>();
  return {...config, apiConfig:{...config.apiConfig, backend:"pocketbase"}};
});
const id = "gallerykit00001";
const page = "https://www.bandaispirits.co.jp/products/search/detail.php?prd_id=123";
const image = "https://bandai-a.akamaihd.net/bc/img/model/b/12_1.jpg";
const row = {id, page, brand:"万代", name:"样品", version:"普通版", productNo:"12", images:[image]};
const file = id + "-0123456789abcdef0123.jpg";
const raw = JSON.stringify({[id]:{...row, site:"测试原署名",file}});
const digest = createHash("sha256").update(raw).digest("hex");
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

it("厂商页和图床必须配对，转载平台、冒名、临时签名和未批准的材料不能入包", () => {
  const signed = {...row,credit:"作者",proof:"私有凭证编号",checked:true,display:true,mark:true};
  expect(() => reviewed([signed])).not.toThrow();
  for (const url of [image+"?token=abc", image.replace("https://","https://x@"),image.replace(".net/",".net.example/"),"https://www.hpoi.net/a.jpg"])
    expect(officialPair(row.brand,page,url)).toBe(false);
  expect(officialPair("模寿",page,image)).toBe(false);
  for (const patch of [{checked:false},{display:false},{mark:false},{proof:""},{credit:""},{images:Array(10).fill(image)}])
    expect(() => reviewed([{...signed,...patch}])).toThrow();
});

it("本地候选与公开许可隔离，固定版本才能加标，列表不泄露审核材料", async ({onTestFinished}) => {
  const dir = await mkdtemp(join(tmpdir(),"lemo-rights-"));
  const file = join(dir,"review.json");
  onTestFinished(() => rm(dir,{recursive:true,force:true}));
  await writeFile(file,JSON.stringify([{...row,proof:"保密"}]));
  vi.stubEnv("LEMO_LOCAL_OFFICIAL_REVIEW",file);
  expect(await localOfficials("example.org","mock")).toEqual({});
  expect(await localOfficials("localhost","pocketbase")).toEqual({});
  expect((await localOfficials("127.0.0.1:13100","mock"))[id]?.mark).toBe("local");
  expect(() => parseOfficials(raw+" ",digest)).toThrow();
  const wrong = raw.replace("www.bandaispirits.co.jp","example.org");
  expect(() => parseOfficials(wrong,createHash("sha256").update(wrong).digest("hex"))).toThrow();
  const published = parseOfficials(raw,digest);
  expect(coverForKit({...row,version:"限定版"} as unknown as Kit,published[id])).toBeUndefined();
  const subset = coverSubset(published,[id]);
  expect(subset[id].mark).toBe("official");
  expect(subset[id].page).toBe(page);
  expect(JSON.stringify(subset)).not.toContain("akamaihd");
});

it("下架期间列表和原图均停供，异常不沿用旧签名，复核后可恢复", async () => {
  const source = parseOfficials(raw,digest);
  const fetcher = vi.fn().mockResolvedValueOnce(Response.json([id])).mockResolvedValueOnce(new Response(null,{status:503}))
    .mockResolvedValueOnce(Response.json([]));
  vi.stubGlobal("fetch",fetcher);
  for (let i=0;i<2;i++) {
    const current = await visibleCovers(source);
    expect(coverSubset(current,[id])).toEqual({});
    expect(coverKey(current,file)).toBeNull();
    expect(coverKey(current,file.replace(".jpg","-thumb.webp"))).toBeNull();
  }
  expect(coverKey(await visibleCovers(source),file)).toBeTruthy();
});

it("仅核准的厂商图库显示右下角平台标识，普通上传沿用原署名", () => {
  const kit = row as unknown as Kit;
  const preview = parseOfficials(raw,digest)[id];
  const html = renderToStaticMarkup(createElement(ProductGallery,{kit,preview}));
  expect(html).toContain("lm-kit-mark");
  expect(html).toContain("测试原署名");
  expect(html).toContain(page);
  expect(html).toContain("kind=kits&amp;target="+id);
  const ordinary = renderToStaticMarkup(createElement(ProductGallery,{kit:{...kit,imageUrl:"/sample.png",photoCredit:"图作者"}}));
  expect(ordinary).not.toContain("lm-kit-mark");
  expect(ordinary).toContain("图作者");
});
