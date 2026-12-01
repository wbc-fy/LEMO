/// <reference path="../pb_data/types.d.ts" />
/**
 * agent 额度管理批（2026-12-02）：agent_quotas —— 管理员对其他用户的日额度覆盖。
 * ownerId UNIQUE 一人一行；dailyLimit = 自定义每日上限，0 = 无限（管理员本人 isAdmin 恒无限，不走本表）。
 * 规则全 = @request.auth.isAdmin = true（仅管理员读写；普通用户不可见不可改）。
 * 钩子 agent.pb.js 经 e.app 直读本表（豁免 API 规则）决定 effective limit。
 * down：删集合。
 */
migrate((app) => {
  try {
    app.findCollectionByNameOrId("agent_quotas");
    return;
  } catch (e) {
    /* 不存在 → 创建 */
  }
  const collection = new Collection({
    type: "base",
    name: "agent_quotas",
    listRule: "@request.auth.isAdmin = true",
    viewRule: "@request.auth.isAdmin = true",
    createRule: "@request.auth.isAdmin = true",
    updateRule: "@request.auth.isAdmin = true",
    deleteRule: "@request.auth.isAdmin = true",
    fields: [
      { name: "ownerId", type: "text", required: true },
      { name: "dailyLimit", type: "number" },
    ],
    indexes: ["CREATE UNIQUE INDEX `idx_agent_quotas_owner` ON `agent_quotas` (`ownerId`)"],
  });
  collection.fields.add(new AutodateField({ name: "created", onCreate: true, onUpdate: false }));
  collection.fields.add(new AutodateField({ name: "updated", onCreate: true, onUpdate: true }));
  app.save(collection);
}, (app) => {
  try {
    app.delete(app.findCollectionByNameOrId("agent_quotas"));
  } catch (e) {
    /* 已不存在 */
  }
});