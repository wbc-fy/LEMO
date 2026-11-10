/// <reference path="../pb_data/types.d.ts" />
/**
 * M1-f 产物键回写位（2026-11-10）：mod_parts 新增 processedKey（text，选填）。
 *   - 为什么要有这一列：播放端（含游客）需要知道"加工产物在哪"，但 upload_jobs 的
 *     读规则是 ownerId=本人||超管——游客读不到任务行，也就选不出产物键。web 容器
 *     没有也不该有超管凭据，所以不由路由代查任务表，而是由 pb_hooks 在
 *     upload_jobs 状态变 succeeded 时把 outputKey 盖到本列（After 系钩子 e.app.save
 *     直写绕规则，与 1793770000 批次入队同款权限路径）。
 *   - _worker 依旧只写 upload_jobs、不碰 mod_parts_：回写动作在钩子里，由任务状态
 *     驱动，后台进程的业务行写权仍然是零。
 *   - 选填 + 空串默认：存量行与"还没加工完/加工失败"的行都是空，播放端见空回落
 *     原始件 glbKey（M1-f 路由契约）。
 *   - 幂等：字段已存在则跳过（已应用迁移不重跑，本条只为多实例/重建库兜底）。
 */
migrate((app) => {
  let collection;
  try {
    collection = app.findCollectionByNameOrId("mod_parts");
  } catch (e) {
    return; // 集合不存在（本条只在 1793600000 之后应用）
  }

  let has = true;
  try {
    has = Boolean(collection.fields.getByName("processedKey"));
  } catch (e) {
    has = false;
  }
  if (!has) {
    collection.fields.add(
      new TextField({
        name: "processedKey",
        max: 500,
      })
    );
  }

  app.save(collection);
});
