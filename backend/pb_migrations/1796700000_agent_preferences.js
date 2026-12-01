/// <reference path="../pb_data/types.d.ts" />
/**
 * agent 养成批（2026-12-01）：agent_preferences —— 小乐养成状态（账号同步）。
 * ownerId UNIQUE 一人一行；exp 亲密度 / mood 心情 / chatCount 累计对话 / lastInteractAt。
 * 规则全 = ownerId = @request.auth.id（本人读写；服务端持用户 token 累加）。
 * 等级曲线在 src/lib/agent/level.ts（不入库，派生）。
 * down：删集合。
 */
migrate((app) => {
  try {
    app.findCollectionByNameOrId("agent_preferences");
    return;
  } catch (e) {
    /* 不存在 → 创建 */
  }
  const collection = new Collection({
    type: "base",
    name: "agent_preferences",
    listRule: "ownerId = @request.auth.id",
    viewRule: "ownerId = @request.auth.id",
    createRule: "ownerId = @request.auth.id",
    updateRule: "ownerId = @request.auth.id",
    deleteRule: "ownerId = @request.auth.id",
    fields: [
      { name: "ownerId", type: "text", required: true },
      { name: "exp", type: "number" },
      { name: "mood", type: "text" },
      { name: "chatCount", type: "number" },
      { name: "lastInteractAt", type: "text" },
    ],
    indexes: ["CREATE UNIQUE INDEX `idx_agent_preferences_owner` ON `agent_preferences` (`ownerId`)"],
  });
  collection.fields.add(new AutodateField({ name: "created", onCreate: true, onUpdate: false }));
  collection.fields.add(new AutodateField({ name: "updated", onCreate: true, onUpdate: true }));
  app.save(collection);
}, (app) => {
  try {
    app.delete(app.findCollectionByNameOrId("agent_preferences"));
  } catch (e) {
    /* 已不存在 */
  }
});