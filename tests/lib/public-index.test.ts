import "../fixtures/emptyKitReviews";
import { afterEach, it, expect, vi } from "vitest";
import { PublicIndex } from "../../src/lib/knowledge/public-index";
import {
  helpFacts,
  retrievePublic,
  historySources,
  searchKits,
} from "../../src/lib/knowledge/live";
import { normalizeClientCitations } from "../../src/lib/knowledge/citation-types";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
const row = (n: number) => ({
  id: String(n).padStart(15, "0"),
  name: "高达" + n,
  brand: "万代",
  grade: "HG",
  scale: "1/144",
  updated: "1",
});
function mock(rows: ReturnType<typeof row>[]) {
  const api = vi.fn(async (input: string) => {
    const u = new URL(input);
    const filter = u.searchParams.get("filter")!;
    const items = rows
      .filter((r) => !filter.includes("id=") || filter.includes(r.id))
      .map((r) =>
        u.searchParams.get("fields") === "id,updated"
          ? { id: r.id, updated: r.updated }
          : r,
      );
    return Response.json({ items, totalItems: items.length });
  });
  vi.stubGlobal("fetch", api);
  return api;
}

it("按版本增量更新，未变记录复用，下架删除，失败不污染已验证快照", async () => {
  const rows = [row(1), row(2), row(3)];
  const api = mock(rows);
  const index = new PublicIndex("http://pb");
  const [a, b] = await Promise.all([index.refresh(), index.refresh()]);
  expect(a).toBe(b);
  expect(api).toHaveBeenCalledTimes(1);
  expect((await index.refresh()).changed).toBe(0);
  rows.splice(1, 2, { ...row(2), name: "新档案", updated: "2" }, row(4));
  const next = await index.refresh();
  expect(next.changed).toBe(2);
  expect(next.removed).toBe(1);
  expect(next.kits.get(row(1).id)).toBe(a.kits.get(row(1).id));
  expect(next.kits.get(row(2).id)?.name).toBe("新档案");
  expect(next.kits.has(row(3).id)).toBe(false);
  expect(api.mock.calls.at(-1)?.[0]).not.toContain(row(1).id);
  rows[1] = { ...row(2), updated: "3", brand: "" };
  await expect(index.refresh()).rejects.toThrow();
  expect(next.kits.get(row(2).id)?.name).toBe("新档案");
  rows.length = 0;
  expect((await index.refresh()).kits.size).toBe(0);
});

it("用截图原话查询公开统计、品牌推荐、真实链接和历史撤权", async () => {
  const rows = [row(1), { ...row(2), brand: "寿屋" }];
  mock(rows);
  vi.stubEnv("LEMO_KNOWLEDGE_BACKEND", "public");
  vi.stubEnv("LEMO_PB_SERVER_URL", "http://pb");
  const count = await retrievePublic("现在站内有多少模型");
  expect(count.items[0].excerpt).toContain("2 条");
  const rec = await retrievePublic("推荐万代的模型");
  expect(rec.items.map((i) => i.href)).toEqual(["/kits", "/kits/" + row(1).id]);
  expect(normalizeClientCitations(rec.items)).toHaveLength(2);
  const id = rec.items[1].sourceId;
  expect((await historySources([id]))(id)?.title).toBe("高达1");
  rows.shift();
  expect((await historySources([id]))(id)).toBeNull();
  expect(searchKits("RG 1/100 2101510", [])).toEqual([]);
});

it("帮助文档保留授权摘要，截断计算与上传规则分开", async () => {
  expect(helpFacts().length).toBeGreaterThan(20);
  const result = await retrievePublic("发布笔记最多几张图片");
  expect(result.items[0].excerpt).toContain("9 张图片");
});
