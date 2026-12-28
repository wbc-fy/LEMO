import { afterEach, expect, it, vi } from "vitest";
import { catalogVersion, hash, readMaster } from "@/lib/kitData/master.server";
import { indexKit } from "@/lib/kitData/search.server";
import { fields } from "@/lib/kitMatching";
import { PublicIndex } from "@/lib/knowledge/public-index";

const row = {
  id: "cnmodel00000036", name: "测试机体", brand: "甲", version: "普通版", grade: "HG",
  productNo: "AB-1", machineCode: "X01", englishName: "Original", aliases: "飞鹰",
  sourceUrl: "https://example.org/kit", jan: "4902778120504", janUrl: "https://example.org/code",
  updated: "1", priceJpy: "1600",
};
afterEach(() => vi.unstubAllGlobals());

it("主档按用途投影，匿名读取只取各自需要的字段，增量刷新只取标识和修订", async () => {
  const fetcher = vi.fn(async (_url: string, _init: RequestInit) =>
    Response.json({ items: [row], totalItems: 1 }));
  vi.stubGlobal("fetch", fetcher);
  const signal = new AbortController().signal;
  await readMaster("http://pb", "site", signal);
  await readMaster("http://pb", "knowledge", signal, [row.id]);
  await readMaster("http://pb", "knowledge", signal, "revisions");
  const [site, knowledge, revisions] = fetcher.mock.calls.map(([url, init]) => {
    expect(init).toEqual({ cache: "no-store", redirect: "error", signal });
    return new URL(url).searchParams;
  });
  expect(site.get("filter")).toBe("");
  expect(site.get("fields")!.split(",")).toEqual(expect.arrayContaining([...fields, "photo", "janUrl", "priceJpy"]));
  expect(knowledge.get("fields")).not.toContain("photo");
  expect(knowledge.get("filter")).toBe('sourceUrl != "" && (id="' + row.id + '")');
  expect(revisions.get("filter")).toBe('sourceUrl != ""');
  expect(revisions.get("fields")).toBe("id,updated");
  for (const ids of [[], ['bad"'], Array(51).fill(row.id)]) {
    expect(() => readMaster("http://pb", "site", signal, ids)).toThrow();
  }
  expect(fetcher).toHaveBeenCalledTimes(3);
});

it("增量目录兼容数字修订，拒绝无效修订", async () => {
  const signal = new AbortController().signal;
  const response = (updated: unknown) => Response.json({ items: [{ ...row, updated }], totalItems: 1 });
  vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(response(1)).mockResolvedValueOnce(response({})));
  expect((await readMaster("http://pb", "site", signal))[0].updated).toBe("1");
  await expect(readMaster("http://pb", "site", signal)).rejects.toThrow("目录标识无效");
});

it("同机体、同一来源的不同包装仍是独立主键，搜索词、发行版本和图库签名各自生效", () => {
  const first = indexKit(Object.freeze({ ...row }));
  const second = indexKit({ ...row, id: "cnmodel00000037", version: "豪华版" });
  expect(first.id).not.toBe(second.id);
  expect(first.machineCode).toBe(second.machineCode);
  expect(first.sourceUrl).toBe(second.sourceUrl);
  expect(first.search).toContain("飞鹰");
  expect(first.name).toBe(row.name);
  expect(first.priceJpy).toBe(1600);
  const identity = [row.id, row.name, row.brand, row.productNo];
  expect(first.identityHash).toBe(hash(JSON.stringify(identity)));
  expect(first.tagEdition).toBe(hash(JSON.stringify([...identity, row.version])));
  const corrected = { ...row, aliases: "新别名", updated: "2", priceJpy: "1800" };
  expect(indexKit(corrected).tagEdition).toBe(first.tagEdition);
  expect(indexKit(corrected).search).not.toContain("飞鹰");
  expect(catalogVersion([corrected])).not.toBe(catalogVersion([row]));
  expect(indexKit({ ...row, version: "再版" }).tagEdition).not.toBe(first.tagEdition);
});

it("检索批次缺行、重号或刷新期间换版时拒绝替换已发布索引", async () => {
  const response = (items: unknown[], totalItems = items.length) => Response.json({ items, totalItems });
  const fetcher = vi.fn()
    .mockResolvedValueOnce(response([row]))
    .mockResolvedValueOnce(response([row], 2)).mockResolvedValueOnce(response([], 2))
    .mockResolvedValueOnce(response([row, row]))
    .mockResolvedValueOnce(response([{ id: row.id, updated: "2" }]))
    .mockResolvedValueOnce(response([{ ...row, updated: "3" }]))
    .mockResolvedValueOnce(response([row]));
  vi.stubGlobal("fetch", fetcher);
  const index = new PublicIndex("http://pb");
  const old = await index.refresh();
  await expect(index.refresh()).rejects.toThrow("不完整");
  await expect(index.refresh()).rejects.toThrow("标识无效");
  await expect(index.refresh()).rejects.toThrow("同步过程中变化");
  const current = await index.refresh();
  expect(current.kits.get(row.id)).toBe(old.kits.get(row.id));
  expect(current.changed).toBe(0);
});
