/// <reference path="../pb_data/types.d.ts" />
/**
 * 2026-11-23 ROADMAP 批 4 B7：轻量观测落库表。
 * ops_snapshots：kind=observe（四类观测）/ drill（隔离恢复演练）/ cdn（证书与回源）；
 * payload json 只放计数/耗时/到期日，**不写令牌/私信/签名 URL**（B7 红线）。
 * 读 = 管理员（运营面）；写 = 仅超管（服务器侧脚本用超管凭据 curl，凭据不进对话）。
 */
migrate((app) => {
  try {
    app.findCollectionByNameOrId("ops_snapshots");
  } catch (e) {
    const col = new Collection({
      type: "base",
      name: "ops_snapshots",
      listRule: "@request.auth.isAdmin = true",
      viewRule: "@request.auth.isAdmin = true",
      createRule: null,
      updateRule: null,
      deleteRule: null,
      fields: [
        { name: "kind", type: "select", maxSelect: 1, values: ["observe", "drill", "cdn"], required: true },
        { name: "sha", type: "text" },
        { name: "payload", type: "json" },
      ],
    });
    col.fields.add(new AutodateField({ name: "created", onCreate: true, onUpdate: false }));
    app.save(col);
  }
}, (app) => {
  // down 保留表（观测痕是数据）
});