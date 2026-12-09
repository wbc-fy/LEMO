/// <reference path="../pb_data/types.d.ts" />
/**
 * P2-E（2026-12-10）：agent_messages 增加可选 citations JSON。
 *
 * 只增字段，不改已有消息内容；旧行 citations 为空/null，历史接口回落 []。
 * 写入由 Next 聊天路由完成（带内部凭证，见 agent-citations.pb.js 防伪造）；
 * 历史读取时仍会按当前 20 篇授权注册表二次校验，撤权来源不会复活。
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
    col.fields.add(new JSONField({ name: "citations" }));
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
