/// <reference path="../pb_data/types.d.ts" />
/**
 * agent 体验批（2026-12-02）：会话排序时间 lastMessageAt。
 *
 * 问题：历史列表按 `-updated` 排序，但继续对话只写 agent_messages，
 *   父会话 `updated` 永不变化 → 老会话不会置顶 / 时间分组错。
 * 方案：显式维护 lastMessageAt（chat 路由每次落用户消息后写），列表按它排序；
 *   旧行回填 updated，空值仍由客户端回落 updated（双保险）。
 * down：删字段。
 */
migrate((app) => {
  let col;
  try {
    col = app.findCollectionByNameOrId("agent_conversations");
  } catch (e) {
    return; // 集合不存在（agent 核心迁移未跑）时无事可做
  }
  if (!col.fields.getByName("lastMessageAt")) {
    col.fields.add(new TextField({ name: "lastMessageAt" }));
    app.save(col);
  }
  /* 回填：历史列表只认 ISO 串，空串回落 updated */
  try {
    const rows = app.findRecordsByFilter("agent_conversations", "lastMessageAt = ''", "", 500, 0);
    for (let i = 0; i < rows.length; i++) {
      /* updated 是 PB 空格形 UTC 串；转 ISO 与后续写入同构，便于字符串排序 */
      rows[i].set("lastMessageAt", rows[i].getString("updated").replace(" ", "T"));
      app.save(rows[i]);
    }
  } catch (e) {
    /* 回填失败不挡迁移：客户端/接口都有 updated 回落 */
  }
}, (app) => {
  try {
    const col = app.findCollectionByNameOrId("agent_conversations");
    col.fields.removeByName("lastMessageAt");
    app.save(col);
  } catch (e) {
    /* 已不存在 */
  }
});
