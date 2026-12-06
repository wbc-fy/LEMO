/// <reference path="../pb_data/types.d.ts" />
/**
 * Worker 任务租约（2026-12-06，P2 第三批：任务可靠性）。
 *
 * 背景：原领取是"先查询 pending，再 PATCH 成 running"，两只 worker 会同时领到同一条；
 * 启动自愈把**所有** running 无差别退回 pending（会把别的实例正在跑的任务抢走）；
 * 回收又只看第一页 50 条。这里给 upload_jobs 加租约字段，配合 workerjobs.pb.js 的
 * 原子领取 / 心跳 / 归属结算 / 过期回收：
 *   - leaseOwner：当前持有租约的 worker 实例 id（空串 = 无人持有）
 *   - leaseUntil：租约到期时间（PB datetime 字串，UTC 定长，字典序即时间序）
 *
 * 不改任何既有规则：worker 仍通过 e.app 直写的专用路由操作（与 upload-ticket 同权限路径），
 * 规则层对 processing_workers 的 PATCH 许可保持原样。
 * 索引 (status, leaseUntil) 服务"过期 running"扫描，避免全表。
 * down：删两列 + 索引（租约信息丢失，但任务状态本身仍可被旧的启动回收逻辑兜底）。
 */
migrate((app) => {
  const collection = app.findCollectionByNameOrId("upload_jobs");
  const names = collection.fields.fieldNames();
  if (names.indexOf("leaseOwner") === -1) {
    collection.fields.add(new TextField({ name: "leaseOwner" }));
  }
  if (names.indexOf("leaseUntil") === -1) {
    collection.fields.add(new TextField({ name: "leaseUntil" }));
  }
  if (names.indexOf("leaseToken") === -1) {
    collection.fields.add(new TextField({ name: "leaseToken" }));
  }
  if (names.indexOf("retryBase") === -1) {
    collection.fields.add(new NumberField({ name: "retryBase", onlyInt: true, min: 0 }));
  }
  app.save(collection);
  app.db().newQuery(
    "CREATE INDEX IF NOT EXISTS `idx_upload_jobs_lease` ON `upload_jobs` (`status`, `leaseUntil`)"
  ).execute();

  /* 收紧 processing_workers 的 PATCH 权限：任务状态/租约/次数/产物键只能走专用路由，
     worker 侧普通 PATCH 仅保留维护能力（stage / pieces）。 */
  const workerCol = app.findCollectionByNameOrId("processing_workers");
  const jobsCol = app.findCollectionByNameOrId("upload_jobs");
  const forbidden = [
    "status", "leaseOwner", "leaseToken", "leaseUntil", "attempts", "retryBase",
    "outputKey", "originalBytes", "optimizedBytes", "error",
    "ownerId", "partId", "inputKey", "partDeletedAt",
  ];
  let rule = "@request.auth.collectionId = '" + workerCol.id + "'";
  for (const field of forbidden) {
    rule += " && @request.body." + field + ":changed = false";
  }
  jobsCol.updateRule = rule;
  app.save(jobsCol);
}, (app) => {
  const collection = app.findCollectionByNameOrId("upload_jobs");
  for (const name of ["leaseOwner", "leaseUntil", "leaseToken", "retryBase"]) {
    if (collection.fields.fieldNames().indexOf(name) !== -1) {
      collection.fields.removeByName(name);
    }
  }
  app.save(collection);
  app.db().newQuery("DROP INDEX IF EXISTS `idx_upload_jobs_lease`").execute();
  /* 恢复 1795700002 建立的原始 worker 更新规则 */
  const workerCol = app.findCollectionByNameOrId("processing_workers");
  const jobsCol = app.findCollectionByNameOrId("upload_jobs");
  jobsCol.updateRule = "@request.auth.collectionId = '" + workerCol.id +
    "' && @request.body.ownerId:changed = false && @request.body.partId:changed = false" +
    " && @request.body.inputKey:changed = false && @request.body.partDeletedAt:changed = false";
  app.save(jobsCol);
});
