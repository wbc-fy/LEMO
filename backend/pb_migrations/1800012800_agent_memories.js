/// <reference path="../pb_data/types.d.ts" />
// 小乐的长期偏好独立于养成积分，清除记忆不会重置亲密度。
migrate((app) => {
  try { app.findCollectionByNameOrId("agent_memories"); return; } catch {}
  const owner = '@request.auth.id != "" && ownerId = @request.auth.id';
  const users = app.findCollectionByNameOrId("users");
  app.save(new Collection({
    type: "base", name: "agent_memories",
    listRule: owner, viewRule: owner, deleteRule: owner,
    createRule: owner + ' && @request.auth.isBanned = false',
    updateRule: owner + ' && @request.auth.isBanned = false && @request.body.ownerId:changed = false',
    fields: [
      { type: "relation", name: "ownerId", collectionId: users.id, maxSelect: 1, required: true, cascadeDelete: true },
      { type: "text", name: "preference", required: true, max: 300 },
    ],
    indexes: ["CREATE UNIQUE INDEX idx_agent_memories_owner ON agent_memories (ownerId)"],
  }));
}, (app) => {
  app.delete(app.findCollectionByNameOrId("agent_memories"));
});
