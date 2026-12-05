/// <reference path="../pb_data/types.d.ts" />
/**
 * 小乐请求级幂等账本（2026-12-06，P2 AI 额度批）：
 * `agent_usage_requests` —— 每次提问一行，作为"扣额度 / 记 token"的幂等锚点。
 *
 * 为什么需要：`agent_usage_daily` 只有按日聚合，无法判断"这次请求是否已经扣过/记过"。
 * 客户端重试、双击、SSE 断线重连都可能带着同一个 `requestId` 再来一次，旧实现会
 * 重复自增 requestCount / tokenUsage。现在以 UNIQUE(ownerId, requestId) 做幂等：
 *   - consume：INSERT ... ON CONFLICT DO NOTHING；只有真的插入成功才自增日账本；
 *   - tokens：先读本行，`state=settled` 直接返回；否则在同一事务里落 token 并置 settled，
 *     日账本日期取本行的 `date`（跨零点结算不会写到"第二天"的空行上）。
 *
 * 规则全 null：纯服务端账本，客户端/普通用户不可读写（与 agent_usage_daily 同口径）。
 * 保留 `remaining`：供重复 consume 原样返回首次结论，避免重复请求拿到不同剩余额度。
 * 索引：UNIQUE(ownerId, requestId) 幂等；date 供按日清理/排查。
 * down：整表删除（幂等账本丢失后，历史日账本数值不变，只是失去逐请求追溯能力）。
 */
migrate((app) => {
  let collection = null;
  try {
    collection = app.findCollectionByNameOrId("agent_usage_requests");
  } catch (e) { /* 不存在 → 下方创建 */ }

  if (!collection) {
    collection = new Collection({
      type: "base",
      name: "agent_usage_requests",
      listRule: null,
      viewRule: null,
      createRule: null,
      updateRule: null,
      deleteRule: null,
      fields: [
        { name: "requestId", type: "text", required: true },
        { name: "ownerId", type: "text", required: true },
        { name: "date", type: "text", required: true },
        { name: "state", type: "select", maxSelect: 1, values: ["reserved", "settled"], required: true },
        { name: "inputTokens", type: "number", onlyInt: true, min: 0 },
        { name: "outputTokens", type: "number", onlyInt: true, min: 0 },
        { name: "settleStatus", type: "text" },
        { name: "remaining", type: "number", onlyInt: true },
      ],
      indexes: [
        "CREATE UNIQUE INDEX `idx_agent_usage_req` ON `agent_usage_requests` (`ownerId`, `requestId`)",
        "CREATE INDEX `idx_agent_usage_req_date` ON `agent_usage_requests` (`date`)",
      ],
    });
    collection.fields.add(new AutodateField({ name: "created", onCreate: true, onUpdate: false }));
    collection.fields.add(new AutodateField({ name: "updated", onCreate: true, onUpdate: true }));
    app.save(collection);
  }
}, (app) => {
  let collection = null;
  try {
    collection = app.findCollectionByNameOrId("agent_usage_requests");
  } catch (e) { /* 已不存在 */ }
  if (collection) app.delete(collection);
});
