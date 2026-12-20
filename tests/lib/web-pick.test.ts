import { afterEach, expect, it, vi } from "vitest";
import { runAgent } from "../../src/lib/agent/orchestrator";
import type { AgentProvider } from "../../src/lib/agent/providers/types";
import { catalogTools } from "../../src/lib/knowledge/catalog-tools";
import { plannedProvider } from "../../src/lib/knowledge/catalog-planner";
import { indexKit } from "../../src/lib/knowledge/public-index";
import { matchWebKit, webPickEnabled } from "../../src/lib/knowledge/web-pick";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const product = { source: 1, brand: "万代", name: "HG 1/144 高达" };
const record = {
  id: "bandai002304000", name: "高达", grade: "HG", scale: "1/144", brand: "万代", updated: "v1",
};
async function chat(name: string, title = "万代 " + name, unavailable = false) {
  vi.stubEnv("LEMO_WEB_SEARCH_URL", "https://search.test/query");
  vi.stubEnv("LEMO_PB_SERVER_URL", "http://pb.test");
  const api = vi.fn(async (url: string) => {
    if (url.startsWith("https://search.test")) {
      return Response.json({ results: [{ title, url: "https://example.org/item" }] });
    }
    if (unavailable) throw Error("offline");
    return Response.json({ items: [record], totalItems: 1 });
  });
  vi.stubGlobal("fetch", api);
  const signal = new AbortController().signal;
  const session = catalogTools(signal);
  const replies = [
    { action: "web_pick", args: { query: "万代 入门拼装" } },
    { ...product, name },
    { action: "chat", reply: "再说说偏好吧" },
  ];
  const model: AgentProvider = {
    async *complete() {
      yield { kind: "text", text: JSON.stringify(replies.shift()) };
      yield { kind: "usage", input: 20, output: 10 };
      yield { kind: "finish" };
    },
  };
  const events = runAgent({
    signal, provider: plannedProvider(model, session), publicTools: session.tools,
    messages: [{ role: "user", content: "推荐一款适合我的拼装模型" }],
  });
  let text = "";
  let input = 0;
  for await (const event of events) {
    if (event.type === "text_delta") text += event.text;
    if (event.type === "usage") input = event.input;
  }
  expect(new URL(api.mock.calls[0][0]).searchParams.get("q")).toBe("万代 入门拼装");
  return { session, text, input };
}

it("模型生成搜索词并选出同版全称，引用真实站内档案，累计两次用量", async () => {
  const { session, text, input } = await chat(product.name);
  expect(text).toBe("万代 HG 1/144 高达 [S1]");
  expect(input).toBe(40);
  expect(session.pick).toBe("S1");
  expect(session.citations).toMatchObject([{ marker: "S1", href: "/kits/" + record.id }]);
});
it("不同版别只回全称，不借用普通版引用", async () => {
  const { session, text } = await chat(product.name + " 限定版");
  expect(text).toBe("万代 HG 1/144 高达 限定版");
  expect(session.citations).toEqual([]);
});
it("网页没有这个名字时放弃提名，回到原规划", async () => {
  const { session, text } = await chat(product.name, "万代 扎古");
  expect(text).toContain("再说说偏好吧");
  expect(session.citations).toEqual([]);
});
it("模型库故障与未命中分开处理", async () => {
  const { text } = await chat(product.name, undefined, true);
  expect(text).toContain("没能核对");
});
it("重名、待核和不同厂牌均不发卡", () => {
  const kit = indexKit(record);
  expect(matchWebKit(product, [kit, { ...kit, id: "other" }])).toBeUndefined();
  expect(matchWebKit(product, [{ ...kit, pendingVerification: true }])).toBeUndefined();
  expect(matchWebKit(product, [{ ...kit, brand: "寿屋" }])).toBeUndefined();
});
it("搜索未接入或显式关闭时保留原流程", () => {
  vi.stubEnv("LEMO_WEB_SEARCH_URL", "");
  vi.stubEnv("LEMO_WEB_SEARCH_PROVIDER", "");
  expect(webPickEnabled()).toBe(false);
  vi.stubEnv("LEMO_WEB_SEARCH_PROVIDER", "deepseek");
  vi.stubEnv("LEMO_AGENT_WEB_PICK", "0");
  expect(webPickEnabled()).toBe(false);
});

it("网页中紧随名称的限定版不能被截掉后引到普通版", async () => {
  const { session, text } = await chat(product.name, "万代 HG 1/144 高达（限定版）");
  expect(text).toContain("再说说偏好吧");
  expect(session.citations).toEqual([]);
});
