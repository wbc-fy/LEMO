/// <reference path="../pb_data/types.d.ts" />
/**
 * 批次6②：新集合 sensitive_words（敏感词库——发布内容过滤的唯一真相源）。
 *
 * 消费方 = pb_hooks 发布过滤钩子（帖子/评论 create/update 时服务端逐词包含匹配，
 *   命中即拒绝发布——用户拍板"直接拒绝"而非"先审后发"）。钩子经 $app 直读集合行，
 *   豁免 API 规则，因此本集合规则全 null：
 *   - 普通用户/客户端**不可读**词表（防"探测式绕过"：拿到词表就能精确规避）；
 *   - 词表维护 = 超管在 /_/ 后台增删行（运营零开发，改词即生效——钩子每次请求实时查库）。
 *
 * 字段：word（词条本体，UNIQUE）+ category（分类，便于后台管理；钩子匹配不分类，
 *   命中任一词即拒）。匹配语义（钩子侧实现，此处约定）：小写化后子串包含，
 *   中英文通用；因此词表只收多字明确违规词，避免常用单字/短词造成误杀
 *   （如"死"单字会误伤"死漆/消光死黑"等模型圈正常用语）。
 *
 * 种子词表 = 起步集（约 30 词，广告导流/诈骗/色情/辱骂四类）；
 *   ⚠️ 涉政词默认不种：此类词表须按最新监管要求由运营在后台维护（category 已留
 *   political 枚举位）。种子幂等：按 word 精确查重（1792528003 findOrNull 同款范式）。
 * ⚠️ 建表范式：构造器 fields 只认普通对象（LESSONS §八.11）；autodate 显式加（§八.1）。
 * down：删除集合（词表丢弃，重新迁移会再种起步集）。
 */
migrate((app) => {
  let collection = null;
  try {
    collection = app.findCollectionByNameOrId("sensitive_words");
  } catch (e) { /* 不存在 → 下方创建 */ }

  if (!collection) {
    collection = new Collection({
      type: "base",
      name: "sensitive_words",
      listRule: null, // 仅超管（词表不对外，防探测绕过）
      viewRule: null,
      createRule: null,
      updateRule: null,
      deleteRule: null,
      fields: [
        { name: "word", type: "text", required: true },
        { name: "category", type: "select", maxSelect: 1, values: ["porn", "abuse", "ad", "fraud", "political", "other"], required: true },
      ],
      indexes: [
        "CREATE UNIQUE INDEX `idx_sensitive_words_word` ON `sensitive_words` (`word`)",
      ],
    });
    collection.fields.add(new AutodateField({ name: "created", onCreate: true, onUpdate: false }));
    collection.fields.add(new AutodateField({ name: "updated", onCreate: true, onUpdate: true }));
    app.save(collection);
  }

  /* ---- 起步词表种子（幂等：已存在的词跳过） ---- */
  const SEEDS = [
    // 广告导流（模型圈高频垃圾内容：拉群/代购/刷单话术）
    { word: "加微信", category: "ad" },
    { word: "加v信", category: "ad" },
    { word: "扫码入群", category: "ad" },
    { word: "兼职日结", category: "ad" },
    { word: "刷单", category: "ad" },
    { word: "代练", category: "ad" },
    { word: "私聊报价", category: "ad" },
    { word: "免费领取", category: "ad" },
    { word: "优惠券群", category: "ad" },
    { word: "低价代购", category: "ad" },
    // 诈骗/违法
    { word: "博彩", category: "fraud" },
    { word: "赌球", category: "fraud" },
    { word: "洗钱", category: "fraud" },
    { word: "办证刻章", category: "fraud" },
    { word: "代开发票", category: "fraud" },
    { word: "返利群", category: "fraud" },
    // 色情
    { word: "约炮", category: "porn" },
    { word: "裸聊", category: "porn" },
    { word: "一夜情", category: "porn" },
    { word: "援交", category: "porn" },
    { word: "色情视频", category: "porn" },
    // 辱骂（明确人身攻击词；避免单字/常用短词误杀）
    { word: "傻逼", category: "abuse" },
    { word: "操你妈", category: "abuse" },
    { word: "去死", category: "abuse" },
    { word: "脑残", category: "abuse" },
    { word: "贱人", category: "abuse" },
    { word: "狗东西", category: "abuse" },
  ];

  for (const s of SEEDS) {
    let exists = null;
    try {
      exists = app.findFirstRecordByFilter("sensitive_words", "word={:w}", { w: s.word });
    } catch (e) { exists = null; /* 无行 */ }
    if (exists) continue;
    try {
      app.save(new Record(collection, s));
    } catch (e) {
      console.log("[seed] sensitive_words " + s.word + " 失败: " + e);
    }
  }
}, (app) => {
  try {
    const collection = app.findCollectionByNameOrId("sensitive_words");
    return app.delete(collection);
  } catch (e) { /* 已不存在 */ }
});
