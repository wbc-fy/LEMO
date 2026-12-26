import { afterEach, expect, it, vi } from "vitest";
import {
  cachedIntent,
  extractIntent,
  intentSearchArgs,
  rememberIntent,
  resetIntentCache,
  searchWeb,
  shouldExtractIntent,
  tagFirstEnabled,
  type AgentIntent,
} from "../../src/lib/knowledge/tag-first";
import { alignTags, buildVocabulary } from "../../src/lib/knowledge/tag-align";
import type { Kit } from "../../src/lib/knowledge/public-index";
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

it("DeepSeek Search：默认地址、key 回落到模型 key、summary 优先", async () => {
  const fetchSpy = vi.fn(async () =>
    Response.json({
      results: [
        {
          title: "锋狼",
          url: "https://a.test",
          snippet: "短摘要",
          summary: "长摘要：国产军事拼装",
          authority: 3,
          rerank_score: 2,
        },
      ],
    }),
  );
  vi.stubGlobal("fetch", fetchSpy);
  const rows = await searchWeb("国产军事机甲", signal(), {
    LEMO_WEB_SEARCH_PROVIDER: "deepseek",
    LEMO_AI_API_KEY: "model-key",
  });
  expect(rows).toEqual([
    { title: "锋狼", url: "https://a.test", snippet: "长摘要：国产军事拼装" },
  ]);
  const [url, init] = fetchSpy.mock.calls[0] as unknown as [string, RequestInit];
  expect(url).toBe("https://api.deepseek.com/v1/tools/search");
  expect((init.headers as Record<string, string>).Authorization).toBe(
    "Bearer model-key",
  );
  expect(JSON.parse(String(init.body))).toMatchObject({
    query: "国产军事机甲",
    count: 6,
    ori_question: "国产军事机甲",
    need_content: false,
  });

  const noKey = vi.fn();
  vi.stubGlobal("fetch", noKey);
  expect(
    await searchWeb("q", signal(), { LEMO_WEB_SEARCH_PROVIDER: "deepseek" }),
  ).toEqual([]);
  expect(noKey).not.toHaveBeenCalled();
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
    tagMap: {},
    web: true,
  };
  expect(intentSearchArgs(base)).toEqual({
    groups: [
      { any: ["突击型锋狼", "希露德 驭空型"], origin: "国内", productType: "拼装" },
      { any: ["军事", "可动", "1/144"], origin: "国内", productType: "拼装" },
    ],
  });
  expect(
    intentSearchArgs({ ...base, origin: "不限", productType: ["拼装", "成品"] }),
  ).toEqual({
    groups: [
      { any: ["突击型锋狼", "希露德 驭空型"] },
      { any: ["军事", "可动", "1/144"] },
    ],
  });
  expect(
    intentSearchArgs({
      ...base,
      candidateNames: [],
      styleMust: [],
      playPreferred: [],
      scalePreferred: [],
      tagMap: {},
    }),
  ).toBeNull();
});

it("库内词表只收风格/玩法，外部标签能对齐到近似标签", () => {
  const kit = {
    visual:
      "多图一致：战斗、重型、机械、白色、长发。单图线索：动态、军绿",
  } as unknown as Kit;
  const vocabulary = buildVocabulary([kit]);
  expect(vocabulary).toEqual(expect.arrayContaining(["军事", "战斗", "重型", "机械"]));
  expect(vocabulary).not.toContain("白色");
  expect(vocabulary).not.toContain("长发");

  const match = alignTags(["军事"], vocabulary)[0];
  expect(match.exact).toBe(true);
  expect(match.terms).toEqual(expect.arrayContaining(["军事", "军武"]));
  expect(alignTags(["军武"], vocabulary)[0].terms).toEqual(
    expect.arrayContaining(["军事"]),
  );
  // 库内没有的词：按字符近似兜底（赛博废土 → 赛博朋克）。
  expect(alignTags(["赛博废土"], vocabulary)[0].terms).toEqual(
    expect.arrayContaining(["赛博朋克"]),
  );
});

it("标签提示词带上库内词表，tagMap 只保留词表里存在的标签", async () => {
  let prompt = "";
  const provider = {
    async *complete(req: { messages: { content: string }[] }) {
      prompt = req.messages.at(-1)!.content;
      yield {
        kind: "text",
        text: JSON.stringify({
          category: ["机甲"],
          origin: "国内",
          productType: ["拼装"],
          scalePreferred: ["1/18"],
          styleMust: ["军事"],
          playPreferred: ["耐把玩"],
          exclude: [],
          candidateNames: ["锋狼"],
          searchTerms: [],
          tagMap: { 军事: ["战斗", "重型", "不存在的标签"], 耐把玩: ["可动"] },
        }),
      };
    },
  } as unknown as AgentProvider;
  const intent = await extractIntent(provider, "国产军事风小比例机甲", signal(), {
    vocabulary: ["战斗", "重型", "可动", "写实"],
  });
  expect(prompt).toContain("战斗");
  expect(intent?.tagMap).toEqual({
    军事: ["战斗", "重型"],
    耐把玩: ["可动"],
  });
});

it("模型没给 tagMap 时，用本地同义/近似对齐兜底", async () => {
  const provider = {
    async *complete() {
      yield {
        kind: "text",
        text: JSON.stringify({
          category: ["机甲"],
          origin: "不限",
          productType: [],
          scalePreferred: [],
          styleMust: ["军事"],
          playPreferred: ["可动"],
          exclude: [],
          candidateNames: [],
          searchTerms: [],
        }),
      };
    },
  } as unknown as AgentProvider;
  const intent = await extractIntent(provider, "军事风机甲", signal(), {
    vocabulary: ["军事", "军武", "战斗", "重型", "可动"],
  });
  expect(intent?.tagMap["军事"]).toEqual(
    expect.arrayContaining(["军事", "军武"]),
  );
  expect(intent?.tagMap["可动"]).toContain("可动");
});

it("追问不重新联网定标签，选款类问题才走 tag-first", () => {
  for (const question of [
    "这款多少钱",
    "这两款比一下",
    "它值得买吗",
    "多少钱",
    "这款怎么样",
    "今天拼模型拼得有点累",
    "在吗",
    "好无聊啊",
  ])
    expect(shouldExtractIntent(question)).toBe(false);
  for (const question of [
    "国产小比例军事风机甲推荐",
    "要机甲，军事风",
    "换一款军事风的",
    "推荐几款适合把玩的国产机甲",
  ])
    expect(shouldExtractIntent(question)).toBe(true);
});

it("标签结果缓存可命中，验证后清空", () => {
  resetIntentCache();
  const intent = {
    category: ["机甲"],
    origin: "国内",
    productType: ["拼装"],
    scalePreferred: ["1/144"],
    styleMust: ["军事"],
    playPreferred: ["可动"],
    exclude: [],
    candidateNames: ["锋狼"],
    searchTerms: [],
    tagMap: {},
    web: true,
  } as AgentIntent;
  expect(cachedIntent("国产军事风机甲")).toBeUndefined();
  rememberIntent("国产军事风机甲", intent);
  expect(cachedIntent(" 国产军事风机甲 ")).toBe(intent);
  resetIntentCache();
  expect(cachedIntent("国产军事风机甲")).toBeUndefined();
});

it("传入已取好的摘要时不再自行联网", async () => {
  const fetchSpy = vi.fn();
  vi.stubGlobal("fetch", fetchSpy);
  const provider = {
    async *complete() {
      yield {
        kind: "text",
        text: JSON.stringify({
          category: ["机甲"],
          origin: "国内",
          productType: ["拼装"],
          scalePreferred: ["1/144"],
          styleMust: ["军事"],
          playPreferred: ["可动"],
          exclude: [],
          candidateNames: [],
          searchTerms: [],
          tagMap: {},
        }),
      };
    },
  } as unknown as AgentProvider;
  const intent = await extractIntent(provider, "q", signal(), {
    snippets: [],
  });
  expect(fetchSpy).not.toHaveBeenCalled();
  expect(intent?.web).toBe(false);
});

it("模型返回自由文本字段时归一，并清洗候选名里的品牌/比例", async () => {
  const provider = {
    async *complete() {
      yield {
        kind: "text",
        text: JSON.stringify({
          category: ["人形机甲模型", "拼装模型"],
          origin: "国产",
          productType: ["拼装模型套件", "可动人形机甲"],
          scalePreferred: ["1/144"],
          styleMust: ["军事", "小比例"],
          playPreferred: ["可动"],
          exclude: [],
          candidateNames: [
            "酋长大陆 1/18 锋狼",
            "和模线 超限零点 S.A.S",
            "JOYTOY 暗源 1/25 机甲系列",
          ],
          searchTerms: [],
          tagMap: { 国产: ["机械"], 军事风: ["战斗", "重型"] },
        }),
      };
    },
  } as unknown as AgentProvider;
  const intent = await extractIntent(provider, "国产军事风小比例机甲", signal(), {
    vocabulary: ["军事", "军武", "可动", "机械", "小比例", "战斗", "重型"],
  });
  expect(intent).toMatchObject({
    category: ["机甲"],
    origin: "国内",
    productType: ["拼装"],
    styleMust: ["军事"],
    candidateNames: ["锋狼", "超限零点 S.A.S"],
  });
  expect(intent?.scalePreferred).toEqual(
    expect.arrayContaining(["1/144", "小比例"]),
  );
  // 模型写「军事风」而 styleMust 写「军事」时映射要保留；元字段「国产」不能带进召回。
  expect(intent?.tagMap["军事风"]).toEqual(["战斗", "重型"]);
  expect(intent?.tagMap["军事"]).toContain("军事");
  expect(intent?.tagMap["可动"]).toContain("可动");
  expect(intent?.tagMap["国产"]).toBeUndefined();
});
