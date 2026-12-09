/// <reference path="../pb_data/types.d.ts" />
/**
 * P2-F1：agent_usage_requests 增加知识检索运行指标（JSON）。
 *
 * 复用现有"每次提问一行"的额度请求行，不新建独立数据库/表：
 * - 只存模式、结果、耗时、证据计数/字符/估算 token、并发槽快照；
 * - **不存**原始问题、认证 token、完整对话、页面内容或知识摘录正文；
 * - 表规则仍全 null（纯服务端账本），审计脚本用超管凭据读取。
 *
 * down：移除字段；请求行/额度账本不动。
 */
migrate((app) => {
  let col;
  try {
    col = app.findCollectionByNameOrId("agent_usage_requests");
  } catch (e) {
    return;
  }
  if (col.fields.fieldNames().indexOf("knowledgeMetrics") === -1) {
    col.fields.add(new JSONField({ name: "knowledgeMetrics" }));
    app.save(col);
  }
}, (app) => {
  try {
    const col = app.findCollectionByNameOrId("agent_usage_requests");
    if (col.fields.fieldNames().indexOf("knowledgeMetrics") !== -1) {
      col.fields.removeByName("knowledgeMetrics");
      app.save(col);
    }
  } catch (e) {
    /* 已不存在 */
  }
});
