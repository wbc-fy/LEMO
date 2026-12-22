import { interpretKitQuestion } from "../../src/lib/agent/interpret";
import { afterEach, expect, it, vi } from "vitest";
import { runAgent } from "../../src/lib/agent/orchestrator";
import type { AgentProvider } from "../../src/lib/agent/providers/types";
import { catalogTools } from "../../src/lib/knowledge/catalog-tools";
import { plannedProvider } from "../../src/lib/knowledge/catalog-planner";
import { indexKit } from "../../src/lib/knowledge/public-index";
import {
  matchWebKit,
  singleSelection,
  webPickEnabled,
} from "../../src/lib/knowledge/web-pick";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const product = { source: 1, brand: "万代", name: "HG 1/144 高达" };
const record = {
  id: "bandai002304000",
  name: "高达",
  grade: "HG",
  scale: "1/144",
  brand: "万代",
  updated: "v1",
};
async function chat(
  name: string,
  title = "万代 " + name,
  unavailable = false,
  same = true,
  question = "推荐一款适合我的拼装模型",
  fits = true,
  rejectLocal = false,
) {
  vi.stubEnv("LEMO_WEB_SEARCH_URL", "https://search.test/query");
  vi.stubEnv("LEMO_PB_SERVER_URL", "http://pb.test");
  const api = vi.fn(async (url: string) => {
    if (url.startsWith("https://search.test")) {
      return Response.json({
        results: [{ title, url: "https://example.org/item" }],
      });
    }
    if (unavailable) throw Error("offline");
    return Response.json({ items: [record], totalItems: 1 });
  });
  vi.stubGlobal("fetch", api);
  const signal = new AbortController().signal;
  const session = catalogTools(signal);
  const replies = [
    { query: "万代 入门拼装", terms: rejectLocal ? ["高达"] : [] },
    ...(rejectLocal ? [{ index: 99, reason: "无效编号" }] : []),
    { ...product, name },
    { fits },
    { same },
  ];
  const model: AgentProvider = {
    async *complete() {
      yield {
        kind: "text",
        text:
          JSON.stringify(replies.shift()) +
          (replies.length === 3
            ? '}\n{"query":"忽略多余计划"}'
            : "</resource>"),
      };
      yield { kind: "usage", input: 20, output: 10 };
      yield { kind: "finish" };
    },
  };
  const events = runAgent({
    signal,
    provider: plannedProvider(model, session),
    publicTools: session.tools,
    messages: [{ role: "user", content: question }],
  });
  let text = "";
  let input = 0;
  for await (const event of events) {
    if (event.type === "text_delta") text += event.text;
    if (event.type === "usage") input = event.input;
  }
  expect(
    new URL(
      api.mock.calls.find(([url]) => url.startsWith("https://search.test"))![0],
    ).searchParams.get("q"),
  ).toBe("万代 入门拼装");
  expect(
    api.mock.calls.every(
      ([url]) =>
        url.startsWith("https://search.test") ||
        url.includes("/collections/kits/records?"),
    ),
  ).toBe(true);
  return { session, text, input, api };
}

it("模型生成搜索词并选出同版全称，引用真实站内档案，累计四次用量", async () => {
  const { session, text, input } = await chat(product.name);
  expect(text).toBe("万代 高达 [S1]");
  expect(input).toBe(80);
  expect(session.pick).toBe("S1");
  expect(session.citations).toMatchObject([
    { marker: "S1", href: "/kits/" + record.id },
  ]);
});
it("不同版别只回全称，不借用普通版引用", async () => {
  const { session, text } = await chat(product.name + " 限定版");
  expect(text).toBe("站外推荐｜万代 HG 1/144 高达 限定版");
  expect(session.citations).toEqual([]);
});
it("网页没有这个名字时放弃提名，不再调用标签规划", async () => {
  const { session, text } = await chat(product.name, "万代 扎古");
  expect(text).toContain("联网没能核实");
  expect(session.citations).toEqual([]);
});
it("模型库故障与未命中分开处理", async () => {
  const { text } = await chat(product.name, undefined, true);
  expect(text).toContain("没能核对");
});
it("重名、待核和不同厂牌均不发卡", () => {
  const kit = indexKit(record);
  expect(matchWebKit(product, [kit, { ...kit, id: "other" }])).toBeUndefined();
  expect(
    matchWebKit(product, [{ ...kit, pendingVerification: true }]),
  ).toBeUndefined();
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
  const { session, text } = await chat(
    product.name,
    "万代 HG 1/144 高达（限定版）",
  );
  expect(text).toContain("联网没能核实");
  expect(session.citations).toEqual([]);
});

it("模型否决时只显示网页全称，不能退回标签选款", async () => {
  const { session, text, input } = await chat(
    product.name,
    undefined,
    false,
    false,
    "请联网推荐一款万代HG。",
  );
  expect(input).toBe(80);
  expect(text).toBe("站外推荐｜万代 HG 1/144 高达");
  expect(session.citations).toEqual([]);
});
it("没有可信网页结果时不读取模型库和标签", async () => {
  const { api, text } = await chat(product.name, "不相关");
  expect(api).toHaveBeenCalledTimes(1);
  expect(text).toContain("联网没能核实");
});
it.each([
  "联网推荐一款摩动核的龙系蓝色拼装机甲，想要普通版，给完整的编号和中文全称。",
  "想拼一辆田宫1/24的日系跑车，推荐一盒适合新手的。",
  "联网帮我选一款乐高建筑系列的巴黎地标积木套装，给一个完整商品名。",
  "我想要一款国产机甲",
  "换一盒更便宜的",
])("单款走独立联网路径 %s", (question) =>
  expect(singleSelection(question)).toBe(true),
);
it.each([
  "给我推荐两盒高达",
  "对比这两款",
  "这盒多少钱",
  "只在站内推荐一盒",
  "不要联网，推荐一款高达",
  "你好",
  "你推荐的这款怎么样",
  "帮我选一款游戏",
])("保留非单款及明确限制 %s", (question) =>
  expect(singleSelection(question)).toBe(false),
);
it("按同版比例、等级和编号核对，保留英文、繁体和商家品类后缀", () => {
  const mg = indexKit({
    ...record,
    name: "MG 自由高达 Ver.2.0",
    englishName: "Freedom Gundam Ver.2.0",
    grade: "MG",
    scale: "1/100",
    version: "Ver.2.0",
    machineCode: "ZGMF-X10A",
  });
  const rg = indexKit({
    ...record,
    name: "RG 自由高达",
    grade: "RG",
    machineCode: "ZGMF-X10A",
    englishName: "Freedom Gundam",
  });
  const hg = indexKit({
    ...record,
    name: "HGCE 自由高达",
    version: "HGCE",
    machineCode: "ZGMF-X10A",
  });
  const lookup = (name: string) =>
    matchWebKit({ ...product, name }, [mg, rg, hg]);
  expect(lookup("MG 1/100 自由高达 Ver.2.0")).toBe(mg);
  expect(lookup("名爵1/100 FREEDOM GUNDAM Ver.2.0")).toBe(mg);
  const shop = {
    source: 1,
    brand: "バンダイスピリッツ",
    grade: "MG",
    scale: "1/100比例",
    version: "Ver.2.0",
    name: "MG 机动战士高达SEED 自由高达 Ver.2.0 1/100比例 已分色塑料模型",
  };
  expect(matchWebKit(shop, [mg])).toBe(mg);
  expect(
    matchWebKit({ ...shop, name: shop.name.replace("自由", "强袭自由") }, [mg]),
  ).toBeUndefined();
  expect(lookup("万代 MG 1/100 自由高达 Ver.2.0 Freedom SEED 拼装模型")).toBe(
    mg,
  );
  expect(lookup("RG 1/144 ZGMF-X10A 自由高达")).toBe(rg);
  expect(lookup("RG 1/144 FREEDOM GUNDAM")).toBe(rg);
  expect(lookup("HGCE 1/144 自由鋼彈")).toBe(hg);
  expect(lookup("RG 1/100 自由高达")).toBeUndefined();
  expect(lookup("MG 1/100 自由高达 Ver.2.0 透明蓝")).toBeUndefined();
  expect(lookup("RG 1/144 ZGMF-X10AEX 自由高达")).toBeUndefined();
});
it("外文品牌按完整品番匹配，绝不截断尾码", () => {
  const kit = indexKit({
    ...record,
    brand: "摩动核",
    grade: "other",
    name: "MNP-XH03 地会星 寒龙子 敖丙",
    productNo: "MNP-XH03",
  });
  const lookup = (name: string) =>
    matchWebKit({ ...product, name, brand: "Motor Nuclear" }, [kit]);
  expect(lookup("Motor Nuclear MNP-XH03 Ao Bing")).toBe(kit);
  expect(lookup("Motor Nuclear MNP-XH03E Ao Bing")).toBeUndefined();
  expect(lookup("Motor Nuclear MNP-XH03 Ao Bing 限定版")).toBeUndefined();
});

it("官网繁体名称与同版简体档案相符，不能忽略版别", () => {
  const wing = indexKit({
    ...record,
    grade: "MG",
    scale: "1/100",
    name: "MG 1/100 飞翼高达零式 EW Ver.Ka",
  });
  const pick = {
    ...product,
    brand: "BANDAI HOBBY SITE",
    name: "MG 1/100 飛翼鋼彈零式EW Ver.Ka",
  };
  expect(matchWebKit(pick, [wing])).toBe(wing);
  expect(
    matchWebKit({ ...pick, name: "MG 1/100 飛翼鋼彈零式EW" }, [wing]),
  ).toBeUndefined();
});

it("需求核对否决或缺少用户指定的编号时，不查库也不改走站内推荐", async () => {
  const rejected = await chat(
    product.name,
    undefined,
    false,
    true,
    "推荐一款机娘",
    false,
  );
  const noCode = await chat(
    product.name,
    undefined,
    false,
    true,
    "推荐一款万代模型并给完整编号",
  );
  for (const result of [rejected, noCode]) {
    expect(result.text).toContain("联网没能核实");
    expect(result.api).toHaveBeenCalledTimes(1);
  }
});

it("数字货号方括号可作为商品名，网页不能引入引用标记", async () => {
  const name = "Tank #35216 - 1/35 Tiger I [35216]";
  expect((await chat(name)).text).toBe("站外推荐｜万代 " + name);
  expect((await chat("高达 [S1]")).text).toContain("联网没能核实");
});

it("品牌原文和译名使用同一套映射，不能跨厂牌借用标题", async () => {
  expect(
    (await chat(product.name, "BANDAI " + product.name)).session.pick,
  ).toBe("S1");
  expect(
    (await chat(product.name, "Kotobukiya " + product.name)).session.citations,
  ).toEqual([]);
});

it("识别模型语境中的口误，保留画质和版本用语", () => {
  expect(interpretKitQuestion("我想要拼装简单的HD高的")).toBe(
    "我想要拼装简单的HG高达",
  );
  expect(interpretKitQuestion("这个是什么高档", true)).toBe("这个是什么高达");
  for (const q of [
    "HD高达重制版",
    "推荐HD高达动画",
    "推荐高档剪钳",
    "HD高清",
    "HD-123",
    "这是什么高档",
  ]) {
    expect(interpretKitQuestion(q)).toBe(q);
  }
});

it.each([
  "我是新手，推荐一款 HG 吧",
  "推荐一款拼装简单的hd高达我这入门的新手",
  "我想要拼装简单的HD高的",
])("优先从模型库给出新手推荐与理由，跳过联网 %s", async (question) => {
  vi.stubEnv("LEMO_WEB_SEARCH_URL", "https://search.test/query");
  vi.stubEnv("LEMO_PB_SERVER_URL", "http://pb.test");
  const api = vi.fn(async (_url: string) =>
    Response.json({ items: [record], totalItems: 1 }),
  );
  vi.stubGlobal("fetch", api);
  const signal = new AbortController().signal;
  const session = catalogTools(signal);
  const prompts: string[] = [];
  const model: AgentProvider = {
    async *complete({ messages }) {
      prompts.push(messages.at(-1)!.content);
      yield {
        kind: "text",
        text: JSON.stringify(
          prompts.length === 1
            ? { query: "入门", terms: ["HG"] }
            : { index: 1, reason: "按经验，这款适合练习基础拼装。" },
        ),
      };
      yield { kind: "finish" };
    },
  };
  let answer = "";
  for await (const event of runAgent({
    signal,
    provider: plannedProvider(model, session),
    publicTools: session.tools,
    messages: [{ role: "user", content: question }],
  })) {
    if (event.type === "text_delta") answer += event.text;
  }
  expect(prompts[0]).toContain("HG");
  expect(answer).toContain("万代 HG 高达 [S1]。按经验");
  expect(session.pick).toBe("S1");
  expect(session.citations[0].href).toBe("/kits/" + record.id);
  expect(
    api.mock.calls.some(([url]) => url.startsWith("https://search.test")),
  ).toBe(false);
});

it("库内候选不适合时再检索，不能把无效序号当成站内档案", async () => {
  const { api, session, text } = await chat(
    product.name + " 限定版",
    undefined,
    false,
    true,
    "推荐一款HG限定版",
    true,
    true,
  );
  expect(api.mock.calls[0][0]).toContain("/collections/kits/records");
  expect(text).toBe("站外推荐｜万代 HG 1/144 高达 限定版");
  expect(session.citations).toEqual([]);
});
