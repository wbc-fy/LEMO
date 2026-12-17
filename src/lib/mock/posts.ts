/**
 * Mock 数据 —— 论坛帖子与广场内容
 * 规范 §08.1：论坛是原始内容与讨论场所；广场是精选展示层。
 * 同一帖子共用 ID / 点赞 / 评论，不重复创建独立内容。
 * 广告帖（isAd）只允许出现在广场流，且必须带"广告/赞助"标识。
 * 字段组合规则（本文件全部数据通用）：
 *   id 前缀约定 —— ad* 广告帖 / p* 玩家帖 / ads* 广场侧边广告位；
 *     评论 id（c*）在各帖内独立编号可重复；
 *   作者归属 —— authorId 取 users mock 的 u1-u5（玩家）或 orgs mock 的 org*（机构），
 *     广告帖作者恒为机构；authorName/authorAvatar 与对应 mock 保持一致以便主页互跳；
 *   kind 与 covers 联动 —— gallery 必有 covers（1-3 张渐变+emoji 占位，色系贴题材），
 *     text 帖 covers 恒为空数组（列表与详情页据此切换纯文排版）；
 *   跨域联动字段 —— linkedModelId 指向 builds mock 型号（帖子→预拼装入口），
 *     linkedSetIds 指向 cabinet mock 收藏集（帖子→收藏集入口），二者可都不挂；
 *   featured: true 才会进入广场精选层（§08.1），广告帖恒 featured；
 *   时间字段 —— time/lastReplyTime 为带 +08:00 的 ISO 8601，围绕演示叙事时间线
 *     2026-10 上中旬铺排；lastReplyTime 恒 ≥ time 且与末条评论同刻（排序字段自洽）。
 */
import type { AdSlot, Post } from "../types";

export const mockPosts: Post[] = [
  /* ---------- 广告位（仅广场展示，明确标识）：ad1 广告 / ad2 赞助两种标识各一条 ---------- */
  {
    id: "ad1",
    board: "作品展示",
    kind: "gallery",
    title: "【新品首发】星空侦察机甲 LM-02 沙漠涂装版 预售开启",
    authorId: "org1",
    authorName: "星河重工 XINGHE",
    authorAvatar: { gradient: ["#1e3a8a", "#2e65cf"], emoji: "🚀" },
    time: "2026-10-15T10:00:00+08:00",
    lastReplyTime: "2026-10-15T10:00:00+08:00",
    likes: 32,
    views: 1893,
    excerpt: "LM-02 沿用 LM-01 的板件分割设计，新增沙漠迷彩成形色与旧化水贴……",
    covers: [{ gradient: ["#b45309", "#e8c39e"], emoji: "🏜️" }],
    tags: ["新品", "拼装机甲"],
    comments: [],
    isAd: true,
    adLabel: "广告",
    linkedModelId: "lm01",
    featured: true,
  },
  {
    id: "ad2",
    board: "作品展示",
    kind: "gallery",
    title: "【赞助】深镀工作室 × 乐模：LM-01 战损旧化过程全记录",
    authorId: "org3",
    authorName: "深镀涂装工作室",
    authorAvatar: { gradient: ["#0f766e", "#3bb3a1"], emoji: "🎨" },
    time: "2026-10-13T15:30:00+08:00",
    lastReplyTime: "2026-10-14T09:12:00+08:00",
    likes: 87,
    views: 3241,
    excerpt: "从素组到战损：预置阴影、掉漆液用法、水口处理对旧化的影响……",
    covers: [{ gradient: ["#3f3f46", "#a1a1aa"], emoji: "⚙️" }],
    tags: ["涂装", "旧化"],
    comments: [
      { id: "c1", authorName: "喵匠", text: "掉漆液那段讲得太清楚了，收藏！", time: "2026-10-14T09:12:00+08:00" },
    ],
    isAd: true,
    adLabel: "赞助",
    linkedModelId: "lm01",
    featured: true,
  },

  /* ---------- 玩家帖子：p1-p10 覆盖五个板块、gallery/text 两种形态；
     p1/p7 归当前用户 u1（「我」页笔记 tab 的数据源），其余分布 u2-u5；
     跨域联动示例：p1/p5→lm01、p4→lm02、p2→set1、p6→set2 ---------- */
  {
    id: "p1",
    kitId: "k1",
    siteTags: ["乐模 品牌/乐模", "乐模 改件/mp1"],
    board: "作品展示",
    kind: "gallery",
    title: "LM-01 星空侦察机甲 素组完成！第一次认真处理水口",
    authorId: "u1",
    authorName: "朱雀流",
    authorAvatar: { gradient: ["#2e65cf", "#7aa5f0"], emoji: "🦅" },
    time: "2026-10-15T21:40:00+08:00",
    lastReplyTime: "2026-10-16T08:05:00+08:00",
    likes: 156,
    views: 4210,
    favorites: 12,
    excerpt:
      "先在乐模工作台预拼装了一遍，正式动手时心里有底多了。A2 板件的水口位置比较隐蔽，建议二次剪法留一点余量再修……",
    covers: [
      { url: "/toolbox/lm01-preview.webp", gradient: ["#1e3a8a", "#60a5fa"], emoji: "🤖" },
      { gradient: ["#312e81", "#818cf8"], emoji: "✨" },
      { gradient: ["#0c4a6e", "#38bdf8"], emoji: "🔭" },
    ],
    tags: ["素组", "拼装机甲", "水口处理"],
    /* 2026-12-03：演示评论区补作者快照/地域/一条楼中楼，移动端小红书排版
       在本机/离线也能看到完整形态（远程真评论由后端富化，缺字段时安静降级）。 */
    comments: [
      {
        id: "c1",
        authorId: "u4",
        authorName: "拼拼大王",
        authorHandle: "brick-king",
        authorAvatar: { gradient: ["#6b46c1", "#b794f4"], emoji: "👑" },
        location: "北京",
        text: "肩部接缝处理得真干净，学习了",
        time: "2026-10-15T22:10:00+08:00",
      },
      {
        id: "c4",
        authorId: "u1",
        authorName: "朱雀流",
        authorHandle: "suzaku",
        authorAvatar: { gradient: ["#2e65cf", "#7aa5f0"], emoji: "🦅" },
        location: "上海",
        parentId: "c1",
        replyToHandle: "brick-king",
        text: "谢谢！二段剪完再用 1500 目收一下，边缘会顺很多",
        time: "2026-10-15T22:24:00+08:00",
      },
      {
        id: "c2",
        authorId: "u5",
        authorName: "喵匠",
        authorHandle: "miao-jiang",
        authorAvatar: { gradient: ["#c43a3a", "#f08a8a"], emoji: "🐱" },
        location: "广东",
        text: "预拼装看水口位置这招好用，我也试试",
        time: "2026-10-15T23:02:00+08:00",
      },
      {
        id: "c3",
        authorId: "u2",
        authorName: "铁甲马师傅",
        authorHandle: "iron-ma",
        authorAvatar: { gradient: ["#b45309", "#e8a04c"], emoji: "🔧" },
        location: "辽宁",
        text: "下次可以试试渗线，层次感会更强",
        time: "2026-10-16T08:05:00+08:00",
      },
    ],
    linkedModelId: "lm01",
    featured: true,
  },
  {
    id: "p2",
    board: "堆积收藏",
    kind: "gallery",
    title: "整理了一下展柜：42 件藏品里居然有 17 件是堆积……",
    authorId: "u3",
    authorName: "清风明月",
    authorAvatar: { gradient: ["#257a55", "#6fc79a"], emoji: "🍃" },
    time: "2026-10-15T12:00:00+08:00",
    lastReplyTime: "2026-10-15T20:41:00+08:00",
    likes: 243,
    views: 8923,
    excerpt: "用乐模展柜把堆积中/已完成/收藏展示分了区，才发现自己囤了这么多。立个 flag：今年消化 5 盒！",
    covers: [
      { url: "/cabinet/comet.webp", gradient: ["#14532d", "#4ade80"], emoji: "🗄️" },
      { gradient: ["#166534", "#86efac"], emoji: "📦" },
    ],
    tags: ["堆积", "展柜", "收藏管理"],
    comments: [
      {
        id: "c1",
        authorId: "u1",
        authorName: "朱雀流",
        authorHandle: "suzaku",
        authorAvatar: { gradient: ["#2e65cf", "#7aa5f0"], emoji: "🦅" },
        location: "上海",
        text: "堆积是玩家的浪漫（借口）",
        time: "2026-10-15T13:20:00+08:00",
      },
      {
        id: "c2",
        authorId: "u2",
        authorName: "铁甲马师傅",
        authorHandle: "iron-ma",
        authorAvatar: { gradient: ["#b45309", "#e8a04c"], emoji: "🔧" },
        location: "辽宁",
        text: "17 盒算什么，我数过我的有 30+",
        time: "2026-10-15T20:41:00+08:00",
      },
    ],
    linkedSetIds: ["set1"],
    featured: true,
  },
  {
    id: "p3",
    board: "求助问答",
    kind: "text",
    title: "白色零件上的水口发白怎么办？打磨后还是有痕迹",
    authorId: "u5",
    authorName: "喵匠",
    authorAvatar: { gradient: ["#c43a3a", "#f08a8a"], emoji: "🐱" },
    time: "2026-10-16T07:30:00+08:00",
    lastReplyTime: "2026-10-16T09:15:00+08:00",
    likes: 18,
    views: 654,
    excerpt:
      "如题，浅灰色件还好，纯白件剪完水口总有白痕。现在用的是二段剪法+打磨海绵，是不是该上补土？求大佬指点流程。",
    covers: [],
    tags: ["水口", "白痕", "求助"],
    comments: [
      { id: "c1", authorName: "铁甲马师傅", text: "留 0.5mm 余量二次剪，再用 800→1500 目打磨，白痕基本可控", time: "2026-10-16T08:10:00+08:00" },
      { id: "c2", authorName: "深镀涂装工作室", text: "如果之后要喷涂，直接补土盖掉最省事；素组党建议打磨后抛光块收尾", time: "2026-10-16T09:15:00+08:00" },
    ],
  },
  {
    id: "p4",
    board: "制作交流",
    kind: "gallery",
    title: "沙漠巡逻坦克 旧化教程（一）：底盘泥渍制作",
    authorId: "u2",
    authorName: "铁甲马师傅",
    authorAvatar: { gradient: ["#b45309", "#e8a04c"], emoji: "🔧" },
    time: "2026-10-14T19:00:00+08:00",
    lastReplyTime: "2026-10-15T10:33:00+08:00",
    likes: 189,
    views: 5678,
    excerpt: "系列教程第一期，讲底盘泥渍的三层做法：底色渍洗 → 石膏堆泥 → 干扫提亮……",
    covers: [
      { gradient: ["#78350f", "#d97706"], emoji: "🛞" },
      { gradient: ["#713f12", "#ca8a04"], emoji: "🏜️" },
    ],
    tags: ["军事模型", "旧化", "教程"],
    comments: [
      { id: "c1", authorName: "清风明月", text: "等更新！第二篇什么时候发", time: "2026-10-15T10:33:00+08:00" },
    ],
    linkedModelId: "lm02",
    featured: true,
  },
  {
    id: "p5",
    board: "模型讨论",
    kind: "text",
    title: "大家买模型前会先看预拼装/板件图吗？",
    authorId: "u4",
    authorName: "拼拼大王",
    authorAvatar: { gradient: ["#6b46c1", "#b794f4"], emoji: "👑" },
    time: "2026-10-14T22:10:00+08:00",
    lastReplyTime: "2026-10-15T18:20:00+08:00",
    likes: 76,
    views: 3456,
    excerpt:
      "我发现看完板件分割和可动结构再决定买不买，踩雷率明显下降。想统计一下大家的信息来源：官图、评测视频，还是像乐模这种能转着看的 3D 工作台？",
    covers: [],
    tags: ["讨论", "购买前研究"],
    comments: [
      { id: "c1", authorName: "朱雀流", text: "3D 能看水口位置这点太实用了，官图根本看不出来", time: "2026-10-15T09:00:00+08:00" },
      { id: "c2", authorName: "喵匠", text: "以前只看评测视频，现在会先转一圈 3D", time: "2026-10-15T18:20:00+08:00" },
    ],
    linkedModelId: "lm01",
  },
  {
    id: "p6",
    board: "作品展示",
    kind: "gallery",
    title: "古代武将像 GK 全涂完成 · 历时三个月",
    authorId: "u3",
    authorName: "清风明月",
    authorAvatar: { gradient: ["#257a55", "#6fc79a"], emoji: "🍃" },
    time: "2026-10-12T16:00:00+08:00",
    lastReplyTime: "2026-10-13T11:47:00+08:00",
    likes: 421,
    views: 15234,
    excerpt: "铠甲的金属色用了黑底+银干扫，披风做了渐变旧化。过程图都在收藏集《武将像制作全记录》里。",
    covers: [
      { url: "/cabinet/samurai.webp", gradient: ["#7f1d1d", "#dc2626"], emoji: "🗡️" },
      { gradient: ["#78350f", "#f59e0b"], emoji: "🛡️" },
      { gradient: ["#44403c", "#a8a29e"], emoji: "⚔️" },
    ],
    tags: ["GK", "涂装", "武将像"],
    comments: [
      { id: "c1", authorName: "深镀涂装工作室", text: "披风渐变非常自然，赞", time: "2026-10-13T11:47:00+08:00" },
    ],
    linkedSetIds: ["set2"],
    featured: true,
  },
  {
    id: "p7",
    board: "制作交流",
    kind: "text",
    title: "【经验】用展柜管理堆积后，我治好了「买而不拼」焦虑",
    authorId: "u1",
    authorName: "朱雀流",
    authorAvatar: { gradient: ["#2e65cf", "#7aa5f0"], emoji: "🦅" },
    time: "2026-10-11T20:00:00+08:00",
    lastReplyTime: "2026-10-12T15:30:00+08:00",
    likes: 98,
    views: 2876,
    excerpt:
      "把每一盒都拍照入库、标好状态之后，「堆积」从一个模糊的负罪感变成了可管理的清单。每周从堆积区挑一盒开工，两个月消化了 6 盒……",
    covers: [],
    tags: ["堆积管理", "经验分享"],
    comments: [
      { id: "c1", authorName: "清风明月", text: "同感，可视化之后压力小多了", time: "2026-10-12T15:30:00+08:00" },
    ],
    featured: true,
  },
  {
    id: "p8",
    board: "求助问答",
    kind: "text",
    title: "预拼装工作台的自由模式里，修件动作总是修不平？",
    authorId: "u4",
    authorName: "拼拼大王",
    authorAvatar: { gradient: ["#6b46c1", "#b794f4"], emoji: "👑" },
    time: "2026-10-10T21:00:00+08:00",
    lastReplyTime: "2026-10-11T10:00:00+08:00",
    likes: 12,
    views: 445,
    excerpt: "自由模式下模拟修件后零件边缘还是毛糙的，是我的操作问题还是 Demo 版本限制？",
    covers: [],
    tags: ["预拼装", "自由模式"],
    comments: [
      { id: "c1", authorName: "朱雀流", text: "当前 Demo 修件是简化状态交互，精细打磨物理在规划里属于后续探索项", time: "2026-10-11T10:00:00+08:00" },
    ],
  },
  {
    id: "p9",
    board: "作品展示",
    kind: "gallery",
    title: "1/64 民用跑车 镜面漆效果尝试",
    authorId: "u5",
    authorName: "喵匠",
    authorAvatar: { gradient: ["#c43a3a", "#f08a8a"], emoji: "🐱" },
    time: "2026-10-09T18:30:00+08:00",
    lastReplyTime: "2026-10-10T09:40:00+08:00",
    likes: 267,
    views: 9120,
    excerpt: "第一次做镜面漆：黑底 → 色漆 → 光油三道 → 打磨抛光。翻车两次后的成品效果还算满意。",
    covers: [
      { url: "/cabinet/gt.webp", gradient: ["#831843", "#ec4899"], emoji: "🏎️" },
      { gradient: ["#500724", "#db2777"], emoji: "✨" },
    ],
    tags: ["汽车模型", "镜面漆"],
    comments: [
      { id: "c1", authorName: "铁甲马师傅", text: "光油厚度控制得不错", time: "2026-10-10T09:40:00+08:00" },
    ],
    featured: true,
  },
  {
    id: "p10",
    board: "模型讨论",
    kind: "text",
    title: "关于「虚拟预拼装成果」要不要和实体藏品分开统计",
    authorId: "u2",
    authorName: "铁甲马师傅",
    authorAvatar: { gradient: ["#b45309", "#e8a04c"], emoji: "🔧" },
    time: "2026-10-08T17:00:00+08:00",
    lastReplyTime: "2026-10-09T12:10:00+08:00",
    likes: 54,
    views: 1987,
    excerpt:
      "我觉得乐模把虚拟收藏和实体收藏分区展示是对的——虚拟完成不等于拥有实物，混在一起会让「藏品数」失去意义。大家怎么看？",
    covers: [],
    tags: ["讨论", "数字展柜"],
    comments: [
      { id: "c1", authorName: "拼拼大王", text: "支持分开，虚拟区就当成就系统玩", time: "2026-10-09T12:10:00+08:00" },
    ],
  },
];

/** 广场侧边广告位（新品推广横幅，规范 §05.2：明确标识、人工配置档期） */
export const mockAdSlots: AdSlot[] = [
  {
    id: "ads1",
    title: "LM-02 沙漠涂装版 · 预售中",
    brand: "星河重工",
    cover: { gradient: ["#92400e", "#fbbf24"], emoji: "🏜️" },
    label: "广告",
  },
];

/** 按 ID 查帖子 */
export function findPostById(id: string): Post | undefined {
  return mockPosts.find((p) => p.id === id);
}
