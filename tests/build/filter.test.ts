/**
 * 预拼装筛选状态机契约测试（src/features/build/filter.ts）
 * 断言物（11-03 王睿第七轮定稿）：
 * - 五枚并列，「改件/品牌/看过/我的收藏」四枚互斥（同时只能一枚）
 * - 「全部」两层含义分开：顶层那枚 = 两库全部混排；库内面板那枚 = 本库全部（不回混排）
 * - 细分档只筛选，不顶替 chip 上的库名；选完面板自收
 * - 切库不清对方档（各库独立记忆），顶层「全部」是总清出口
 * - 深链只认品类轴上的值（未知值不锁档，避免落进空分类死角）
 * 第五轮前的三个缺陷（点「看过」静默关掉改件库 / 面板空档无复位落点 / 深链锁空库）在此上锁。
 */
import { describe, expect, it } from "vitest";
import {
  ALL,
  BRAND,
  FAVORITES,
  MINE,
  PANEL_ALL,
  PARTS,
  activeCat,
  filterReducer,
  initialFilter,
  modelsVisible,
  panelActiveKey,
  partsVisible,
} from "../../src/features/build/filter";

const S = () => initialFilter();
/** 走 UI 真实路径：先点模块 chip（开面板），再点面板里的档 */
const openLib = (lib: typeof PARTS | typeof BRAND) => filterReducer(S(), { type: "pick-view", view: lib });
const pick = (s: ReturnType<typeof S>, lib: typeof PARTS | typeof BRAND, value: string) =>
  filterReducer(s, { type: "pick-category", lib, value });

describe("「全部」的两层含义", () => {
  it("顶层「全部」= 两库都出，且清空两库细分档", () => {
    let s = pick(openLib(PARTS), PARTS, "军事");
    s = filterReducer(s, { type: "pick-view", view: ALL });
    expect(s).toEqual({ view: ALL, partsCat: "", brandCat: "", panel: false });
    expect(modelsVisible(s)).toBe(true);
    expect(partsVisible(s)).toBe(true);
  });
  it("库内面板的「全部」= 本库全部（view 不变、不回混排）", () => {
    let s = pick(openLib(PARTS), PARTS, "军事");
    expect(s.partsCat).toBe("军事");
    s = pick(s, PARTS, PANEL_ALL);
    expect(s.view).toBe(PARTS);
    expect(s.partsCat).toBe("");
    expect(s.panel).toBe(false);
    expect(modelsVisible(s)).toBe(false); // 仍在改件库内，型号不出
    expect(partsVisible(s)).toBe(true);
  });
});

describe("四枚模块互斥 + 细分档不顶替库名", () => {
  it("初始态：顶层全部、两库都出", () => {
    const s = S();
    expect(s.view).toBe(ALL);
    expect(modelsVisible(s)).toBe(true);
    expect(partsVisible(s)).toBe(true);
  });
  it("选细分档 → 面板自收、view 保持该库、档记在该库上", () => {
    const s = pick(openLib(PARTS), PARTS, "高达/机甲");
    expect(s).toMatchObject({ view: PARTS, partsCat: "高达/机甲", brandCat: "", panel: false });
    /* chip 文案由 view 决定，与档无关（UI 侧渲染 PARTS/BRAND 常量） */
    expect(activeCat(s)).toBe("高达/机甲");
    expect(panelActiveKey(s)).toBe("高达/机甲");
  });
  it("再点同一枚库 chip = 只开/收面板，选中态与档都不变", () => {
    let s = pick(openLib(PARTS), PARTS, "军事");
    s = filterReducer(s, { type: "pick-view", view: PARTS });
    expect(s).toMatchObject({ view: PARTS, partsCat: "军事", panel: true });
    s = filterReducer(s, { type: "pick-view", view: PARTS });
    expect(s.panel).toBe(false);
    expect(partsVisible(s)).toBe(true);
  });
  it("切库：两库的细分档各自独立保留（回看时还是上次那档）", () => {
    let s = pick(openLib(PARTS), PARTS, "军事");
    s = filterReducer(s, { type: "pick-view", view: BRAND });
    expect(s).toMatchObject({ view: BRAND, partsCat: "军事", brandCat: "", panel: true });
    expect(partsVisible(s)).toBe(false);
    expect(modelsVisible(s)).toBe(true);
    s = filterReducer(s, { type: "pick-view", view: PARTS });
    expect(s).toMatchObject({ view: PARTS, partsCat: "军事", panel: true });
    /* 顶层「全部」才是总清 */
    s = filterReducer(s, { type: "pick-view", view: ALL });
    expect(s).toMatchObject({ view: ALL, partsCat: "", brandCat: "" });
  });
  it("看过 / 我的收藏：两库档一并清空，只剩型号、没有面板", () => {
    for (const v of [MINE, FAVORITES] as const) {
      const r = filterReducer(pick(openLib(BRAND), BRAND, "汽车"), { type: "pick-view", view: v });
      expect(r).toMatchObject({ partsCat: "", brandCat: "", panel: false, view: v });
      expect(partsVisible(r)).toBe(false);
      expect(modelsVisible(r)).toBe(true);
    }
  });
  it("任何时刻只有一枚处于选中态（view 单值即真相）", () => {
    const seq = [ALL, PARTS, BRAND, MINE, FAVORITES, ALL] as const;
    let s = S();
    for (const view of seq) {
      s = filterReducer(s, { type: "pick-view", view });
      expect(s.view).toBe(view);
    }
  });
});

describe("分类面板（改件 / 品牌各一套，同一条品类轴）", () => {
  it("切到某库即浮出面板；另一库的面板不会同时开（panel 单布尔 + view 单值）", () => {
    const s = filterReducer(openLib(PARTS), { type: "pick-view", view: BRAND });
    expect(s.panel).toBe(true);
    expect(s.view).toBe(BRAND); /* view 已是品牌 → 面板内容只会是品牌档，不存在双面板 */
  });
  it("跨库投递被拒绝（改件库里收品牌面板发来的档 = 状态不变）", () => {
    const s = pick(openLib(PARTS), BRAND, "军事");
    expect(s).toMatchObject({ view: PARTS, partsCat: "", brandCat: "", panel: true });
  });
  it("看过/收藏档没有面板（view 不是两库时 panel 恒 false）", () => {
    const s = filterReducer(S(), { type: "pick-view", view: MINE });
    expect(s.panel).toBe(false);
    expect(panelActiveKey(s)).toBe(PANEL_ALL);
    expect(activeCat(s)).toBe("");
  });
  it("再点已选中的「看过」= 回顶层全部，不会把 panel 置真（状态泄漏上锁）", () => {
    const s = filterReducer(
      filterReducer(S(), { type: "pick-view", view: MINE }),
      { type: "pick-view", view: MINE }
    );
    expect(s).toEqual({ view: ALL, partsCat: "", brandCat: "", panel: false });
  });
  it("不变量：panel 为真时 view 必是改件或品牌", () => {
    const seq: Parameters<typeof filterReducer>[1][] = [
      { type: "pick-view", view: PARTS },
      { type: "pick-view", view: MINE },
      { type: "pick-view", view: MINE },
      { type: "pick-view", view: FAVORITES },
      { type: "pick-view", view: BRAND },
      { type: "pick-category", lib: BRAND, value: "军事" },
      { type: "pick-view", view: ALL },
    ];
    let s = S();
    for (const a of seq) {
      s = filterReducer(s, a);
      if (s.panel) expect([PARTS, BRAND]).toContain(s.view);
    }
  });
});

describe("深链初始态", () => {
  it("带品类 + lib=改件 → 落到改件库该档（型号不出、面板不自动开）", () => {
    const s = initialFilter("军事", PARTS);
    expect(s).toMatchObject({ view: PARTS, partsCat: "军事", brandCat: "", panel: false });
    expect(modelsVisible(s)).toBe(false);
    expect(partsVisible(s)).toBe(true);
  });
  it("lib=改件但改件域关闭 → 退回品牌库（不落进不存在的模块）", () => {
    const s = initialFilter("军事", PARTS, false);
    expect(s.view).toBe(BRAND);
    expect(s.brandCat).toBe("军事");
    expect(s.partsCat).toBe("");
  });
  it("无品类 = 顶层全部混排", () => {
    expect(initialFilter(undefined, PARTS)).toEqual({ view: ALL, partsCat: "", brandCat: "", panel: false });
  });
});

describe("filterReducer：B3 返回保持 restore", () => {
  it("整态恢复且面板收回（快照不 carry 展开态）", () => {
    const saved = { view: "改件" as const, partsCat: "机娘", brandCat: "高达/机甲", panel: true };
    const out = filterReducer(initialFilter(), { type: "restore", state: saved });
    expect(out).toEqual({ view: "改件", partsCat: "机娘", brandCat: "高达/机甲", panel: false });
  });
});
