/// <reference path="../pb_data/types.d.ts" />
/**
 * agent 批C（2026-12-01）：小乐对话三集合。
 *
 * - agent_conversations / agent_messages：记录级属主隔离（list/view/create/update/delete
 *   全 = ownerId = @request.auth.id）；写入由 Next 服务端持用户 token 执行，不用超管身份。
 * - agent_usage_daily：额度账本。create/update/delete = null（客户端无权碰），
 *   唯一写路径 = agent.pb.js 终端路由 /api/lemo/agent/usage 的事务原子 SQL
 *   （红线11①：禁 getInt()+1→save 的丢更新形态）。UNIQUE(ownerId,date) 支撑 upsert。
 * - autodate 显式补 created/updated（LESSONS §八.1：缺列则 sort=-created 400）。
 * down：删三集合。
 */
migrate((app) => {
  const make = (name, rules, fields, indexes) => {
    try {
      app.findCollectionByNameOrId(name);
      return;
    } catch (e) {
      /* 不存在 → 创建 */
    }
    const collection = new Collection({
      type: "base",
      name,
      listRule: rules,
      viewRule: rules,
      createRule: rules,
      updateRule: rules,
      deleteRule: rules,
      fields,
      indexes,
    });
    collection.fields.add(new AutodateField({ name: "created", onCreate: true, onUpdate: false }));
    collection.fields.add(new AutodateField({ name: "updated", onCreate: true, onUpdate: true }));
    app.save(collection);
  };

  const owner = "ownerId = @request.auth.id";
  make(
    "agent_conversations",
    owner,
    [
      { name: "ownerId", type: "text", required: true },
      { name: "title", type: "text" },
    ],
    ["CREATE INDEX `idx_agent_conversations_owner` ON `agent_conversations` (`ownerId`)"],
  );
  make(
    "agent_messages",
    owner,
    [
      { name: "conversationId", type: "text", required: true },
      { name: "ownerId", type: "text", required: true },
      { name: "role", type: "text", required: true },
      { name: "content", type: "text" },
      { name: "status", type: "text" },
      { name: "toolResults", type: "json" },
      { name: "inputTokens", type: "number" },
      { name: "outputTokens", type: "number" },
    ],
    [
      "CREATE INDEX `idx_agent_messages_conv` ON `agent_messages` (`conversationId`)",
      "CREATE INDEX `idx_agent_messages_owner` ON `agent_messages` (`ownerId`)",
    ],
  );
  make(
    "agent_usage_daily",
    null,
    [
      { name: "ownerId", type: "text", required: true },
      { name: "date", type: "text", required: true },
      { name: "requestCount", type: "number" },
      { name: "tokenUsage", type: "number" },
    ],
    ["CREATE UNIQUE INDEX `idx_agent_usage_owner_date` ON `agent_usage_daily` (`ownerId`,`date`)"],
  );
  // 账本只读给本人看（list/view），写全 null：覆盖 make 的统一规则
  const usage = app.findCollectionByNameOrId("agent_usage_daily");
  usage.listRule = owner;
  usage.viewRule = owner;
  usage.createRule = null;
  usage.updateRule = null;
  usage.deleteRule = null;
  app.save(usage);
}, (app) => {
  for (const name of ["agent_messages", "agent_conversations", "agent_usage_daily"]) {
    try {
      app.delete(app.findCollectionByNameOrId(name));
    } catch (e) {
      /* 已不存在 */
    }
  }
});