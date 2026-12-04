/// <reference path="../pb_data/types.d.ts" />
/**
 * 小乐观测列（2026-12-04）：agent_usage_daily 增加错误 / 中断 / 首 token 用时。
 *
 * 为什么加在按日聚合行，而不是每次请求一行：现在只需要「今日成功率、平均首 token 延迟」，
 * 日聚合就够；每次请求一行（agent_turns）能算 P95，但是会长表，必须同时上保留期清理，
 * 等真要看分位数时再单开一批。
 *
 * `firstTokenMsSum` 存累加值而不是「最新值」——多实例并发下写谁算谁没有意义；
 * 读取端的平均值 = sum / max(1, requestCount - errorCount - abortedCount)。
 *
 * 幂等：fieldNames 判重；索引 IF NOT EXISTS。
 * down：删三列并 DROP 索引（已累积的观测值随之丢弃，属可接受损失）。
 */
migrate((app) => {
  const col = app.findCollectionByNameOrId("agent_usage_daily");
  const missing = (name) => col.fields.fieldNames().indexOf(name) === -1;
  if (missing("errorCount")) {
    col.fields.add(new NumberField({ name: "errorCount", onlyInt: true, min: 0 }));
  }
  if (missing("abortedCount")) {
    col.fields.add(new NumberField({ name: "abortedCount", onlyInt: true, min: 0 }));
  }
  if (missing("firstTokenMsSum")) {
    col.fields.add(new NumberField({ name: "firstTokenMsSum", onlyInt: true, min: 0 }));
  }
  app.save(col);
  /* 观测查询按日切（今日/近 7 天），date 上没有索引时是全表扫 */
  app.db().newQuery("CREATE INDEX IF NOT EXISTS `idx_agent_usage_date` ON `agent_usage_daily` (`date`)").execute();
}, (app) => {
  const col = app.findCollectionByNameOrId("agent_usage_daily");
  for (const name of ["errorCount", "abortedCount", "firstTokenMsSum"]) {
    if (col.fields.fieldNames().indexOf(name) !== -1) col.fields.removeByName(name);
  }
  app.save(col);
  app.db().newQuery("DROP INDEX IF EXISTS `idx_agent_usage_date`").execute();
});
