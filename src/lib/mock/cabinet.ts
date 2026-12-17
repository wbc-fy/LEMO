/**
 * Mock 数据 —— 数字展柜（实体藏品 / 虚拟收藏 / 收藏集）
 * 规划 §04：同一型号支持多盒独立记录；实体与虚拟严格分区，不合并计算。
 * 字段组合规则（本文件全部数据通用）：
 *   id 前缀约定 —— om* 当前用户实体藏品 / pm* 其他玩家公开藏品 / vc* 虚拟收藏 /
 *     set* 收藏集 / ach* 成就；收藏集内 block id（b*）与心愿 id（w*）各集独立编号可重复；
 *   ownerId 归属 —— om 系 / vc 系 / set1 / set3 归 CURRENT_USER_ID（suzaku），
 *     pm 系与 set2 归他人
 *     （u3 qingfeng 为主、u2 一条），用于 /u/[handle] 主页与广场的他人数据演示；
 *   cover —— 双色渐变 + emoji 占位（演示期无真实图床），色系跟随型号题材
 *     （机甲蓝 / 军模土黄 / GK 红 / 舰船靛蓝），与帖子 mock 的封面同源同风格；
 *   时间字段 —— addedAt/completedAt/updatedAt 均为带 +08:00 时区的 ISO 8601，
 *     取值围绕演示叙事时间线 2026 年 2–10 月铺排，保证"最近添加"排序有层次；
 *   status —— 四值枚举（display 收藏展示/reserved 预定中/stash 堆积中/done 已完成，
 *     收藏展示居首）每组数据都尽量覆盖，供展柜状态筛选与进度条两种形态的 UI 演示
 *     （旧"制作中"存量并入堆积中，progress 字段保留）；
 *   price —— 入手价格（元）梯度分布（89–999），供"按入手价格排序"演示。
 */
import type { CollectionSet, OwnedModel, VirtualCollectible } from "../types";
import { CURRENT_USER_ID } from "./users";

/* ---------- 实体藏品（当前用户 u1）：11 条覆盖四种状态，om3 为同型号两盒的多盒用例、om11 为预定中用例 ---------- */
export const mockOwnedModels: OwnedModel[] = [
  {
    id: "om1",
    kitId: "k1",
    marketPartIds: [],
    ownerId: CURRENT_USER_ID,
    modelName: "星空侦察机甲 LM-01",
    brand: "乐模",
    status: "done",
    cover: { url: "/toolbox/lm01-preview.webp", gradient: ["#1e3a8a", "#60a5fa"], emoji: "🤖" },
    addedAt: "2026-08-02T10:00:00+08:00",
    boxes: 1,
    price: 299,
    note: "素组完成，水口二次剪法处理，肩部接缝打磨。",
    craftNote: "肩甲接缝用薄胶+打磨膏处理，胸口散热口补了金属色。整体保持素组质感。",
    buildLog: ["2026-09-20 开盒检查板件", "2026-10-01 躯干完成", "2026-10-14 全部完成并拍照"],
  },
  {
    id: "om2",
    ownerId: CURRENT_USER_ID,
    modelName: "沙漠巡逻坦克 Type-7",
    brand: "军模老厂",
    status: "stash",
    cover: { gradient: ["#78350f", "#d97706"], emoji: "🛞" },
    addedAt: "2026-09-10T10:00:00+08:00",
    boxes: 1,
    price: 189,
    progress: 45,
    note: "底盘已拼装，等待旧化教程更新后继续。",
    craftNote: "底盘悬挂按说明书直做，车体装甲先假组确认缝隙再上胶。",
    buildLog: ["2026-10-05 底盘与悬挂完成", "2026-10-12 车体上装甲 45%"],
  },
  {
    id: "om3",
    ownerId: CURRENT_USER_ID,
    modelName: "苍蓝猎手 可动机甲",
    brand: "星河重工",
    status: "stash",
    cover: { url: "/cabinet/blue.webp", gradient: ["#0c4a6e", "#38bdf8"], emoji: "🔱" },
    addedAt: "2026-09-28T10:00:00+08:00",
    boxes: 2, // 同型号两盒：合并显示数量，也可逐件展开管理
    price: 459,
    note: "限定版 ×2，一盒自拼一盒收藏。",
  },
  {
    id: "om4",
    ownerId: CURRENT_USER_ID,
    modelName: "古代武将像 GK 1/8",
    brand: "原型堂",
    status: "stash",
    cover: { gradient: ["#7f1d1d", "#dc2626"], emoji: "🗡️" },
    addedAt: "2026-07-15T10:00:00+08:00",
    boxes: 1,
    price: 680,
    note: "树脂件，需要整修气泡，暂缓开工。",
  },
  {
    id: "om5",
    ownerId: CURRENT_USER_ID,
    modelName: "赤红彗星 高速型",
    brand: "星河重工",
    status: "done",
    cover: { url: "/cabinet/comet.webp", gradient: ["#991b1b", "#f87171"], emoji: "☄️" },
    addedAt: "2026-05-20T10:00:00+08:00",
    boxes: 1,
    price: 259,
    note: "渗线+水贴，第一台认真做的机甲。",
  },
  {
    id: "om6",
    ownerId: CURRENT_USER_ID,
    modelName: "1/64 民用跑车 珠光白",
    brand: "车迷坊",
    status: "stash",
    cover: { url: "/cabinet/gt.webp", gradient: ["#334155", "#cbd5e1"], emoji: "🏎️" },
    addedAt: "2026-10-01T10:00:00+08:00",
    boxes: 1,
    price: 89,
    progress: 20,
  },
  {
    id: "om7",
    ownerId: CURRENT_USER_ID,
    modelName: "雪原侦察兵 1/35",
    brand: "军模老厂",
    status: "stash",
    cover: { gradient: ["#475569", "#e2e8f0"], emoji: "🎿" },
    addedAt: "2026-06-18T10:00:00+08:00",
    boxes: 1,
    price: 128,
  },
  {
    id: "om8",
    ownerId: CURRENT_USER_ID,
    modelName: "星海巡洋舰 典藏版",
    brand: "星河重工",
    status: "display",
    cover: { gradient: ["#312e81", "#a5b4fc"], emoji: "🛸" },
    addedAt: "2026-04-02T10:00:00+08:00",
    boxes: 1,
    price: 999,
    note: "典藏版未开封收藏，仅展示盒绘。",
  },
  {
    id: "om9",
    ownerId: CURRENT_USER_ID,
    modelName: "机甲娘 试作型手办",
    brand: "喵匠手作",
    status: "display",
    cover: { gradient: ["#701a75", "#e879f9"], emoji: "🦾" },
    addedAt: "2026-03-08T10:00:00+08:00",
    boxes: 1,
    price: 760,
    note: "成品手办，展示中。",
  },
  {
    id: "om10",
    ownerId: CURRENT_USER_ID,
    modelName: "丛林运输半履带车",
    brand: "军模老厂",
    status: "done",
    cover: { gradient: ["#365314", "#84cc16"], emoji: "🌿" },
    addedAt: "2026-02-11T10:00:00+08:00",
    boxes: 1,
    price: 158,
  },
  {
    id: "om11",
    ownerId: CURRENT_USER_ID,
    modelName: "和风武士姬 1/7 预订版",
    brand: "樱工房",
    status: "reserved",
    cover: { url: "/cabinet/samurai.webp", gradient: ["#831843", "#fbcfe8"], emoji: "🌸" },
    addedAt: "2026-10-16T10:00:00+08:00",
    boxes: 1,
    price: 860,
    note: "预订尾款已付，预计年底发货。",
  },
];

/* ---------- 其他玩家的公开藏品（/u/[handle] 演示）：pm1-4 归 u3、pm5 归 u2，
   型号刻意与当前用户藏品部分重合（武将像/苍蓝猎手/坦克），演示"同型号不同玩家" ---------- */
export const mockPublicModels: OwnedModel[] = [
  {
    id: "pm1",
    ownerId: "u3",
    modelName: "古代武将像 GK 1/8",
    brand: "原型堂",
    status: "done",
    cover: { gradient: ["#7f1d1d", "#fca5a5"], emoji: "🗡️" },
    addedAt: "2026-09-30T10:00:00+08:00",
    boxes: 1,
    price: 680,
  },
  {
    id: "pm2",
    ownerId: "u3",
    modelName: "和风武士姬 1/7",
    brand: "樱工房",
    status: "display",
    cover: { gradient: ["#9d174d", "#f9a8d4"], emoji: "🌸" },
    addedAt: "2026-08-08T10:00:00+08:00",
    boxes: 1,
    price: 860,
  },
  {
    id: "pm3",
    ownerId: "u3",
    modelName: "蒸汽朋克飞空艇",
    brand: "黄铜社",
    status: "stash",
    cover: { gradient: ["#713f12", "#fcd34d"], emoji: "🎈" },
    addedAt: "2026-10-02T10:00:00+08:00",
    boxes: 1,
    price: 520,
    progress: 60,
  },
  {
    id: "pm4",
    ownerId: "u3",
    modelName: "苍蓝猎手 可动机甲",
    brand: "星河重工",
    status: "stash",
    cover: { gradient: ["#0c4a6e", "#7dd3fc"], emoji: "🔱" },
    addedAt: "2026-09-15T10:00:00+08:00",
    boxes: 1,
    price: 459,
  },
  {
    id: "pm5",
    ownerId: "u2",
    modelName: "沙漠巡逻坦克 Type-7",
    brand: "军模老厂",
    status: "done",
    cover: { gradient: ["#78350f", "#fbbf24"], emoji: "🛞" },
    addedAt: "2026-09-01T10:00:00+08:00",
    boxes: 1,
    price: 189,
  },
];

/* ---------- 虚拟收藏（预拼装完成生成，不冒充实体拥有）：modelId 指向 builds mock 的型号，
   achievementIds 挂载下方成就表；两条分别覆盖快速/自由两种完成模式 ---------- */
export const mockVirtualCollectibles: VirtualCollectible[] = [
  {
    id: "vc1",
    ownerId: CURRENT_USER_ID,
    modelName: "星空侦察机甲 LM-01",
    modelId: "lm01",
    mode: "quick",
    completedAt: "2026-10-10T20:30:00+08:00",
    cover: { gradient: ["#3730a3", "#818cf8"], emoji: "🛰️" },
    achievementIds: ["ach1", "ach2"],
  },
  {
    id: "vc2",
    ownerId: CURRENT_USER_ID,
    modelName: "沙漠巡逻坦克 Type-7",
    modelId: "lm02",
    mode: "free",
    completedAt: "2026-10-12T15:00:00+08:00",
    cover: { gradient: ["#92400e", "#f59e0b"], emoji: "🏜️" },
    achievementIds: ["ach3"],
  },
];

/* ---------- 成就（预拼装完成时按模式/行为派生发放；ach1-3 已被上方虚拟收藏挂载） ---------- */
export const mockAchievements = [
  { id: "ach1", name: "初次预拼装", desc: "第一次完成 3D 预拼装", icon: "🥇" },
  { id: "ach2", name: "速度组装手", desc: "以 4× 速度完成快速预拼装", icon: "⚡" },
  { id: "ach3", name: "自由模式大师", desc: "在自由模式下手动完成全部步骤", icon: "🛠️" },
  { id: "ach4", name: "水口观察员", desc: "查看过全部零件的水口标注", icon: "🔍" },
];

/* ---------- 收藏集（展柜内创作功能，纵向模块编排）：set1/set3 归当前用户（set3 为未公开草稿，
   演示 isPublic=false 仅自己可见），set2 归 u3；set1 的 blocks 依次用到六种块型
   （title/paragraph/models/divider/banner/wishlist），是块型枚举的全覆盖演示样本 ---------- */
export const mockCollectionSets: CollectionSet[] = [
  {
    id: "set1",
    ownerId: CURRENT_USER_ID,
    ownerHandle: "suzaku",
    title: "我的机甲之路",
    subtitle: "从第一台素组到现在的成长记录",
    cover: { gradient: ["#1e3a8a", "#60a5fa"], emoji: "🤖" },
    updatedAt: "2026-10-15T22:00:00+08:00",
    isPublic: true,
    blocks: [
      { id: "b1", kind: "title", text: "第一章 · 入坑" },
      {
        id: "b2",
        kind: "paragraph",
        text: "2026 年初买了第一台赤红彗星，剪水口剪得坑坑洼洼，但完成那天的快乐记到现在。",
      },
      { id: "b3", kind: "models", modelIds: ["om5"] },
      { id: "b4", kind: "divider" },
      { id: "b5", kind: "title", text: "第二章 · 认真起来" },
      {
        id: "b6",
        kind: "paragraph",
        text: "LM-01 是我第一台在乐模工作台预拼装过的模型：先看板件分割和水口位置，再动手，返工少了很多。",
      },
      { id: "b7", kind: "models", modelIds: ["om1", "om3"] },
      { id: "b8", kind: "banner", cover: { gradient: ["#0c4a6e", "#38bdf8"], emoji: "🌌" } },
      { id: "b9", kind: "divider" },
      { id: "b10", kind: "title", text: "第三章 · 下一步的心愿" },
      {
        id: "b11",
        kind: "paragraph",
        text: "还没到手、但已经列入计划的型号 —— 心愿单督促我把堆积拼完再买新的。",
      },
      {
        id: "b12",
        kind: "wishlist",
        wishes: [
          {
            id: "w1",
            modelName: "星海巡洋舰 旗舰版",
            brand: "星河重工",
            cover: { gradient: ["#312e81", "#a5b4fc"], emoji: "🛸" },
            note: "等年底再版，先在工作台预拼一遍试试体量",
          },
          {
            id: "w2",
            modelName: "和风武士姬 1/7 全涂装版",
            brand: "樱工房",
            cover: { gradient: ["#9d174d", "#f9a8d4"], emoji: "🌸" },
            note: "拼完手头堆积就入手，作为给自己的奖励",
          },
          {
            id: "w3",
            modelName: "蒸汽朋克飞空艇",
            brand: "黄铜社",
            cover: { gradient: ["#713f12", "#fcd34d"], emoji: "🎈" },
            note: "看过清风明月选手的制作日志，种草了",
          },
        ],
      },
    ],
  },
  {
    id: "set2",
    ownerId: "u3",
    ownerHandle: "qingfeng",
    title: "武将像制作全记录",
    subtitle: "三个月全涂过程的章节化整理",
    cover: { gradient: ["#7f1d1d", "#dc2626"], emoji: "⚔️" },
    updatedAt: "2026-10-12T18:00:00+08:00",
    isPublic: true,
    blocks: [
      { id: "b1", kind: "title", text: "开篇 · 原型修整" },
      { id: "b2", kind: "paragraph", text: "树脂件气泡整修与打底，是全涂最枯燥也最关键的一步。" },
      { id: "b3", kind: "models", modelIds: ["pm1"] },
      { id: "b4", kind: "divider" },
      { id: "b5", kind: "title", text: "铠甲 · 金属色" },
      { id: "b6", kind: "paragraph", text: "黑底 + 银干扫 + 局部渍洗，做出使用痕迹。" },
    ],
  },
  {
    id: "set3",
    ownerId: CURRENT_USER_ID,
    ownerHandle: "suzaku",
    title: "待开工清单（草稿）",
    subtitle: "下一台拼哪个？投票中",
    cover: { gradient: ["#475569", "#94a3b8"], emoji: "📦" },
    updatedAt: "2026-10-08T21:00:00+08:00",
    isPublic: false, // 未公开草稿
    blocks: [
      { id: "b1", kind: "title", text: "候选堆积" },
      { id: "b2", kind: "models", modelIds: ["om4", "om7"] },
    ],
  },
];

/** 按 ID 查收藏集 */
export function findSetById(id: string): CollectionSet | undefined {
  return mockCollectionSets.find((s) => s.id === id);
}
