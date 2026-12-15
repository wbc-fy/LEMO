import { describe, expect, it } from "vitest";

import { buildPartFitConclusion } from "../../src/lib/agent/tools/partfit-conclusion";
import {
  findPartFits,
  type PartFitDeps,
  type PartFitItem,
  type PartFitOutput,
} from "../../src/lib/agent/tools/partfit";

/* 15 位 PocketBase 记录 id 形状；结论里的站内路由必须与真实路由一致 */
const KIT_ID = "kit000000000001";
const PART_ID = "part00000000001";
const KIT_SWAP = "kw1c2h3n4m5p6q7";
const PART_SWAP = "pw1c2h3n4m5p6q7";
const DISCLAIMER = "结果只含站内已发布改件与公开机体目录，适配状态仅由服务端公开记录决定。";

function baseItem(overrides: Partial<PartFitItem> = {}): PartFitItem {
  const item: PartFitItem = {
    partTitle: "浮游炮改件",
    kitName: "独角兽高达",
    fitStatus: "confirmed",
    evidenceSummary: "运营实测（2026-12-13）：卡榫吻合",
    evidenceType: "verified",
    evidenceDate: "2026-12-13",
    evidenceText: "卡榫吻合",
    identity: { kitName: "独角兽高达", kitId: KIT_ID, partTitle: "浮游炮改件", partId: PART_ID },
    url: `/mod-parts/${PART_ID}`,
  };
  return { ...item, ...overrides };
}

function okOutput(overrides: Partial<PartFitOutput> = {}): PartFitOutput {
  return {
    status: "ok",
    kit: { id: KIT_ID, name: "独角兽高达" },
    part: { id: PART_ID, title: "浮游炮改件" },
    items: [baseItem()],
    disclaimer: `${DISCLAIMER}\n适配状态与证据均来自站内公开记录。`,
    ...overrides,
  };
}

const KITS = [
  { id: KIT_ID, name: "独角兽高达", brand: "万代", grade: "MG", scale: "1/100", legacyId: "MG-UC-01", aliases: [] },
  { id: "kit000000000003", name: "扎古 II", brand: "万代", grade: "HG", scale: "1/144", aliases: [] },
];
const PUBLISHED_PARTS = [{ id: PART_ID, title: "独角兽高达 浮游炮改件", status: "published" }];

function fitRow(overrides: Record<string, unknown> = {}) {
  return {
    partId: PART_ID,
    kitId: KIT_ID,
    title: "浮游炮改件",
    name: "独角兽高达",
    status: "confirmed",
    conditions: "",
    evidence: "",
    test: null,
    ...overrides,
  };
}

function deps(overrides: Partial<PartFitDeps> = {}): PartFitDeps {
  return {
    async listKits() {
      return KITS;
    },
    async searchPublishedParts() {
      return PUBLISHED_PARTS;
    },
    async queryFits() {
      return [fitRow({ test: { date: "2026-12-13", evidence: "卡榫吻合" } })];
    },
    async listPublishedPartIds(ids) {
      return ids;
    },
    ...overrides,
  };
}

describe("buildPartFitConclusion 四态结论", () => {
  it("confirmed + 运营实测：身份、四态中文名、条件、日期、证据与详情链接齐全", () => {
    const conclusion = buildPartFitConclusion(okOutput())!;
    expect(conclusion).toContain("独角兽高达");
    expect(conclusion).toContain("浮游炮改件");
    expect(conclusion).toContain("已确认");
    expect(conclusion).toContain("条件：无额外条件");
    expect(conclusion).toContain("运营实测");
    expect(conclusion).toContain("2026-12-13");
    expect(conclusion).toContain(`/mod-parts/${PART_ID}`);
    expect(conclusion).not.toContain("未满足条件时不能直接安装");
  });

  it("conditional：必出安装条件，并明说“未满足条件时不能直接安装”", () => {
    const conclusion = buildPartFitConclusion(
      okOutput({
        items: [
          baseItem({
            fitStatus: "conditional",
            conditions: "需打磨接口",
            evidenceType: "author",
            evidenceDate: undefined,
            evidenceText: "作者页说明",
            evidenceSummary: "公开证据：作者页说明",
          }),
        ],
      })
    )!;
    expect(conclusion).toContain("有条件适配");
    expect(conclusion).toContain("条件：需打磨接口");
    expect(conclusion).toContain("未满足条件时不能直接安装");
    expect(conclusion).toContain("作者声明");
  });

  it("incompatible：写明“有反证，不适配”，不弱化成“可能装不上”", () => {
    const conclusion = buildPartFitConclusion(
      okOutput({
        items: [baseItem({ fitStatus: "incompatible", evidenceType: "none", evidenceDate: undefined, evidenceText: "" })],
      })
    )!;
    expect(conclusion).toContain("不适配");
    expect(conclusion).toContain("有反证，不适配");
    expect(conclusion).toContain("无记录");
    expect(conclusion).not.toContain("可能装不上");
  });

  it("unverified：写明“仅线索，不得当作兼容”，不得出现“已确认”", () => {
    const conclusion = buildPartFitConclusion(
      okOutput({
        items: [baseItem({ fitStatus: "unverified", evidenceType: "lead", evidenceDate: undefined, evidenceText: "" })],
      })
    )!;
    expect(conclusion).toContain("未确认");
    expect(conclusion).toContain("仅线索，不得当作兼容");
    expect(conclusion).not.toContain("已确认");
  });

  it("按 confirmed > conditional > incompatible > unverified 逐条输出", () => {
    const conclusion = buildPartFitConclusion(
      okOutput({
        items: [
          baseItem({ fitStatus: "unverified", evidenceType: "lead", evidenceDate: undefined, evidenceText: "" }),
          baseItem({ fitStatus: "incompatible", evidenceType: "none", evidenceDate: undefined, evidenceText: "" }),
          baseItem({ fitStatus: "conditional", conditions: "需打磨接口", evidenceType: "author", evidenceDate: undefined }),
          baseItem(),
        ],
      })
    )!;
    const confirmedAt = conclusion.indexOf("已确认");
    const conditionalAt = conclusion.indexOf("有条件适配");
    const incompatibleAt = conclusion.indexOf("有反证，不适配");
    const unverifiedAt = conclusion.indexOf("仅线索，不得当作兼容");
    expect(confirmedAt).toBeGreaterThanOrEqual(0);
    expect(conditionalAt).toBeGreaterThan(confirmedAt);
    expect(incompatibleAt).toBeGreaterThan(conditionalAt);
    expect(unverifiedAt).toBeGreaterThan(incompatibleAt);
  });
});

describe("buildPartFitConclusion 证据类型只认结构化字段", () => {
  it("自由文本里出现“运营实测”但无 row.test → evidenceType=author，结论不得说成运营实测", async () => {
    const out = await findPartFits(
      { kit: "MG-UC-01" },
      deps({
        async queryFits() {
          return [fitRow({ evidence: "运营实测：作者称卡榫吻合" })];
        },
      })
    );
    expect(out.items[0].evidenceType).toBe("author");
    const conclusion = out.conclusion!;
    expect(conclusion).toContain("作者声明");
    expect(conclusion).not.toContain("运营实测");
  });

  it("有合法 test（date+evidence）→ verified，证据正文去前缀且带实测日期", async () => {
    const out = await findPartFits(
      { kit: "MG-UC-01" },
      deps({
        async queryFits() {
          return [fitRow({ test: { date: "2026-12-13", evidence: "运营实测（2026-12-13）：卡榫吻合" } })];
        },
      })
    );
    expect(out.items[0].evidenceType).toBe("verified");
    expect(out.items[0].evidenceDate).toBe("2026-12-13");
    expect(out.items[0].evidenceText).toBe("卡榫吻合");
    const conclusion = out.conclusion!;
    expect(conclusion).toContain("运营实测");
    expect(conclusion).toContain("2026-12-13");
    expect(conclusion).toContain("卡榫吻合");
  });

  it("test 日期不合法 → 不算 verified（沿用 DATE 校验）", async () => {
    const out = await findPartFits(
      { kit: "MG-UC-01" },
      deps({
        async queryFits() {
          return [fitRow({ test: { date: "2026/12/13", evidence: "卡榫吻合" } })];
        },
      })
    );
    expect(out.items[0].evidenceType).not.toBe("verified");
    expect(out.items[0].evidenceDate).toBeUndefined();
  });
});

describe("buildPartFitConclusion empty：三种原因区分，且“没有记录≠不适配”", () => {
  it("找不到机体", async () => {
    const out = await findPartFits({ kit: "不存在的机体" }, deps());
    expect(out.status).toBe("empty");
    const conclusion = out.conclusion!;
    expect(conclusion).toContain("机体目录里没有找到匹配的机体");
    expect(conclusion).toContain("没有记录不等于不适配");
  });

  it("找不到改件", async () => {
    const out = await findPartFits(
      { part: "不存在的改件" },
      deps({
        async searchPublishedParts() {
          return [];
        },
      })
    );
    expect(out.status).toBe("empty");
    const conclusion = out.conclusion!;
    expect(conclusion).toContain("已发布改件里没有找到匹配的改件");
    expect(conclusion).toContain("没有记录不等于不适配");
  });

  it("找到双方但没有公开适配记录", async () => {
    const out = await findPartFits(
      { kit: "MG-UC-01" },
      deps({
        async queryFits() {
          return [];
        },
      })
    );
    expect(out.status).toBe("empty");
    expect(out.kit?.name).toBe("独角兽高达");
    const conclusion = out.conclusion!;
    expect(conclusion).toContain("没有对应的已发布适配记录");
    expect(conclusion).toContain("独角兽高达");
    expect(conclusion).toContain("没有记录不等于不适配");
  });
});

describe("buildPartFitConclusion ambiguous：只列候选，不认定身份", () => {
  it("最多列 3 个候选并要求用户确认", () => {
    const choices = ["候选甲", "候选乙", "候选丙", "候选丁", "候选戊"].map((label, index) => ({
      kind: "kit" as const,
      id: `kit00000000000${index + 1}`,
      label,
    }));
    const conclusion = buildPartFitConclusion(
      okOutput({ status: "ambiguous", items: [], choices })
    )!;
    expect(conclusion).toContain("需要你确认");
    expect(conclusion).toContain("候选甲");
    expect(conclusion).toContain("候选乙");
    expect(conclusion).toContain("候选丙");
    expect(conclusion).not.toContain("候选丁");
    expect(conclusion).not.toContain("候选戊");
    expect(conclusion).toContain("只列前 3 个");
    expect(conclusion).not.toContain("已确认");
  });

  it("真实模糊命中 → ambiguous + 候选（不猜选）", async () => {
    const out = await findPartFits({ kit: "独角兽" }, deps());
    expect(out.status).toBe("ambiguous");
    expect(out.conclusion).toBeTruthy();
    expect(out.conclusion).toContain("确认");
  });
});

describe("buildPartFitConclusion 边界与文本规则", () => {
  it("unavailable → null（交回模型/既有收尾）", async () => {
    const out = await findPartFits(
      { kit: "扎古 II" },
      deps({
        async queryFits() {
          throw new Error("ECONNREFUSED");
        },
      })
    );
    expect(out.status).toBe("unavailable");
    expect(out.conclusion).toBeUndefined();
    expect(buildPartFitConclusion({ status: "unavailable", items: [], disclaimer: "x" })).toBeNull();
  });

  it("ok 但没有 items → null（没有可输出内容）", () => {
    expect(buildPartFitConclusion(okOutput({ items: [] }))).toBeNull();
  });

  it("argsSwapped 时结论身份正确，且不暴露内部实现", async () => {
    const out = await findPartFits(
      { kit: PART_SWAP, part: KIT_SWAP },
      deps({
        async listKits() {
          return [{ id: KIT_SWAP, name: "独角兽高达", grade: "MG", scale: "1/100", aliases: [] }];
        },
        async searchPublishedParts(query: string) {
          return query === PART_SWAP ? [{ id: PART_SWAP, title: "浮游炮改件", status: "published" }] : [];
        },
        async queryFits() {
          return [fitRow({ partId: PART_SWAP, kitId: KIT_SWAP, test: { date: "2026-12-13", evidence: "卡榫吻合" } })];
        },
      })
    );
    expect(out.status).toBe("ok");
    expect(out.argsSwapped).toBe(true);
    const conclusion = out.conclusion!;
    expect(conclusion).toContain("独角兽高达 ↔ 浮游炮改件");
    expect(conclusion).not.toContain("对调");
    expect(conclusion).not.toContain("参数");
    expect(conclusion).not.toContain("argsSwapped");
    /* 详情链接里的 id 是站内路由本身，不属于“暴露内部实现”；这里只锁实现词 */
    expect(conclusion).not.toContain("入参");
  });

  it("≤1200 字、无 [S#] 引用标记、无 emoji", () => {
    const items = Array.from({ length: 20 }, (_, index) =>
      baseItem({
        partTitle: `超长改件标题编号${index}${"甲".repeat(60)}`,
        conditions: "需打磨接口并重新打印卡榫",
        evidenceType: "verified",
        evidenceDate: "2026-12-13",
        evidenceText: `卡榫吻合[S${index + 1}]${"乙".repeat(120)}🔥`,
        identity: {
          kitName: "独角兽高达",
          kitId: KIT_ID,
          partTitle: `超长改件标题编号${index}`,
          partId: PART_ID,
        },
      })
    );
    const conclusion = buildPartFitConclusion(okOutput({ items }))!;
    expect(conclusion.length).toBeLessThanOrEqual(1200);
    expect(conclusion).not.toMatch(/\[S\d+\]/);
    expect(conclusion).not.toMatch(/[\u{1F300}-\u{1FAFF}]/u);
    expect(conclusion).toContain("另有");
  });
});
