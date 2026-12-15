import { describe, expect, it } from "vitest";

import { TOOL_REGISTRY, findTool } from "../../src/lib/agent/registry";
import { runAgent } from "../../src/lib/agent/orchestrator";
import type { AgentProvider } from "../../src/lib/agent/providers/types";
import {
  findPartFits,
  partFitInput,
  PART_FIT_TIMEOUT_MS,
  type PartFitDeps,
} from "../../src/lib/agent/tools/partfit";

/* 15 位 PocketBase 记录 id 形状（与真实路由一致，顺带锁住拼接前的 id 校验） */
const KIT_UC_MG = "kit000000000001";
const KIT_UC_RG = "kit000000000002";
const KIT_ZAKU = "kit000000000003";
const KIT_OTHER = "kit000000000004";
const PART_FUNNEL = "part00000000001";
const PART_THRUSTER = "part00000000002";
const PART_DRAFT = "part00000000003";
const PART_HIDDEN = "part00000000004";

const KITS = [
  { id: KIT_UC_MG, name: "独角兽高达", brand: "万代", grade: "MG", scale: "1/100", legacyId: "MG-UC-01" },
  { id: KIT_UC_RG, name: "独角兽高达", brand: "万代", grade: "RG", scale: "1/144", legacyId: "RG-UC-01" },
  { id: KIT_ZAKU, name: "扎古 II", brand: "万代", grade: "HG", scale: "1/144", legacyId: "HG-ZAKU-02" },
  { id: KIT_OTHER, name: "量产型吉姆", brand: "万代", grade: "HG", scale: "1/144", legacyId: "HG-GM-03" },
];

const PUBLISHED_PARTS = [
  { id: PART_FUNNEL, title: "独角兽高达 浮游炮改件", status: "published" },
  { id: PART_THRUSTER, title: "扎古 II 推进器改件", status: "published" },
];

function fitRow(overrides: Record<string, unknown> = {}) {
  return {
    partId: PART_FUNNEL,
    kitId: KIT_UC_MG,
    title: "独角兽高达 浮游炮改件",
    name: "独角兽高达",
    status: "confirmed",
    conditions: "",
    evidence: "作者作品页说明",
    test: null,
    ...overrides,
  };
}

function deps(overrides: Partial<PartFitDeps> = {}): PartFitDeps {
  return {
    async listKits() {
      return KITS;
    },
    async searchPublishedParts(query) {
      return PUBLISHED_PARTS.filter((part) => part.title.includes(query));
    },
    async queryFits() {
      return [fitRow()];
    },
    async listPublishedPartIds(ids) {
      return ids;
    },
    ...overrides,
  };
}

describe("orchestrator 异步工具契约", () => {
  it("工具异步 reject → 收敛成 tool_result.error，SSE 事件仍以 done 收尾", async () => {
    const tool = findTool("convert_color")!;
    const original = tool.run;
    tool.run = async () => {
      throw new Error("async boom");
    };
    try {
      let round = 0;
      const provider: AgentProvider = {
        async *complete() {
          round += 1;
          if (round === 1) {
            yield { kind: "tool", id: "c1", name: "convert_color", args: '{"hex":"ff0000"}' };
          } else {
            yield { kind: "text", text: "收尾" };
            yield { kind: "finish" };
          }
        },
      };
      const events = [];
      for await (const event of runAgent({
        messages: [{ role: "user", content: "x" }],
        provider,
        signal: AbortSignal.timeout(5000),
      })) {
        events.push(event);
      }
      const toolResult = events.find((event) => event.type === "tool_result") as { result: unknown } | undefined;
      expect(toolResult?.result).toMatchObject({ error: "async boom" });
      expect(events[events.length - 1].type).toBe("done");
    } finally {
      tool.run = original;
    }
  });
});

describe("find_part_fits 输入 schema", () => {
  it("kit/part 至少一个，长度 ≤80，两端空白被裁掉", () => {
    expect(() => partFitInput.parse({})).toThrow();
    expect(() => partFitInput.parse({ kit: " ".repeat(3) })).toThrow();
    expect(() => partFitInput.parse({ kit: "x".repeat(81) })).toThrow();
    expect(partFitInput.parse({ kit: " 扎古 II " })).toEqual({ kit: "扎古 II" });
    expect(partFitInput.parse({ kit: "扎古", part: "推进器" })).toEqual({ kit: "扎古", part: "推进器" });
  });

  it("registry 登记了 find_part_fits，且 description 限定调用意图", () => {
    const tool = findTool("find_part_fits");
    expect(tool).toBeTruthy();
    expect(tool!.description).toContain("只在用户问");
    expect(tool!.description).toContain("ambiguous");
    const params = tool!.parameters as {
      properties?: Record<string, { maxLength?: number }>;
      anyOf?: { required?: string[] }[];
    };
    expect(params.properties?.kit?.maxLength).toBe(80);
    expect(params.properties?.part?.maxLength).toBe(80);
    /* refine 不进 JSON Schema，registry 显式补 anyOf；两个分支合起来 = kit/part 至少一个 */
    expect(params.anyOf).toEqual([{ required: ["kit"] }, { required: ["part"] }]);
    expect(TOOL_REGISTRY.map((entry) => entry.name)).toContain("find_part_fits");
  });
});

describe("find_part_fits 歧义：不猜选，交回 choices", () => {
  it("机体名称命中两个同分候选 → ambiguous + kit choices，且根本不查适配行", async () => {
    let queried = false;
    const out = await findPartFits(
      { kit: "独角兽" },
      deps({
        async queryFits() {
          queried = true;
          return [];
        },
      })
    );
    expect(out.status).toBe("ambiguous");
    expect(out.choices?.map((choice) => choice.kind)).toEqual(["kit", "kit"]);
    expect(out.choices?.map((choice) => choice.id).sort()).toEqual([KIT_UC_MG, KIT_UC_RG]);
    expect(out.items).toEqual([]);
    expect(out.disclaimer).toContain("不要猜");
    expect(queried).toBe(false);
  });

  it("名称模糊命中唯一候选 → 也只返回 ambiguous + choices，不直接认定", async () => {
    let queried = false;
    const out = await findPartFits(
      { kit: "扎古" },
      deps({
        async queryFits() {
          queried = true;
          return [];
        },
      })
    );
    expect(out.status).toBe("ambiguous");
    expect(out.kit).toBeUndefined();
    expect(out.choices).toEqual([{ kind: "kit", id: KIT_ZAKU, label: "扎古 II · HG · 1/144" }]);
    expect(out.disclaimer).toContain("模糊匹配");
    expect(out.disclaimer).toContain("不要直接认定套件身份");
    expect(queried).toBe(false);
  });

  it("“名称 + 级别”可消解同名机体歧义（不把 MG/RG 混为一谈）", async () => {
    const out = await findPartFits({ kit: "独角兽高达 MG" }, deps());
    expect(out.status).toBe("ok");
    expect(out.kit).toEqual({ id: KIT_UC_MG, name: "独角兽高达" });
  });

  it("精确名称唯一 → 可解析", async () => {
    const out = await findPartFits(
      { kit: "扎古 II" },
      deps({
        async queryFits() {
          return [fitRow({ kitId: KIT_ZAKU, name: "扎古 II" })];
        },
      })
    );
    expect(out.status).toBe("ok");
    expect(out.kit).toEqual({ id: KIT_ZAKU, name: "扎古 II" });
  });

  it("改件标题命中两个同分候选 → ambiguous + part choices", async () => {
    const out = await findPartFits(
      { part: "独角兽改件" },
      deps({
        async searchPublishedParts() {
          return [
            { id: PART_FUNNEL, title: "独角兽改件 A", status: "published" },
            { id: PART_THRUSTER, title: "独角兽改件 B", status: "published" },
          ];
        },
      })
    );
    expect(out.status).toBe("ambiguous");
    expect(out.choices?.every((choice) => choice.kind === "part")).toBe(true);
    expect(out.items).toEqual([]);
  });

  it("改件标题模糊命中唯一候选 → ambiguous + choices，不猜作品", async () => {
    const out = await findPartFits({ part: "浮游炮" }, deps());
    expect(out.status).toBe("ambiguous");
    expect(out.part).toBeUndefined();
    expect(out.choices).toEqual([{ kind: "part", id: PART_FUNNEL, label: "独角兽高达 浮游炮改件" }]);
    expect(out.items).toEqual([]);
  });

  it("一侧唯一、另一侧歧义：保留已解析的一侧摘要", async () => {
    const out = await findPartFits(
      { kit: "扎古 II", part: "独角兽改件" },
      deps({
        async searchPublishedParts() {
          return [
            { id: PART_FUNNEL, title: "独角兽改件 A", status: "published" },
            { id: PART_THRUSTER, title: "独角兽改件 B", status: "published" },
          ];
        },
      })
    );
    expect(out.status).toBe("ambiguous");
    expect(out.kit).toEqual({ id: KIT_ZAKU, name: "扎古 II" });
    expect(out.choices?.every((choice) => choice.kind === "part")).toBe(true);
  });
});

describe("find_part_fits 身份键：canonicalId/itemNo/legacyId 只接受归一后完全相等", () => {
  const KIT_IDENTITY = [
    {
      id: KIT_UC_MG,
      name: "独角兽高达",
      brand: "万代",
      grade: "MG",
      scale: "1/100",
      legacyId: "MG-UC-01",
      canonicalId: "bandai-mg-uc-01",
      itemNo: "0198471",
      aliases: ["幼女控"],
    },
  ];

  function identityDeps(): PartFitDeps {
    return deps({
      async listKits() {
        return KIT_IDENTITY;
      },
      async queryFits() {
        return [];
      },
    });
  }

  it("canonicalId 精确（全角/大小写/分隔符归一后相等）可解析", async () => {
    const out = await findPartFits({ kit: "ＢＡＮＤＡＩ－ＭＧ－ＵＣ－０１" }, identityDeps());
    expect(out.status).toBe("empty");
    expect(out.kit).toEqual({ id: KIT_UC_MG, name: "独角兽高达" });
  });

  it("canonicalId 只给前缀/子串 → 不匹配（删除 includes 分支）", async () => {
    const out = await findPartFits({ kit: "bandai-mg-uc" }, identityDeps());
    expect(out.status).toBe("empty");
    expect(out.kit).toBeUndefined();
    expect(out.choices ?? []).toEqual([]);
  });

  it("itemNo 只做精确匹配，子串不命中", async () => {
    const exact = await findPartFits({ kit: "0198471" }, identityDeps());
    expect(exact.status).toBe("empty");
    expect(exact.kit).toEqual({ id: KIT_UC_MG, name: "独角兽高达" });

    const partial = await findPartFits({ kit: "019847" }, identityDeps());
    expect(partial.status).toBe("empty");
    expect(partial.kit).toBeUndefined();
  });

  it("legacyId 只做精确匹配，子串不命中", async () => {
    const partial = await findPartFits({ kit: "MG-UC" }, identityDeps());
    expect(partial.status).toBe("empty");
    expect(partial.kit).toBeUndefined();
  });

  it("别名精确命中可解析；名称子串仍只给候选", async () => {
    const alias = await findPartFits({ kit: "幼女控" }, identityDeps());
    expect(alias.status).toBe("empty");
    expect(alias.kit).toEqual({ id: KIT_UC_MG, name: "独角兽高达" });

    const fuzzy = await findPartFits({ kit: "独角兽" }, identityDeps());
    expect(fuzzy.status).toBe("ambiguous");
    expect(fuzzy.kit).toBeUndefined();
    expect(fuzzy.choices).toEqual([{ kind: "kit", id: KIT_UC_MG, label: "独角兽高达 · MG · 1/100" }]);
  });

  it("同名精确命中多个机体 → ambiguous（身份键重复不猜选）", async () => {
    const out = await findPartFits(
      { kit: "独角兽高达" },
      deps({
        async listKits() {
          return [
            { id: KIT_UC_MG, name: "独角兽高达", grade: "MG", scale: "1/100" },
            { id: KIT_UC_RG, name: "独角兽高达", grade: "RG", scale: "1/144" },
          ];
        },
      })
    );
    expect(out.status).toBe("ambiguous");
    expect(out.kit).toBeUndefined();
    expect(out.choices?.map((choice) => choice.id).sort()).toEqual([KIT_UC_MG, KIT_UC_RG]);
    expect(out.disclaimer).toContain("不要猜");
  });
});

describe("find_part_fits 四态：只认服务端结果，不得升级", () => {
  it("未知 status 被丢弃（无默认值、无兜底）", async () => {
    const out = await findPartFits(
      { kit: "MG-UC-01" },
      deps({
        async queryFits() {
          return [fitRow({ status: "verified", evidence: "自封证据" })];
        },
      })
    );
    expect(out.status).toBe("empty");
    expect(out.items).toEqual([]);
    expect(JSON.stringify(out)).not.toContain("自封证据");
    expect(JSON.stringify(out.items)).not.toContain("verified");
  });

  it("status 缺失被丢弃，不默认成任何一态", async () => {
    const row = fitRow();
    delete (row as { status?: string }).status;
    const out = await findPartFits(
      { kit: "MG-UC-01" },
      deps({
        async queryFits() {
          return [row];
        },
      })
    );
    expect(out.status).toBe("empty");
    expect(out.items).toEqual([]);
  });

  it("unverified 不会被改写成 confirmed（即使带 test/evidence）", async () => {
    const out = await findPartFits(
      { kit: "MG-UC-01" },
      deps({
        async queryFits() {
          return [
            fitRow({
              status: "unverified",
              evidence: "作者自报",
              test: { date: "2026-12-13", evidence: "自填实测" },
            }),
          ];
        },
      })
    );
    expect(out.status).toBe("ok");
    expect(out.items).toHaveLength(1);
    expect(out.items[0].fitStatus).toBe("unverified");
    expect(out.items.map((item) => item.fitStatus)).not.toContain("confirmed");
    expect(out.disclaimer).toContain("不得升级");
  });

  it("confirmed 只在服务端返回 confirmed 时出现", async () => {
    const confirmed = await findPartFits(
      { kit: "MG-UC-01" },
      deps({
        async queryFits() {
          return [fitRow({ status: "confirmed" })];
        },
      })
    );
    expect(confirmed.items[0].fitStatus).toBe("confirmed");

    const unverified = await findPartFits(
      { kit: "MG-UC-01" },
      deps({
        async queryFits() {
          return [fitRow({ status: "unverified", evidence: "线索" })];
        },
      })
    );
    expect(unverified.items[0].fitStatus).toBe("unverified");
    expect(unverified.items.map((item) => item.fitStatus)).not.toContain("confirmed");
  });

  it("模型不能通过输入参数注入 status（schema 只保留 kit/part）", () => {
    const parsed = partFitInput.parse({ kit: "MG-UC-01", status: "confirmed", fitStatus: "confirmed" });
    expect(parsed).toEqual({ kit: "MG-UC-01" });
  });

  it("工具 disclaimer 明确“状态仅由服务端决定，工具/模型不得升级”", async () => {
    const out = await findPartFits({ kit: "MG-UC-01" }, deps());
    expect(out.disclaimer).toContain("适配状态仅由服务端公开记录决定");
    expect(out.disclaimer).toContain("工具/模型不得升级");
  });
});

describe("find_part_fits 空结果：文案诚实，不把“没记录”说成不适配", () => {
  it("机体查不到 → empty", async () => {
    const out = await findPartFits({ kit: "不存在的机体" }, deps());
    expect(out.status).toBe("empty");
    expect(out.items).toEqual([]);
    expect(out.disclaimer).toContain("没有在站内公开机体目录里找到匹配的机体");
  });

  it("机体存在但没有已发布适配记录 → empty，并明确“没有记录不等于不适配”", async () => {
    const out = await findPartFits(
      { kit: "扎古 II" },
      deps({
        async queryFits() {
          return [];
        },
      })
    );
    expect(out.status).toBe("empty");
    expect(out.kit).toEqual({ id: KIT_ZAKU, name: "扎古 II" });
    expect(out.disclaimer).toContain("没有对应的已发布适配记录");
    expect(out.disclaimer).toContain("没有记录不等于不适配");
  });

  it("改件查不到 → empty（草稿不会被当成候选）", async () => {
    const out = await findPartFits(
      { part: "隐藏改件" },
      deps({
        async searchPublishedParts() {
          return [{ id: PART_HIDDEN, title: "隐藏改件", status: "hidden" }];
        },
      })
    );
    expect(out.status).toBe("empty");
    expect(JSON.stringify(out)).not.toContain("隐藏改件");
  });
});

describe("find_part_fits 公开边界：草稿/隐藏/孤儿行绝不出现", () => {
  it("搜索注入草稿行 → 被过滤，不进入结果也不进入 JSON", async () => {
    const out = await findPartFits(
      { part: "公开改件" },
      deps({
        async searchPublishedParts() {
          return [
            { id: PART_DRAFT, title: "DRAFT_SECRET 草稿改件", status: "draft" },
            { id: PART_HIDDEN, title: "HIDDEN_SECRET 下架改件", status: "hidden" },
            { id: PART_FUNNEL, title: "公开改件", status: "published" },
          ];
        },
        async queryFits() {
          return [fitRow({ partId: PART_FUNNEL, title: "公开改件" })];
        },
      })
    );
    expect(out.status).toBe("ok");
    const json = JSON.stringify(out);
    expect(json).not.toContain("DRAFT_SECRET");
    expect(json).not.toContain("HIDDEN_SECRET");
    expect(out.part?.id).toBe(PART_FUNNEL);
  });

  it("适配行带草稿父件 → published 复核后剔除", async () => {
    const out = await findPartFits(
      { kit: "MG-UC-01" },
      deps({
        async queryFits() {
          return [
            fitRow({ partId: PART_FUNNEL, title: "公开改件", status: "confirmed" }),
            fitRow({ partId: PART_DRAFT, title: "DRAFT_SECRET 草稿", status: "unverified" }),
          ];
        },
        async listPublishedPartIds() {
          return [PART_FUNNEL];
        },
      })
    );
    expect(out.status).toBe("ok");
    expect(out.items).toHaveLength(1);
    expect(out.items[0].partTitle).toBe("公开改件");
    expect(JSON.stringify(out)).not.toContain("DRAFT_SECRET");
  });

  it("孤儿机体行（kits 中不存在）不出现", async () => {
    const out = await findPartFits(
      { part: "公开改件" },
      deps({
        async queryFits() {
          return [fitRow({ partId: PART_FUNNEL, kitId: "kit999999999999", name: "已删机体" })];
        },
      })
    );
    expect(out.status).toBe("empty");
    expect(JSON.stringify(out)).not.toContain("已删机体");
  });

  it("输出条目只含公开白名单字段（无作者/文件键/私有字段）", async () => {
    const out = await findPartFits(
      { kit: "MG-UC-01" },
      deps({
        async queryFits() {
          return [
            fitRow({
              author: "作者私名",
              handle: "private-handle",
              glbKey: "mod-parts/secret.glb",
              evidence: "公开证据",
            }),
          ];
        },
      })
    );
    expect(out.status).toBe("ok");
    const item = out.items[0];
    /* 结构化字段是任务「确定性适配结论」新增的公开白名单成员；evidenceDate 只在 verified 出现 */
    expect(Object.keys(item).sort()).toEqual([
      "evidenceSummary",
      "evidenceText",
      "evidenceType",
      "fitStatus",
      "identity",
      "kitName",
      "partTitle",
      "url",
    ]);
    expect(item.evidenceType).toBe("author");
    expect(item.identity).toEqual({
      kitName: "独角兽高达",
      kitId: KIT_UC_MG,
      partTitle: "独角兽高达 浮游炮改件",
      partId: PART_FUNNEL,
    });
    const json = JSON.stringify(out);
    expect(json).not.toContain("作者私名");
    expect(json).not.toContain("private-handle");
    expect(json).not.toContain("mod-parts/secret.glb");
  });
});

describe("find_part_fits 输出 URL：恒为站内路由，不采信数据行里的 URL", () => {
  it("按机体查 → 改件详情页 /mod-parts/<id>", async () => {
    const out = await findPartFits(
      { kit: "MG-UC-01" },
      deps({
        async queryFits() {
          return [fitRow({ url: "https://evil.example/phish", partUrl: "https://evil.example/x" })];
        },
      })
    );
    expect(out.items[0].url).toBe(`/mod-parts/${PART_FUNNEL}`);
    expect(out.items[0].url).toMatch(/^\/mod-parts\/[a-zA-Z0-9]{15}$/);
    expect(JSON.stringify(out)).not.toContain("evil.example");
  });

  it("按改件查 → 机体适配页 /kits/<id>/fits", async () => {
    const out = await findPartFits(
      { part: "独角兽高达 浮游炮改件" },
      deps({
        async queryFits() {
          return [fitRow({ kitId: KIT_UC_RG, name: "独角兽高达", url: "https://evil.example/" })];
        },
      })
    );
    expect(out.status).toBe("ok");
    expect(out.items[0].url).toBe(`/kits/${KIT_UC_RG}/fits`);
    expect(out.items[0].url).toMatch(/^\/kits\/[a-zA-Z0-9]{15}\/fits$/);
  });

  it("同时给机体与改件 → 取交集，URL 指向改件详情", async () => {
    const out = await findPartFits(
      { kit: "MG-UC-01", part: "独角兽高达 浮游炮改件" },
      deps({
        async queryFits() {
          return [
            fitRow({ kitId: KIT_UC_MG, partId: PART_FUNNEL }),
            fitRow({ kitId: KIT_UC_RG, partId: PART_FUNNEL, name: "独角兽高达" }),
            fitRow({ kitId: KIT_UC_MG, partId: PART_THRUSTER, title: "另一个改件" }),
          ];
        },
      })
    );
    expect(out.status).toBe("ok");
    expect(out.items).toHaveLength(1);
    expect(out.items[0].url).toBe(`/mod-parts/${PART_FUNNEL}`);
    expect(out.kit?.id).toBe(KIT_UC_MG);
    expect(out.part?.id).toBe(PART_FUNNEL);
  });
});

describe("find_part_fits 四态文案", () => {
  it("unverified 必须明说“未确认，不得当作兼容”", async () => {
    const out = await findPartFits(
      { kit: "MG-UC-01" },
      deps({
        async queryFits() {
          return [fitRow({ status: "unverified", evidence: "", conditions: "" })];
        },
      })
    );
    expect(out.items[0].fitStatus).toBe("unverified");
    expect(out.items[0].evidenceSummary).toContain("仅有线索");
    expect(out.disclaimer).toContain("未确认，不得当作兼容");
  });

  it("conditional 带条件说明；confirmed 不硬塞 conditions", async () => {
    const conditional = await findPartFits(
      { kit: "MG-UC-01" },
      deps({
        async queryFits() {
          return [fitRow({ status: "conditional", conditions: "需打磨接口", evidence: "说明书" })];
        },
      })
    );
    expect(conditional.items[0].conditions).toBe("需打磨接口");

    const confirmed = await findPartFits(
      { kit: "MG-UC-01" },
      deps({
        async queryFits() {
          return [fitRow({ status: "confirmed", conditions: "不应展示", test: { date: "2026-12-13", evidence: "实测记录" } })];
        },
      })
    );
    expect(confirmed.items[0].conditions).toBeUndefined();
    expect(confirmed.items[0].evidenceSummary).toContain("运营实测（2026-12-13）");
  });

  it("结果按四态优先级排序", async () => {
    const rows = [
      fitRow({ status: "incompatible", partId: PART_THRUSTER, title: "D" }),
      fitRow({ status: "unverified", partId: PART_FUNNEL, title: "C" }),
      fitRow({ status: "conditional", partId: "part00000000009", title: "B", conditions: "x", evidence: "y" }),
      fitRow({ status: "confirmed", partId: "part00000000008", title: "A" }),
    ];
    const out = await findPartFits(
      { kit: "MG-UC-01" },
      deps({
        async queryFits() {
          return rows;
        },
      })
    );
    expect(out.items.map((item) => item.fitStatus)).toEqual(["confirmed", "conditional", "unverified", "incompatible"]);
  });
});

describe("find_part_fits 不可用：收敛成 unavailable，不向上抛", () => {
  it("后端查询抛错 → unavailable，不抛穿", async () => {
    await expect(
      findPartFits(
        { kit: "扎古 II" },
        deps({
          async queryFits() {
            throw new Error("ECONNREFUSED");
          },
        })
      )
    ).resolves.toMatchObject({ status: "unavailable", items: [] });
  });

  it("查询挂死 → 硬超时（测试用短预算）到点 unavailable，不抛穿", async () => {
    const out = await findPartFits(
      { kit: "扎古" },
      deps({
        async listKits() {
          return new Promise<unknown[]>(() => {
            /* 永不返回：验证 Promise.race 的硬超时，而不是依赖调用链自觉 */
          });
        },
      }),
      { timeoutMs: 20 }
    );
    expect(out.status).toBe("unavailable");
    expect(out.disclaimer).toContain("不要据此判断兼容或不兼容");
    expect(PART_FIT_TIMEOUT_MS).toBe(2000);
  });

  it("改件检索抛错 → unavailable（一侧失败不让整条工具链断）", async () => {
    const out = await findPartFits(
      { part: "浮游炮" },
      deps({
        async searchPublishedParts() {
          throw new Error("timeout");
        },
      })
    );
    expect(out.status).toBe("unavailable");
  });
});

describe("站内 PB id 入参", () => {
  it("kit/part 直接给 15 位 id 时精确命中，不再要求名称", async () => {
    const kitId = "kw1c2h3n4m5p6q7";
    const partId = "pw1c2h3n4m5p6q7";
    const result = await findPartFits(
      { kit: kitId, part: partId },
      deps({
        async listKits() {
          return [{ id: kitId, name: "独角兽高达", grade: "MG", scale: "1/100", aliases: [] }];
        },
        async searchPublishedParts() {
          return [{ id: partId, title: "独角兽高达 浮游炮改件", status: "published" }];
        },
        async queryFits() {
          return [{ ...fitRow({ partId, kitId }) }];
        },
      }),
    );
    expect(result.status).toBe("ok");
    expect(result.kit?.id).toBe(kitId);
    expect(result.part?.id).toBe(partId);
  });
});

describe("机体/改件 id 对调兜底（rev-006 实测）", () => {
  const kitId = "kw1c2h3n4m5p6q7";
  const partId = "pw1c2h3n4m5p6q7";
  const swappedDeps = () =>
    deps({
      async listKits() {
        return [{ id: kitId, name: "独角兽高达", grade: "MG", scale: "1/100", aliases: [] }];
      },
      async searchPublishedParts(query: string) {
        return query === partId
          ? [{ id: partId, title: "独角兽高达 浮游炮改件", status: "published" }]
          : [];
      },
      async queryFits() {
        return [{ ...fitRow({ partId, kitId }) }];
      },
    });

  it("原顺序查不到、对调后两侧都精确命中 → 采用对调并标记 argsSwapped", async () => {
    const result = await findPartFits({ kit: partId, part: kitId }, swappedDeps());
    expect(result.status).toBe("ok");
    expect(result.argsSwapped).toBe(true);
    expect(result.kit?.id).toBe(kitId);
    expect(result.part?.id).toBe(partId);
  });

  it("原顺序就能命中时不触发对调，也不置标记", async () => {
    const result = await findPartFits({ kit: kitId, part: partId }, swappedDeps());
    expect(result.status).toBe("ok");
    expect(result.argsSwapped).toBeUndefined();
  });

  it("对调后仍有一侧缺失 → 不做猜测，保持 empty", async () => {
    const result = await findPartFits({ kit: partId, part: "zz1c2h3n4m5p6q7" }, swappedDeps());
    expect(result.status).toBe("empty");
    expect(result.argsSwapped).toBeUndefined();
  });
});

describe("适配结论必须说明证据类型（rev-006 复验要求）", () => {
  it("成功结果的 disclaimer 明确要求在回答里说明运营实测/作者声明/仅线索", async () => {
    const result = await findPartFits(
      { kit: KIT_UC_MG, part: PART_FUNNEL },
      deps({ async searchPublishedParts() { return PUBLISHED_PARTS; } }),
    );
    expect(result.status).toBe("ok");
    expect(result.disclaimer).toContain("证据类型");
    expect(result.disclaimer).toContain("运营实测");
    expect(result.disclaimer).toContain("作者声明");
    expect(result.disclaimer).toContain("仅线索");
  });
});
