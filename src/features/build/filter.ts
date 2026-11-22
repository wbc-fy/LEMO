/**
 * 预拼装列表筛选状态机（纯函数，ModelList.tsx 消费；单测见 tests/build/filter.test.ts）
 *
 * 语义（11-03 王睿第七轮定稿，修正第五/六轮的两处理解偏差）：
 * - 顶部五枚：`全部 / 改件 / 品牌 / 看过 / 我的收藏`，**四枚模块互斥**（同时只能一枚）。
 * - 「全部」有两层，含义不同：
 *   · 顶层那枚「全部」= **两个库的全部内容**混排（并清掉两库的细分档）；
 *   · 改件/品牌面板里那枚「全部」= **本库的全部**（只清本库档，不回混排）。
 * - 细分档是"库下面的筛选"，**不顶替库名**：chip 恒显示「改件」/「品牌」，
 *   选完档面板自己收回、画面回到该库；再点该库 chip = 重开面板换档或点「全部」。
 * - 两库的细分档**各自独立记忆**（切库不清对方），顶层「全部」是总清出口。
 * - 改件与品牌共用同一根品类轴（高达/机甲、机娘、手办/雕像、军事、汽车、原创）。
 * - 「看过」= 本机有拼装存档的型号；「我的收藏」= 点亮过星标的型号。两者只作用于型号。
 *
 * 状态机为什么抽出来：第五轮前三个缺陷（点「我的」把改件库静默关掉、面板空档无复位落点、
 * 深链锁进空库）全部出自"chip 各自 set 多个变量、谁在看哪库没有唯一真相"。
 */

export const ALL = "全部";
export const PARTS = "改件";
export const BRAND = "品牌";
export const MINE = "看过";
export const FAVORITES = "我的收藏";

/** 五枚互斥档（view 的取值域） */
export type View = typeof ALL | typeof PARTS | typeof BRAND | typeof MINE | typeof FAVORITES;
/** 有分类面板的两档 */
export type PanelView = typeof PARTS | typeof BRAND;

/** 面板内「全部」档的 key（= 本库全部，不是两库混排） */
export const PANEL_ALL = "@all";

export interface FilterState {
  /** 当前模块（四枚互斥 + 顶层全部） */
  view: View;
  /** 改件品类档（空 = 本库全部） */
  partsCat: string;
  /** 品牌品类档（空 = 本库全部） */
  brandCat: string;
  /** 分类面板是否展开（只在 view 为改件/品牌时有意义） */
  panel: boolean;
}

/**
 * 深链初始态：`?cat=<品类>&lib=改件|品牌` 落到某一库的某一细分档。
 * @param cat 品类名（须属于品类轴，调用侧已校验；未知值不锁档，直接给混排初始态）
 * @param lib 落哪个库（PARTS | BRAND，默认 BRAND）
 * @param partsEnabled 改件域开关（flag=false 时不允许落进并不存在的改件模块）
 */
export function initialFilter(cat?: string, lib: PanelView = BRAND, partsEnabled = true): FilterState {
  if (!cat) return { view: ALL, partsCat: "", brandCat: "", panel: false };
  const wantParts = lib === PARTS && partsEnabled;
  return {
    view: wantParts ? PARTS : BRAND,
    partsCat: wantParts ? cat : "",
    brandCat: wantParts ? "" : cat,
    panel: false,
  };
}

export type FilterAction =
  | { type: "reset" }
  | { type: "pick-view"; view: View }
  | { type: "pick-category"; lib: PanelView; value: string }
  /** B3 返回保持：整态恢复（sessionStorage 快照），不走逐档 dispatch */
  | { type: "restore"; state: FilterState };

/** 该库当前的细分档（读态唯一入口，避免 UI 各处自己拼判断） */
export function activeCat(state: FilterState): string {
  if (state.view === PARTS) return state.partsCat;
  if (state.view === BRAND) return state.brandCat;
  return "";
}

export function filterReducer(state: FilterState, action: FilterAction): FilterState {
  switch (action.type) {
    case "reset":
      return { view: ALL, partsCat: "", brandCat: "", panel: false };

    case "restore":
      return { ...action.state, panel: false };

    case "pick-view": {
      /* 顶层「全部」= 两库混排：清掉两库细分档 */
      if (action.view === ALL) {
        return { view: ALL, partsCat: "", brandCat: "", panel: false };
      }
      /* 再点已选中的库 = 只开/收该库的细分面板（回混排请点顶层「全部」，
         出口只留一个，避免"同一个动作在不同状态下含义不同"）；
         「看过」「我的收藏」没有面板，再点直接回顶层「全部」——
         否则 panel 位会在无面板的档上被置真（状态泄漏，UI 靠 view 兜住才没露馅） */
      if (action.view === state.view) {
        if (action.view === PARTS || action.view === BRAND) {
          return { ...state, panel: !state.panel };
        }
        return { view: ALL, partsCat: "", brandCat: "", panel: false };
      }
      /* 「看过」「我的收藏」是型号专属档：没有面板，两库档一并清 */
      if (action.view === MINE || action.view === FAVORITES) {
        return { view: action.view, partsCat: "", brandCat: "", panel: false };
      }
      /* 切到某个库：浮出该库面板。两库的细分档各自保留（独立记忆）——
         回看时还是上次那一档；跨库投递由 pick-category 的守卫挡住 */
      return { ...state, view: action.view, panel: true };
    }

    case "pick-category": {
      const lib = action.lib;
      /* 只接受"当前模块自己的面板"发来的档——跨库投递直接忽略，
         否则会出现 view=改件 却带着品牌档的自相矛盾状态 */
      if (state.view !== lib) return state;
      /* 面板内「全部」= 本库全部（清掉细分档），不回两库混排；面板收回 */
      if (action.value === PANEL_ALL) {
        return {
          ...state,
          panel: false,
          partsCat: lib === PARTS ? "" : state.partsCat,
          brandCat: lib === BRAND ? "" : state.brandCat,
        };
      }
      /* 选细分档：只改本库的档（chip 不被顶替），**面板自行收回**、画面回到该库 */
      return {
        ...state,
        panel: false,
        partsCat: lib === PARTS ? action.value : state.partsCat,
        brandCat: lib === BRAND ? action.value : state.brandCat,
      };
    }
  }
}

/** 型号是否出卡：改件模块独占时不出 */
export function modelsVisible(state: FilterState): boolean {
  return state.view !== PARTS;
}

/** 改件是否出卡：品牌/看过/收藏模块独占时不出 */
export function partsVisible(state: FilterState): boolean {
  return state.view === ALL || state.view === PARTS;
}

/** 当前面板该亮哪一档（未选细分档时亮「本库全部」） */
export function panelActiveKey(state: FilterState): string {
  return activeCat(state) || PANEL_ALL;
}
