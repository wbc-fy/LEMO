/// <reference path="../pb_data/types.d.ts" />
/**
 * M5-B 按部位拼装：build_sessions 补 layout + stepOrder 两列（schema 漂移修复）
 *
 * 背景（坑）：M5-B 改 build_sessions 结构时只更新了 backend/setup.mjs（全新环境生效），
 *   漏了对应迁移（LESSONS §四 站 11）。存量库 build_sessions 集合已存在 →
 *   setup.mjs 集合级跳过（"已存在，跳过"）→ 这两列永远建不出来 →
 *   前端 saveBuildSession 写 layout/stepOrder 时被 PocketBase 静默丢弃
 *   （"按部位拼装"布局与自定义步序无法跨会话持久化）。
 *
 * 本迁移补齐两列（幂等：已存在则跳过），使存量库与 setup.mjs 收敛到同一 schema。
 * serve 启动时按文件名时间戳顺序自动执行（本文件 ts=1792343518，排在 owned_models 更新之后）。
 *   - layout:    select，linear（线性，默认）/ byPart（按部位）；旧行 null → 前端读取回落 linear
 *   - stepOrder: json，按部位拼装的步骤顺序数组；旧行 null → 前端回落
 *
 * JSVM API 以 backend/pb_data/types.d.ts 为准：
 *   SelectField/JSONField 构造器、fields.getByName/add/removeByName、app.save。
 */
migrate((app) => {
  const collection = app.findCollectionByNameOrId("build_sessions");

  // 1) layout（select：linear/byPart）；幂等添加
  let hasLayout = true;
  try {
    hasLayout = Boolean(collection.fields.getByName("layout"));
  } catch (e) {
    hasLayout = false;
  }
  if (!hasLayout) {
    collection.fields.add(new SelectField({
      name: "layout",
      maxSelect: 1,
      values: ["linear", "byPart"],
    }));
  }

  // 2) stepOrder（json：按部位步骤顺序数组）；幂等添加
  let hasStepOrder = true;
  try {
    hasStepOrder = Boolean(collection.fields.getByName("stepOrder"));
  } catch (e) {
    hasStepOrder = false;
  }
  if (!hasStepOrder) {
    collection.fields.add(new JSONField({ name: "stepOrder" }));
  }

  return app.save(collection);
}, (app) => {
  // down：移除两列（removeByName 对不存在字段 do-nothing，天然安全）。
  // 已写入的 layout/stepOrder 数据随列删除丢弃——回滚即放弃按部位布局持久化。
  const collection = app.findCollectionByNameOrId("build_sessions");
  collection.fields.removeByName("layout");
  collection.fields.removeByName("stepOrder");
  return app.save(collection);
})
