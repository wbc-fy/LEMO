/// <reference path="../pb_data/types.d.ts" />
/**
 * P2-E（2026-12-10）：agent_messages 增加可选 citations JSON。
 *
 * 只增字段，不改已有消息内容；旧行 citations 为空/null，历史接口回落 []。
 * 字段在 schema 层 **hidden**：浏览器直读 API/实时拿不到原始引用；只有
 * agent-citations.pb.js 的 onRecordEnrich 对"超管或本人+内部凭证"恢复序列化，
 * 再由 Next 历史路由按当前 20 篇授权注册表二次校验。
 * 写入由 Next 聊天路由完成（带内部凭证，见 agent-citations.pb.js 防伪造）。
 *
 * down：只移除 citations 字段。消息正文/会话不受影响；回滚会丢失引用元数据（可重新生成），
 * 不删除任何业务行。
 */
migrate((app) => {
  let col;
  try {
    col = app.findCollectionByNameOrId("agent_messages");
  } catch (e) {
    return; // agent 核心迁移未跑时无事可做
  }
  if (col.fields.fieldNames().indexOf("citations") === -1) {
    col.fields.add(new JSONField({ name: "citations", hidden: true }));
    app.save(col);
  }
}, (app) => {
  try {
    const col = app.findCollectionByNameOrId("agent_messages");
    if (col.fields.fieldNames().indexOf("citations") !== -1) {
      col.fields.removeByName("citations");
      app.save(col);
    }
  } catch (e) {
    /* 集合/字段已不存在 */
  }
});
