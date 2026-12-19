import { afterEach, expect, it, vi } from "vitest";
import {
  extractIntent,
  intentSearchArgs,
  searchWeb,
  tagFirstEnabled,
  type AgentIntent,
} from "../../src/lib/knowledge/tag-first";
import type { AgentProvider } from "../../src/lib/agent/providers/types";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const signal = () => new AbortController().signal;

it("没有配置搜索服务时不发请求，tag-first 开关默认关闭", async () => {
  const fetchSpy = vi.fn();
  vi.stubGlobal("fetch", fetchSpy);
  expect(await searchWeb("国产军事风机甲", signal())).toEqual([]);
  expect(fetchSpy).not.toHaveBeenCalled();
  expect(tagFirstEnabled({})).toBe(false);
  expect(tagFirstEnabled({ LEMO_AGENT_TAG_FIRST: "1" })).toBe(true);
});

it("Serper：解析 organic、去 HTML、按 url 去重", async () => {
  const fetchSpy = vi.fn(async () =>
    Response.json({
      organic: [
        { title: "锋狼 <b>评测</b>", link: "https://a.test/1", snippet: "<p>军事风</p>" },
        { title: "重复", link: "https://a.test/1", snippet: "重复" },
        { title: "希露德", link: "https://b.test/2", snippet: "1/144 可动" },
      ],
    }),
  );
  vi.stubGlobal("fetch", fetchSpy);
  const rows = await searchWeb("锋狼", signal(), {
    LEMO_WEB_SEARCH_PROVIDER: "serper",
    LEMO_WEB_SEARCH_URL: "https://google.serper.dev/search",
    LEMO_WEB_SEARCH_KEY: "k",
  });
  expect(rows).toEqual([
    { title: "锋狼 评测", url: "https://a.test/1", snippet: "军事风" },
    { title: "希露德", url: "https://b.test/2", snippet: "1/144 可动" },
  ]);
  const init = (fetchSpy.mock.calls[0] as unknown as [string, RequestInit])[1];
  expect((init.headers as Record<string, string>)["X-API-KEY"]).toBe("k");
});

it("Tavily 与通用 JSON 都能解析，非 https 地址直接拒绝", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      Response.json({ results: [{ title: "T", url: "https://t.test", content: "军事" }] }),
    ),
  );
  expect(
    await searchWeb("q", signal(), {
      LEMO_WEB_SEARCH_PROVIDER: "tavily",
      LEMO_WEB_SEARCH_URL: "https://api.tavily.com/search",
      LEMO_WEB_SEARCH_KEY: "k",
    }),
  ).toEqual([{ title: "T", url: "https://t.test", snippet: "军事" }]);

  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      Response.json({ results: [{ name: "G", href: "https://g.test", description: "军武" }] }),
    ),
  );
  expect(
    await searchWeb("q", signal(), {
      LEMO_WEB_SEARCH_PROVIDER: "generic",
      LEMO_WEB_SEARCH_URL: "https://s.test/search",
    }),
  ).toEqual([{ title: "G", url: "https://g.test", snippet: "军武" }]);

  const fetchSpy = vi.fn();
  vi.stubGlobal("fetch", fetchSpy);
  expect(
    await searchWeb("q", signal(), {
      LEMO_WEB_SEARCH_URL: "http://s.test/search",
    }),
  ).toEqual([]);
  expect(fetchSpy).not.toHaveBeenCalled();
});

it("模型标签：归一字段、过滤品牌名和泛词、非法 JSON 返回 null", async () => {
  const provider = {
    async *complete() {
      yield {
        kind: "text",
        text: JSON.stringify({
          category: ["机甲"],
          origin: "国内",
          productType: ["拼装", "成品"],
          scalePreferred: ["1/144", "1/18"],
          styleMust: ["军事"],
          playPreferred: ["可动", "耐把玩"],
          exclude: ["积木"],
          candidateNames: ["突击型锋狼", "万代", "机甲", "希露德 驭空型", "突击型锋狼"],
          searchTerms: ["国产 军事 机甲"],
          gap: "1/144 军事拼装少",
          notes: "小比例按 1/144 至 1/18 理解",
        }),
      };
    },
  } as unknown as AgentProvider;

  const intent = await extractIntent(provider, "国产军事风小比例机甲", signal());
  expect(intent).toMatchObject({
    origin: "国内",
    productType: ["拼装", "成品"],
    scalePreferred: ["1/144", "1/18"],
    styleMust: ["军事"],
    candidateNames: ["突击型锋狼", "希露德 驭空型"],
    web: false,
  });

  const broken = {
    async *complete() {
      yield { kind: "text", text: "不是 JSON" };
    },
  } as unknown as AgentProvider;
  expect(await extractIntent(broken, "q", signal())).toBeNull();
});

it("候选名映射成 search_models 参数，缺名时返回 null", () => {
  const base: AgentIntent = {
    category: ["机甲"],
    origin: "国内",
    productType: ["拼装"],
    scalePreferred: ["1/144"],
    styleMust: ["军事"],
    playPreferred: ["可动"],
    exclude: [],
    candidateNames: ["突击型锋狼", "希露德 驭空型"],
    searchTerms: [],
    web: true,
  };
  expect(intentSearchArgs(base)).toEqual({
    groups: [
      { any: ["突击型锋狼", "希露德 驭空型"], origin: "国内", productType: "拼装" },
    ],
  });
  expect(
    intentSearchArgs({ ...base, origin: "不限", productType: ["拼装", "成品"] }),
  ).toEqual({ groups: [{ any: ["突击型锋狼", "希露德 驭空型"] }] });
  expect(intentSearchArgs({ ...base, candidateNames: [] })).toBeNull();
});
