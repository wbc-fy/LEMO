import { afterEach, expect, it, vi } from "vitest";
import { rerank } from "../../src/lib/knowledge/rerank";
import type { Kit } from "../../src/lib/knowledge/public-index";

const rows = [2, 1, 1, 1, 2].map((coverage, i) => ({
  coverage,
  kit: {
    id: String(i),
    name: "机甲" + i,
    visual: "金色",
    sourceUrl: "private-url",
    pictureVectors: [],
  } as unknown as Kit,
}));
const run = (signal = new AbortController().signal) =>
  rerank(rows, "金色机甲", signal);
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
function setup(scores: unknown, model = "bge-v2-m3-int8") {
  vi.stubEnv("LEMO_RERANK_PORT", "18654");
  const request = vi.fn(async () => Response.json({ model, scores }));
  vi.stubGlobal("fetch", request);
  return request;
}
it("精排只改变原候选次序，保留强证据，向量和地址不出站", async () => {
  const request = setup([0, 1, 2, 3, 9]);
  const result = await run();
  expect(result[0]).toBe(rows[0]);
  expect(result[1]).toBe(rows[4]);
  setup([0, 1, 2, 10, 9]);
  expect(await run()).toEqual(rows);
  expect(new Set(result)).toEqual(new Set(rows));
  expect(request).toHaveBeenCalledWith(
    "http://127.0.0.1:18654/rank",
    expect.objectContaining({
      body: JSON.stringify({
        query: "金色机甲",
        docs: rows.map((r) => r.kit.name + "，金色"),
      }),
      redirect: "error",
    }),
  );
});
it("未启用、无效端口、服务不可用与模型错版返回原序", async () => {
  const req = setup([]);
  vi.stubEnv("LEMO_RERANK_PORT", "123/foo");
  expect(await run()).toBe(rows);
  expect(req).not.toHaveBeenCalled();
  vi.stubEnv("LEMO_RERANK_PORT", "18654");
  expect(await run()).toBe(rows);
  req.mockRejectedValueOnce(new Error("timeout"));
  expect(await run()).toBe(rows);
  req.mockResolvedValueOnce(new Response(null, { status: 503 }));
  expect(await run()).toBe(rows);
  setup([1, 2, 3, 4, 5], "wrong");
  expect(await run()).toBe(rows);
  setup([1, 2, 3, "4", 5]);
  expect(await run()).toBe(rows);
});
it("取消对话不再发起推理", async () => {
  const req = setup([]);
  await expect(run(AbortSignal.abort())).rejects.toMatchObject({
    name: "AbortError",
  });
  expect(req).not.toHaveBeenCalled();
});
