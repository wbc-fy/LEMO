/// <reference path="../pb_data/types.d.ts" />
/**
 * 运营内容编辑批②：预拼装型号展示层 CMS（build_models）。
 * 决策（2026-11-24 王睿定）：展示层 CMS 而非全量迁库——234 分件几何/步骤仍走
 * Blender 导出管线代码（src/lib/mock/builds.ts），本表只存展示字段：
 * 封面真图（photo 文件字段）/封面文字/角标/排版行开关。读取端 build.ts 远程行
 * 覆盖 mock 展示字段，离线/失败回落 mock（C 端容错教义）。
 *
 * 口径：
 *   - cover json 存 gradient/emoji/focus（posts coverSchema 同形状）；**url 不入库**，
 *     读取端由 photo 文件字段派生（数据面/消费面分离教义）；
 *   - estQuickMinutes 0=未设置（beta 不显示预计时长，规范 §05.2）；
 *   - layout json={showSeriesRow,showScaleRow}，缺省=显示，显式 false 才隐藏；
 *   - 读公开、写仅 isAdmin（/admin「内容」页签）；
 *   - 纯运营侧新集合不进 setup.mjs REQUIRED_COLLECTIONS（1793600000 同款裁决）。
 * 种子三型号展示值与 mock 当前值一致（几何 id lm01/lm02/lm03 为合并键）。
 */
migrate((app) => {
  try {
    app.findCollectionByNameOrId("build_models");
    return; // 已存在不重建
  } catch (e) {
    /* 不存在 → 建 */
  }

  const col = new Collection({
    type: "base",
    name: "build_models",
    listRule: "",
    viewRule: "",
    createRule: "@request.auth.isAdmin = true",
    updateRule: "@request.auth.isAdmin = true",
    deleteRule: "@request.auth.isAdmin = true",
    fields: [
      { name: "modelId", type: "text", required: true },
      { name: "name", type: "text", required: true },
      { name: "series", type: "text" },
      { name: "category", type: "text" },
      { name: "difficulty", type: "number" },
      { name: "integrity", type: "select", maxSelect: 1, values: ["verified", "beta"], required: true },
      { name: "estQuickMinutes", type: "number" },
      { name: "partsCount", type: "number" },
      { name: "stepsCount", type: "number" },
      { name: "sourceNote", type: "text" },
      { name: "cover", type: "json" },
      { name: "layout", type: "json" },
    ],
    indexes: [
      "CREATE UNIQUE INDEX `idx_build_models_modelId` ON `build_models` (`modelId`) WHERE `modelId` != ''",
    ],
  });
  col.fields.add(
    new FileField({
      name: "photo",
      maxSelect: 1,
      maxSize: 5242880,
      mimeTypes: ["image/jpeg", "image/png", "image/gif", "image/webp", "image/avif"],
      thumbs: ["640x0", "1080x0"],
      protected: false,
    })
  );
  col.fields.add(new AutodateField({ name: "created", onCreate: true, onUpdate: false }));
  col.fields.add(new AutodateField({ name: "updated", onCreate: true, onUpdate: true }));
  app.save(col);

  /* 种子：展示值与 mock 对齐（sourceNote 授权记录编号是 verified 教义必备） */
  const seeds = [
    {
      modelId: "lm01",
      name: "星空侦察机甲 LM-01",
      series: "星空侦察系列",
      category: "高达/机甲",
      difficulty: 5,
      integrity: "verified",
      estQuickMinutes: 5,
      partsCount: 234,
      stepsCount: 234,
      sourceNote:
        "数据来源：星河重工官方零件资料（已授权）。板件几何、零件编号与水口坐标经官方 CAD 文件核验，装配步骤经实物验证。授权记录：XH-2026-0912。",
      cover: { gradient: ["#1e3a8a", "#60a5fa"], emoji: "🤖" },
    },
    {
      modelId: "lm02",
      name: "沙漠巡逻坦克 Type-7",
      series: "军模复刻线",
      category: "军事",
      difficulty: 3,
      integrity: "beta",
      estQuickMinutes: 0,
      partsCount: 4,
      stepsCount: 3,
      sourceNote:
        "数据来源：授权多视角扫描重建（进行中）。水口坐标为估算值，尚未经实物验证 —— 标记为测试版，不作精确承诺。",
      cover: { gradient: ["#78350f", "#d97706"], emoji: "🛞" },
    },
    {
      modelId: "lm03",
      name: "深海侦察潜舰 D-9",
      series: "星空侦察系列",
      category: "原创",
      difficulty: 4,
      integrity: "beta",
      estQuickMinutes: 0,
      partsCount: 26,
      stepsCount: 14,
      sourceNote: "资料整备中：官方 CAD 数据尚未完成核验，暂不开放工作台体验。",
      cover: { gradient: ["#0c4a6e", "#0ea5e9"], emoji: "🛥️" },
    },
  ];
  for (const s of seeds) {
    try {
      app.save(new Record(col, s));
    } catch (e) {
      console.log("[seed] build_models " + s.modelId + " 失败: " + e);
    }
  }
}, (app) => {
  try {
    const col = app.findCollectionByNameOrId("build_models");
    app.delete(col);
  } catch (e) {
    /* 集合本就不存在：幂等回滚 */
  }
});