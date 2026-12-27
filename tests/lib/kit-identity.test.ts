import "../fixtures/emptyKitReviews";
import { afterEach, expect, it, vi } from "vitest";
import { legacyTargets } from "@/lib/kitData/legacy.server";
import { historySources } from "@/lib/knowledge/live";
import { refreshCatalog } from "@/lib/knowledge/public-index";

const id = "bandai002316367";
const old = "old000000000001";
const current = { id, updated: "1", legacyId: old, name: "自由高达", brand: "万代", sourceUrl: "https://example.org/1" };
const reply = (items: unknown[]) => Response.json({ items, totalItems: items.length });
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it("只按明确的旧编号解析，真实主键优先，重复登记不自动合并", async () => {
  vi.stubEnv("LEMO_PB_SERVER_URL", "http://pb");
  const fetcher = vi.fn()
    .mockResolvedValueOnce(reply([current]))
    .mockResolvedValueOnce(reply([current, { id: old, updated: "1" }]))
    .mockResolvedValueOnce(reply([current, { ...current, id: "c".repeat(15) }, { ...current, id: "d".repeat(15) }]));
  vi.stubGlobal("fetch", fetcher);
  const signal = new AbortController().signal;
  expect((await legacyTargets([old, old], signal)).get(old)).toEqual({ id, updated: "1" });
  const params = new URL(fetcher.mock.calls[0][0]).searchParams;
  expect(params.get("fields")).toBe("id,updated,legacyId");
  expect(params.get("filter")).toBe('(id="' + old + '" || legacyId="' + old + '")');
  expect((await legacyTargets([old], signal)).size).toBe(0);
  expect((await legacyTargets([old], signal)).size).toBe(0);
  expect((await legacyTargets(['" || 1=1'], signal)).size).toBe(0);
  expect(fetcher).toHaveBeenCalledTimes(3);
});

it("长会话的旧号按批复核，保留首尾并共用截止时间", async () => {
  vi.stubEnv("LEMO_PB_SERVER_URL", "http://pb");
  const keys = Array.from({ length: 41 }, (_, i) => "old" + i);
  const fetcher = vi.fn(async (url: string, init: RequestInit) => {
    const filter = new URL(url).searchParams.get("filter")!;
    expect(init.signal).toBe(signal);
    const found = keys.filter(key => filter.includes('legacyId="' + key + '"'));
    expect(found.length).toBeLessThanOrEqual(40);
    return reply(found.map(key => ({ ...current, id: key.padStart(15, "0"), legacyId: key })).sort(
      (a, b) => a.id.localeCompare(b.id)));
  });
  const signal = new AbortController().signal;
  vi.stubGlobal("fetch", fetcher);
  const result = await legacyTargets([...keys, ...keys], signal);
  expect(result.size).toBe(41);
  expect(result.get("old0")?.id).toBe("old0".padStart(15, "0"));
  expect(result.get("old40")?.id).toBe("old40".padStart(15, "0"));
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it("历史引用仅恢复到本轮有来源的同一修订，旧键不重复计数，撤回后不恢复", async () => {
  vi.stubEnv("LEMO_KNOWLEDGE_BACKEND", "public");
  vi.stubEnv("LEMO_PB_SERVER_URL", "http://pb");
  let authorized = true, updated = "1";
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const params = new URL(url).searchParams;
    if (params.get("fields")?.includes("legacyId")) return reply([{ ...current, updated }]);
    expect(params.get("filter")).toContain('sourceUrl != ""');
    return reply(authorized ? [current] : []);
  }));
  const key = "kits/" + old;
  expect((await historySources([key]))(key)).toEqual({
    sourceId: "kits/" + id, title: current.name, href: "/kits/" + id,
  });
  expect((await refreshCatalog()).kits.size).toBe(1);
  updated = "2";
  expect((await historySources([key]))(key)).toBeNull();
  authorized = false;
  updated = "1";
  expect((await historySources([key]))(key)).toBeNull();
});
