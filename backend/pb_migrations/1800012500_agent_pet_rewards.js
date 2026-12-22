/// <reference path="../pb_data/types.d.ts" />
// 点击奖励独立于对话亲密度，避免两种互动同时写入时相互覆盖。每人只保留一行。
migrate((app) => {
  try { app.findCollectionByNameOrId("agent_pet_rewards"); return; } catch {}
  const collection = new Collection({
    type: "base",
    name: "agent_pet_rewards",
    listRule: "@request.auth.id != '' && ownerId = @request.auth.id",
    viewRule: "@request.auth.id != '' && ownerId = @request.auth.id",
    createRule: null, updateRule: null, deleteRule: null,
    fields: [
      { name: "ownerId", type: "relation", collectionId: app.findCollectionByNameOrId("users").id,
        required: true, maxSelect: 1, cascadeDelete: true },
      { name: "day", type: "text", required: true },
      { name: "today", type: "number", onlyInt: true, min: 0 },
      { name: "total", type: "number", onlyInt: true, min: 0 },
    ],
    indexes: ["CREATE UNIQUE INDEX idx_agent_pet_owner ON agent_pet_rewards (ownerId)"],
  });
  app.save(collection);
}, (app) => {
  app.delete(app.findCollectionByNameOrId("agent_pet_rewards"));
});
