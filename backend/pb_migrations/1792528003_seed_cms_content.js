/// <reference path="../pb_data/types.d.ts" />
/**
 * 批次5①：CMS 种子迁入——mock 演示内容灌入服务端成为真实行（用户拍板方案：
 *   种子迁入 + 保留回落；前端 mock 文件不删，仅作"后端不可达"时的离线回落）。
 *
 * 核心设计——legacyId 直接用 mock id（p1/ad1/n1/org1/ads1/评论 c1…）：
 *   前端读路径 withId(legacyId→id) + mergeById(远程, mock) 按 id 去重、远程优先 →
 *   种子行落库后前端零改动即自动"线上吃服务端行、离线回落 mock"，两份数据永不
 *   重复展示。种子化收益：mock 帖从此有服务端行 → 计数钩子/通知钩子/views 上报/
 *   帖子改删门控（p1/p7 归 demo）全部覆盖原 mock 内容。
 *
 * 归属映射（authorId/ownerId）：
 *   - u1（朱雀流）→ demo 账号真实 PB id（动态按 email 查，范式=1792343521）。
 *     ⚠️ 全新环境时序：serve 启动先跑迁移、pb:setup 后建 demo → 迁移时查不到
 *     demo，u1 行暂存 "u1"、通知 ownerId 暂存 ""；setup.mjs 有对应的幂等收敛步
 *     （posts.authorId="u1"→demo、种子通知 ownerId=""→demo）补齐。
 *   - u2-u5 / org1 / org3 保留 mock 字符串：无对应 PB 用户（本批不造影子账号）。
 *     编辑门控（authorId=会话id）与通知（ownerId 需真实用户）对其天然关闭；
 *     计数（posts.likes/views）与展示（getPostsByAuthor 远程 filter）仍生效。
 *   - 种子评论 authorId="seed"（哨兵值）：comments.authorId 是 required text，
 *     空串会被校验拒绝（"cannot be blank" 实证）→ 用不存在的用户 id "seed" 占位：
 *     任何真实用户/匿名请求都改删不了它（update/delete 规则 authorId=@request.auth.id
 *     永不匹配；且本迁移顺手给规则补 `@request.auth.id != '' &&` 前置，堵匿名
 *     空串匹配坑，同 1792441603）。notifier 钩子对"actor 无对应 users 行"的评论
 *     跳过（不产生通知），种子评论 authorName 照 mock 誊写用于展示。
 *
 * 计数起点：likes/views 保留 mock 静态值（如 p1: 156/4210），此后钩子增量 ±1
 *   在真值上演进（批次4 语义不变）。
 * 幂等：逐行按 legacyId 判重（评论按 postId+legacyId），重复跑/部分成功后重跑安全。
 * down：按 legacyId 清单删除种子行（不触碰用户真实内容；种子行落库后被编辑过
 *   也照删——回滚即放弃种子内容，注释留痕）。
 */

/* ---------- 种子数据（誊写自 src/lib/mock/orgs.ts / posts.ts / notifications.ts，
              修改 mock 时此处不自动同步——种子是"迁入时刻"的快照） ---------- */

const ORG_SEEDS = [
  {
    legacyId: "org1", slug: "xinghe-heavy", name: "星河重工 XINGHE", kind: "brand", verified: true,
    intro: "原创拼装机甲设计厂商，代表作「星空侦察机甲」系列。所有站内展示素材均已授权，零件与水口资料由官方提供并核验。",
    cover: { gradient: ["#1e3a8a", "#2e65cf"], emoji: "🚀" },
    announcements: [
      { title: "新品预告：星空侦察机甲 LM-02 沙漠涂装版", date: "2026-10-14" },
      { title: "LM-01 官方零件资料包已开放给乐模预拼装工作台", date: "2026-10-08" },
      { title: "十月玩家见面会（上海站）报名开启", date: "2026-10-02" },
    ],
  },
  {
    legacyId: "org2", slug: "muhe-hobby", name: "木盒模型商店", kind: "shop", verified: true,
    intro: "线下实体模型店（北京·鼓楼东大街）· 提供预订、代拼与旧化咨询服务，欢迎玩家到店交流。",
    cover: { gradient: ["#7c4a03", "#c98a2d"], emoji: "🏪" },
    announcements: [
      { title: "到店打卡送限定水贴纸活动进行中", date: "2026-10-10" },
      { title: "国庆假期营业时间调整公告", date: "2026-09-28" },
    ],
  },
  {
    legacyId: "org3", slug: "shendu-studio", name: "深镀涂装工作室", kind: "studio", verified: true,
    intro: "专注机甲旧化与金属质感涂装的工作室，接受展示委托（不含交易担保，交易请自行协商并注意风险）。",
    cover: { gradient: ["#0f766e", "#3bb3a1"], emoji: "🎨" },
    announcements: [
      { title: "新样例：LM-01 战损旧化涂装完成图", date: "2026-10-12" },
    ],
  },
  {
    legacyId: "org4", slug: "kanto-expo", name: "关东模型交流展", kind: "event", verified: true,
    intro: "华东地区玩家自发组织的年度模型展，2026 冬季展筹备中，欢迎社团报名参展。",
    cover: { gradient: ["#7e22ce", "#c084fc"], emoji: "🎪" },
    announcements: [{ title: "冬季展场地确认：12 月中旬开展", date: "2026-10-05" }],
  },
  {
    legacyId: "org5", slug: "new-star-kits", name: "新星模型社（认证审核中）", kind: "brand", verified: false,
    intro: "新兴原创树脂件工作室，官方身份正在人工核验中。未认证期间发布的内容不显示认证标识。",
    cover: { gradient: ["#64748b", "#94a3b8"], emoji: "🌟" },
    announcements: [],
  },
];

const AD_SLOT_SEEDS = [
  {
    legacyId: "ads1", title: "LM-02 沙漠涂装版 · 预售中", brand: "星河重工",
    cover: { gradient: ["#92400e", "#fbbf24"], emoji: "🏜️" }, label: "广告",
  },
];

/* 12 帖全量（ad1/ad2 广告 + p1-p10 玩家帖）；authorId 的 u1 在写入时映射 demo */
const POST_SEEDS = [
  {
    legacyId: "ad1", board: "作品展示", kind: "gallery",
    title: "【新品首发】星空侦察机甲 LM-02 沙漠涂装版 预售开启",
    authorId: "org1", authorName: "星河重工 XINGHE",
    authorAvatar: { gradient: ["#1e3a8a", "#2e65cf"], emoji: "🚀" },
    time: "2026-10-15T10:00:00+08:00", lastReplyTime: "2026-10-15T10:00:00+08:00",
    likes: 32, views: 1893,
    excerpt: "LM-02 沿用 LM-01 的板件分割设计，新增沙漠迷彩成形色与旧化水贴……",
    covers: [{ gradient: ["#b45309", "#e8c39e"], emoji: "🏜️" }],
    tags: ["新品", "拼装机甲"], comments: [],
    isAd: true, adLabel: "广告", linkedModelId: "lm01", featured: true,
  },
  {
    legacyId: "ad2", board: "作品展示", kind: "gallery",
    title: "【赞助】深镀工作室 × 乐模：LM-01 战损旧化过程全记录",
    authorId: "org3", authorName: "深镀涂装工作室",
    authorAvatar: { gradient: ["#0f766e", "#3bb3a1"], emoji: "🎨" },
    time: "2026-10-13T15:30:00+08:00", lastReplyTime: "2026-10-14T09:12:00+08:00",
    likes: 87, views: 3241,
    excerpt: "从素组到战损：预置阴影、掉漆液用法、水口处理对旧化的影响……",
    covers: [{ gradient: ["#3f3f46", "#a1a1aa"], emoji: "⚙️" }],
    tags: ["涂装", "旧化"],
    comments: [
      { id: "c1", authorName: "喵匠", text: "掉漆液那段讲得太清楚了，收藏！", time: "2026-10-14T09:12:00+08:00" },
    ],
    isAd: true, adLabel: "赞助", linkedModelId: "lm01", featured: true,
  },
  {
    legacyId: "p1", board: "作品展示", kind: "gallery",
    title: "LM-01 星空侦察机甲 素组完成！第一次认真处理水口",
    authorId: "u1", authorName: "朱雀流",
    authorAvatar: { gradient: ["#2e65cf", "#7aa5f0"], emoji: "🦅" },
    time: "2026-10-15T21:40:00+08:00", lastReplyTime: "2026-10-16T08:05:00+08:00",
    likes: 156, views: 4210,
    excerpt: "先在乐模工作台预拼装了一遍，正式动手时心里有底多了。A2 板件的水口位置比较隐蔽，建议二次剪法留一点余量再修……",
    covers: [
      { gradient: ["#1e3a8a", "#60a5fa"], emoji: "🤖" },
      { gradient: ["#312e81", "#818cf8"], emoji: "✨" },
      { gradient: ["#0c4a6e", "#38bdf8"], emoji: "🔭" },
    ],
    tags: ["素组", "拼装机甲", "水口处理"],
    comments: [
      { id: "c1", authorName: "拼拼大王", text: "肩部接缝处理得真干净，学习了", time: "2026-10-15T22:10:00+08:00" },
      { id: "c2", authorName: "喵匠", text: "预拼装看水口位置这招好用，我也试试", time: "2026-10-15T23:02:00+08:00" },
      { id: "c3", authorName: "铁甲马师傅", text: "下次可以试试渗线，层次感会更强", time: "2026-10-16T08:05:00+08:00" },
    ],
    linkedModelId: "lm01", featured: true,
  },
  {
    legacyId: "p2", board: "堆积收藏", kind: "gallery",
    title: "整理了一下展柜：42 件藏品里居然有 17 件是堆积……",
    authorId: "u3", authorName: "清风明月",
    authorAvatar: { gradient: ["#257a55", "#6fc79a"], emoji: "🍃" },
    time: "2026-10-15T12:00:00+08:00", lastReplyTime: "2026-10-15T20:41:00+08:00",
    likes: 243, views: 8923,
    excerpt: "用乐模展柜把堆积中/已完成/收藏展示分了区，才发现自己囤了这么多。立个 flag：今年消化 5 盒！",
    covers: [
      { gradient: ["#14532d", "#4ade80"], emoji: "🗄️" },
      { gradient: ["#166534", "#86efac"], emoji: "📦" },
    ],
    tags: ["堆积", "展柜", "收藏管理"],
    comments: [
      { id: "c1", authorName: "朱雀流", text: "堆积是玩家的浪漫（借口）", time: "2026-10-15T13:20:00+08:00" },
      { id: "c2", authorName: "铁甲马师傅", text: "17 盒算什么，我数过我的有 30+", time: "2026-10-15T20:41:00+08:00" },
    ],
    linkedSetIds: ["set1"], featured: true,
  },
  {
    legacyId: "p3", board: "求助问答", kind: "text",
    title: "白色零件上的水口发白怎么办？打磨后还是有痕迹",
    authorId: "u5", authorName: "喵匠",
    authorAvatar: { gradient: ["#c43a3a", "#f08a8a"], emoji: "🐱" },
    time: "2026-10-16T07:30:00+08:00", lastReplyTime: "2026-10-16T09:15:00+08:00",
    likes: 18, views: 654,
    excerpt: "如题，浅灰色件还好，纯白件剪完水口总有白痕。现在用的是二段剪法+打磨海绵，是不是该上补土？求大佬指点流程。",
    covers: [], tags: ["水口", "白痕", "求助"],
    comments: [
      { id: "c1", authorName: "铁甲马师傅", text: "留 0.5mm 余量二次剪，再用 800→1500 目打磨，白痕基本可控", time: "2026-10-16T08:10:00+08:00" },
      { id: "c2", authorName: "深镀涂装工作室", text: "如果之后要喷涂，直接补土盖掉最省事；素组党建议打磨后抛光块收尾", time: "2026-10-16T09:15:00+08:00" },
    ],
  },
  {
    legacyId: "p4", board: "制作交流", kind: "gallery",
    title: "沙漠巡逻坦克 旧化教程（一）：底盘泥渍制作",
    authorId: "u2", authorName: "铁甲马师傅",
    authorAvatar: { gradient: ["#b45309", "#e8a04c"], emoji: "🔧" },
    time: "2026-10-14T19:00:00+08:00", lastReplyTime: "2026-10-15T10:33:00+08:00",
    likes: 189, views: 5678,
    excerpt: "系列教程第一期，讲底盘泥渍的三层做法：底色渍洗 → 石膏堆泥 → 干扫提亮……",
    covers: [
      { gradient: ["#78350f", "#d97706"], emoji: "🛞" },
      { gradient: ["#713f12", "#ca8a04"], emoji: "🏜️" },
    ],
    tags: ["军事模型", "旧化", "教程"],
    comments: [
      { id: "c1", authorName: "清风明月", text: "等更新！第二篇什么时候发", time: "2026-10-15T10:33:00+08:00" },
    ],
    linkedModelId: "lm02", featured: true,
  },
  {
    legacyId: "p5", board: "模型讨论", kind: "text",
    title: "大家买模型前会先看预拼装/板件图吗？",
    authorId: "u4", authorName: "拼拼大王",
    authorAvatar: { gradient: ["#6b46c1", "#b794f4"], emoji: "👑" },
    time: "2026-10-14T22:10:00+08:00", lastReplyTime: "2026-10-15T18:20:00+08:00",
    likes: 76, views: 3456,
    excerpt: "我发现看完板件分割和可动结构再决定买不买，踩雷率明显下降。想统计一下大家的信息来源：官图、评测视频，还是像乐模这种能转着看的 3D 工作台？",
    covers: [], tags: ["讨论", "购买前研究"],
    comments: [
      { id: "c1", authorName: "朱雀流", text: "3D 能看水口位置这点太实用了，官图根本看不出来", time: "2026-10-15T09:00:00+08:00" },
      { id: "c2", authorName: "喵匠", text: "以前只看评测视频，现在会先转一圈 3D", time: "2026-10-15T18:20:00+08:00" },
    ],
    linkedModelId: "lm01",
  },
  {
    legacyId: "p6", board: "作品展示", kind: "gallery",
    title: "古代武将像 GK 全涂完成 · 历时三个月",
    authorId: "u3", authorName: "清风明月",
    authorAvatar: { gradient: ["#257a55", "#6fc79a"], emoji: "🍃" },
    time: "2026-10-12T16:00:00+08:00", lastReplyTime: "2026-10-13T11:47:00+08:00",
    likes: 421, views: 15234,
    excerpt: "铠甲的金属色用了黑底+银干扫，披风做了渐变旧化。过程图都在收藏集《武将像制作全记录》里。",
    covers: [
      { gradient: ["#7f1d1d", "#dc2626"], emoji: "🗡️" },
      { gradient: ["#78350f", "#f59e0b"], emoji: "🛡️" },
      { gradient: ["#44403c", "#a8a29e"], emoji: "⚔️" },
    ],
    tags: ["GK", "涂装", "武将像"],
    comments: [
      { id: "c1", authorName: "深镀涂装工作室", text: "披风渐变非常自然，赞", time: "2026-10-13T11:47:00+08:00" },
    ],
    linkedSetIds: ["set2"], featured: true,
  },
  {
    legacyId: "p7", board: "制作交流", kind: "text",
    title: "【经验】用展柜管理堆积后，我治好了「买而不拼」焦虑",
    authorId: "u1", authorName: "朱雀流",
    authorAvatar: { gradient: ["#2e65cf", "#7aa5f0"], emoji: "🦅" },
    time: "2026-10-11T20:00:00+08:00", lastReplyTime: "2026-10-12T15:30:00+08:00",
    likes: 98, views: 2876,
    excerpt: "把每一盒都拍照入库、标好状态之后，「堆积」从一个模糊的负罪感变成了可管理的清单。每周从堆积区挑一盒开工，两个月消化了 6 盒……",
    covers: [], tags: ["堆积管理", "经验分享"],
    comments: [
      { id: "c1", authorName: "清风明月", text: "同感，可视化之后压力小多了", time: "2026-10-12T15:30:00+08:00" },
    ],
    featured: true,
  },
  {
    legacyId: "p8", board: "求助问答", kind: "text",
    title: "预拼装工作台的自由模式里，修件动作总是修不平？",
    authorId: "u4", authorName: "拼拼大王",
    authorAvatar: { gradient: ["#6b46c1", "#b794f4"], emoji: "👑" },
    time: "2026-10-10T21:00:00+08:00", lastReplyTime: "2026-10-11T10:00:00+08:00",
    likes: 12, views: 445,
    excerpt: "自由模式下模拟修件后零件边缘还是毛糙的，是我的操作问题还是 Demo 版本限制？",
    covers: [], tags: ["预拼装", "自由模式"],
    comments: [
      { id: "c1", authorName: "朱雀流", text: "当前 Demo 修件是简化状态交互，精细打磨物理在规划里属于后续探索项", time: "2026-10-11T10:00:00+08:00" },
    ],
  },
  {
    legacyId: "p9", board: "作品展示", kind: "gallery",
    title: "1/64 民用跑车 镜面漆效果尝试",
    authorId: "u5", authorName: "喵匠",
    authorAvatar: { gradient: ["#c43a3a", "#f08a8a"], emoji: "🐱" },
    time: "2026-10-09T18:30:00+08:00", lastReplyTime: "2026-10-10T09:40:00+08:00",
    likes: 267, views: 9120,
    excerpt: "第一次做镜面漆：黑底 → 色漆 → 光油三道 → 打磨抛光。翻车两次后的成品效果还算满意。",
    covers: [
      { gradient: ["#831843", "#ec4899"], emoji: "🏎️" },
      { gradient: ["#500724", "#db2777"], emoji: "✨" },
    ],
    tags: ["汽车模型", "镜面漆"],
    comments: [
      { id: "c1", authorName: "铁甲马师傅", text: "光油厚度控制得不错", time: "2026-10-10T09:40:00+08:00" },
    ],
    featured: true,
  },
  {
    legacyId: "p10", board: "模型讨论", kind: "text",
    title: "关于「虚拟预拼装成果」要不要和实体藏品分开统计",
    authorId: "u2", authorName: "铁甲马师傅",
    authorAvatar: { gradient: ["#b45309", "#e8a04c"], emoji: "🔧" },
    time: "2026-10-08T17:00:00+08:00", lastReplyTime: "2026-10-09T12:10:00+08:00",
    likes: 54, views: 1987,
    excerpt: "我觉得乐模把虚拟收藏和实体收藏分区展示是对的——虚拟完成不等于拥有实物，混在一起会让「藏品数」失去意义。大家怎么看？",
    covers: [], tags: ["讨论", "数字展柜"],
    comments: [
      { id: "c1", authorName: "拼拼大王", text: "支持分开，虚拟区就当成就系统玩", time: "2026-10-09T12:10:00+08:00" },
    ],
  },
];

/* 8 条演示通知（ownerId=demo；actorId 按 actorName 对应 mock 用户 u2-u5，
   n7 system 无 actor）。actorId 用于批次5③ 聚合键，mock 串无对应 PB 用户，
   仅保证与钩子写入的真实 actorId 命名空间一致（种子行不会被聚合命中，无害）。 */
const NOTIFICATION_SEEDS = [
  {
    legacyId: "n1", kind: "like", actorId: "u2", actorName: "铁甲马师傅",
    actorAvatar: { gradient: ["#b45309", "#e8a04c"], emoji: "🔧" },
    text: "赞了你的笔记「LM-01 星空侦察机甲 素组完成」",
    time: "2026-10-16T09:42:00+08:00", postId: "p1",
  },
  {
    legacyId: "n2", kind: "favorite", actorId: "u5", actorName: "喵匠",
    actorAvatar: { gradient: ["#c43a3a", "#f08a8a"], emoji: "🐱" },
    text: "收藏了你的笔记「LM-01 星空侦察机甲 素组完成」",
    time: "2026-10-16T09:30:00+08:00", postId: "p1",
  },
  {
    legacyId: "n3", kind: "comment", actorId: "u4", actorName: "拼拼大王",
    actorAvatar: { gradient: ["#6b46c1", "#b794f4"], emoji: "👑" },
    text: "评论了你：肩部接缝处理得真干净，学习了",
    time: "2026-10-15T22:10:00+08:00", postId: "p1",
  },
  {
    legacyId: "n4", kind: "follow", actorId: "u3", actorName: "清风明月",
    actorAvatar: { gradient: ["#257a55", "#6fc79a"], emoji: "🍃" },
    text: "关注了你",
    time: "2026-10-15T20:05:00+08:00",
  },
  {
    legacyId: "n5", kind: "like", actorId: "u5", actorName: "喵匠",
    actorAvatar: { gradient: ["#c43a3a", "#f08a8a"], emoji: "🐱" },
    text: "赞了你的笔记「整理了一下展柜：42 件藏品里居然有 17 件是堆积」",
    time: "2026-10-15T13:20:00+08:00", postId: "p2",
  },
  {
    legacyId: "n6", kind: "comment", actorId: "u2", actorName: "铁甲马师傅",
    actorAvatar: { gradient: ["#b45309", "#e8a04c"], emoji: "🔧" },
    text: "回复了你的评论：留 0.5mm 余量二次剪，白痕基本可控",
    time: "2026-10-16T08:10:00+08:00", postId: "p3",
  },
  {
    legacyId: "n7", kind: "system", actorId: "",
    text: "欢迎加入乐模 LEMO！发布第一篇笔记，分享你的模型作品吧",
    time: "2026-10-14T10:00:00+08:00",
  },
  {
    legacyId: "n8", kind: "favorite", actorId: "u4", actorName: "拼拼大王",
    actorAvatar: { gradient: ["#6b46c1", "#b794f4"], emoji: "👑" },
    text: "收藏了你的笔记「古代武将像 GK 全涂完成」",
    time: "2026-10-13T11:47:00+08:00", postId: "p6",
  },
];

/* ---------- 迁移本体 ---------- */

function findOrNull(app, col, filter, params) {
  try {
    return app.findFirstRecordByFilter(col, filter, params);
  } catch (e) {
    return null; // sql.ErrNoRows = 无行
  }
}

migrate((app) => {
  // demo 账号真实 id（全新环境 serve 首启时可能尚未创建 → ""，setup.mjs 收敛步补齐）
  const demo = findOrNull(app, "users", "email={:e}", { e: "demo@lemo.local" });
  const demoId = demo ? String(demo.id) : "";

  // ① orgs
  let col = null;
  try { col = app.findCollectionByNameOrId("orgs"); } catch (e) { col = null; }
  if (col) {
    for (const o of ORG_SEEDS) {
      if (findOrNull(app, "orgs", "legacyId={:id}", { id: o.legacyId })) continue;
      try {
        app.save(new Record(col, o));
      } catch (e) {
        console.log("[seed] orgs " + o.legacyId + " 失败: " + e);
      }
    }
  }

  // ② ad_slots
  col = null;
  try { col = app.findCollectionByNameOrId("ad_slots"); } catch (e) { col = null; }
  if (col) {
    for (const a of AD_SLOT_SEEDS) {
      if (findOrNull(app, "ad_slots", "legacyId={:id}", { id: a.legacyId })) continue;
      try {
        app.save(new Record(col, a));
      } catch (e) {
        console.log("[seed] ad_slots " + a.legacyId + " 失败: " + e);
      }
    }
  }

  // ③ comments 规则收紧（堵匿名请求 @request.auth.id 解析为空串的匹配坑，
  //    同 1792441603 范式；哨兵 "seed" 本身已不可匹配，此为纵深防御；
  //    幂等：已含前置则跳过）
  try {
    const ccol = app.findCollectionByNameOrId("comments");
    const upd = String(ccol.updateRule || "");
    if (upd.indexOf("@request.auth.id != ''") === -1) {
      ccol.updateRule = "@request.auth.id != '' && authorId = @request.auth.id";
      ccol.deleteRule = "@request.auth.id != '' && authorId = @request.auth.id";
      app.save(ccol);
    }
  } catch (e) {
    console.log("[seed] comments 规则收紧失败: " + e);
  }

  // ④ posts（u1 → demo 映射）+ ⑤ 内嵌评论 → comments 集合行
  let postCol = null;
  let commentCol = null;
  try { postCol = app.findCollectionByNameOrId("posts"); } catch (e) { postCol = null; }
  try { commentCol = app.findCollectionByNameOrId("comments"); } catch (e) { commentCol = null; }
  if (postCol) {
    for (const p of POST_SEEDS) {
      if (!findOrNull(app, "posts", "legacyId={:id}", { id: p.legacyId })) {
        const data = {};
        for (const k in p) data[k] = p[k];
        if (data.authorId === "u1" && demoId) data.authorId = demoId;
        try {
          app.save(new Record(postCol, data));
        } catch (e) {
          console.log("[seed] posts " + p.legacyId + " 失败: " + e);
        }
      }
      // 评论行（legacyId=mock 评论 id，帖内唯一 → 前端 CommentSection 按 id
      // 去重时远程行压过内嵌 mock；authorId="seed" 哨兵——required 列拒空串，
      // 而 "seed" 非任何真实用户 id，规则收紧后任何人不可改删，notifier 守卫跳过）
      if (commentCol && p.comments) {
        for (const c of p.comments) {
          if (findOrNull(app, "comments", "postId={:p} && legacyId={:id}", { p: p.legacyId, id: c.id })) continue;
          try {
            app.save(new Record(commentCol, {
              legacyId: c.id,
              postId: p.legacyId,
              authorId: "seed",
              authorName: c.authorName,
              text: c.text,
              time: c.time,
            }));
          } catch (e) {
            console.log("[seed] comment " + p.legacyId + "/" + c.id + " 失败: " + e);
          }
        }
      }
    }
  }

  // ⑥ notifications（ownerId=demo；全新环境暂 ""，setup.mjs 收敛）
  col = null;
  try { col = app.findCollectionByNameOrId("notifications"); } catch (e) { col = null; }
  if (col) {
    for (const n of NOTIFICATION_SEEDS) {
      if (findOrNull(app, "notifications", "legacyId={:id}", { id: n.legacyId })) continue;
      const data = {};
      for (const k in n) data[k] = n[k];
      data.ownerId = demoId; // "" 时行对所有普通用户不可见，等 setup.mjs 回填
      try {
        app.save(new Record(col, data));
      } catch (e) {
        console.log("[seed] notifications " + n.legacyId + " 失败: " + e);
      }
    }
  }
}, (app) => {
  // down：按 legacyId 清单删种子行（用户真实内容不触碰）
  const del = (col, filter, params) => {
    const r = findOrNull(app, col, filter, params);
    if (r) {
      try { app.delete(r); } catch (e) { /* 已删忽略 */ }
    }
  };
  for (const o of ORG_SEEDS) del("orgs", "legacyId={:id}", { id: o.legacyId });
  for (const a of AD_SLOT_SEEDS) del("ad_slots", "legacyId={:id}", { id: a.legacyId });
  for (const p of POST_SEEDS) {
    if (p.comments) {
      for (const c of p.comments) del("comments", "postId={:p} && legacyId={:id}", { p: p.legacyId, id: c.id });
    }
    del("posts", "legacyId={:id}", { id: p.legacyId });
  }
  for (const n of NOTIFICATION_SEEDS) del("notifications", "legacyId={:id}", { id: n.legacyId });
  // comments 规则还原（down 语义 = 回到种子前状态）
  try {
    const ccol = app.findCollectionByNameOrId("comments");
    ccol.updateRule = "authorId = @request.auth.id";
    ccol.deleteRule = "authorId = @request.auth.id";
    app.save(ccol);
  } catch (e) { /* 集合不存在跳过 */ }
});
