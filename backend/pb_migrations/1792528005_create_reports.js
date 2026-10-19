/// <reference path="../pb_data/types.d.ts" />
/**
 * 批次6③：新集合 reports（内容举报——社区自治 + 平台处置的审计记录）。
 *
 * 每行一条举报：reporterId 举报 (targetKind, targetId) 目标内容。
 * 处理流程 = PocketBase 自带 /_/ 管理后台（零开发）：超管按 status 筛选待处理行，
 *   核实后处置内容（删帖/删评/封号走各集合既有规则）并把 status 改为 resolved/rejected。
 *
 * 字段语义：
 *   - targetKind：post | comment（举报范围双入口，用户拍板）；
 *   - targetId：前端稳定 ID（legacyId）——帖子 = posts.legacyId、评论 = comments.legacyId
 *     （服务端生成评论的 legacyId = srv_<行id>，种子评论 = c1…；处置时按此值在对应集合检索）；
 *   - postId：所属帖子 legacyId（两种 targetKind 都必填——举报只发生在帖子详情页，
 *     评论举报也带父帖，管理端与「我的举报记录」页可直接跳转现场）；
 *   - reason：枚举白名单与前端 config.reportReasons 一致（改选项 = 两处同步 + 追加新迁移）；
 *   - status：pending（待处理，客户端创建时写死）→ resolved（已处置）/ rejected（不成立），
 *     后两态仅超管可改（updateRule null）。
 *     ⚠️ PB 无字段级写权限（types.d.ts 查证无 FieldPermissions）：理论上恶意用户 create
 *     时可自带 status——影响仅限其本人举报行的展示， closed beta 可接受；
 *     后续需硬化时加 Before-create 钩子强制覆写为 pending。
 *
 * 规则（⚠️ 必须带 `@request.auth.id != ''` 前缀守卫——隔离探针实证：guest 请求
 *   @request.auth.id 求值为**空串**而非拒绝，裸 `reporterId = @request.auth.id` 时
 *   匿名 POST reporterId:"" 即可创建脏行、匿名 list 得 200）：
 *   - create = 登录 + reporterId 必须等于本人 id；
 *   - list/view = 登录 + 只看自己的举报记录（/me/reports）；
 *     超管在 /_/ 后台天然绕过规则看全量（管理端不需要 API 规则开口）；
 *   - update/delete = null（仅超管）：举报是审计记录，用户不可改不可删（撤回语义暂不提供）。
 * 索引：
 *   - UNIQUE(reporterId,targetKind,targetId)：同人同目标只举报一次（前端把唯一冲突
 *     当"已举报过"幂等处理，follows 同款先例）；
 *   - (targetKind,targetId)：管理端查同一目标的全部举报；status：待处理筛选。
 * ⚠️ 建表范式：构造器 fields 只认普通对象，字段类实例会被静默丢弃（LESSONS §八.11；
 *   范式 = 1792441600 follows）。autodate 显式加（最小建表不自动补，LESSONS §八.1）。
 * down：删除整个集合（举报历史丢弃——审计数据删除需在 down 留痕，本行即留痕）。
 */
migrate((app) => {
  try {
    app.findCollectionByNameOrId("reports");
    return; // 已存在：幂等跳过
  } catch (e) { /* 不存在 → 创建 */ }

  const collection = new Collection({
    type: "base",
    name: "reports",
    listRule: "@request.auth.id != '' && reporterId = @request.auth.id",
    viewRule: "@request.auth.id != '' && reporterId = @request.auth.id",
    createRule: "@request.auth.id != '' && reporterId = @request.auth.id",
    updateRule: null, // 仅超管（处置状态流转）
    deleteRule: null, // 仅超管（审计记录不可由用户删除）
    fields: [
      { name: "targetKind", type: "select", maxSelect: 1, values: ["post", "comment"], required: true },
      { name: "targetId", type: "text", required: true }, // 目标 legacyId（帖子/评论）
      { name: "postId", type: "text", required: true }, // 所属帖子 legacyId（举报现场跳转用）
      { name: "reason", type: "select", maxSelect: 1, values: ["porn", "abuse", "ad", "fraud", "infringe", "political", "other"], required: true },
      { name: "detail", type: "text" }, // 补充说明（选填，前端限 200 字）
      { name: "reporterId", type: "text", required: true }, // users 行 id
      { name: "status", type: "select", maxSelect: 1, values: ["pending", "resolved", "rejected"], required: true },
    ],
    indexes: [
      "CREATE UNIQUE INDEX `idx_reports_reporter_target` ON `reports` (`reporterId`,`targetKind`,`targetId`)",
      "CREATE INDEX `idx_reports_target` ON `reports` (`targetKind`,`targetId`)",
      "CREATE INDEX `idx_reports_status` ON `reports` (`status`)",
    ],
  });
  collection.fields.add(new AutodateField({ name: "created", onCreate: true, onUpdate: false }));
  collection.fields.add(new AutodateField({ name: "updated", onCreate: true, onUpdate: true }));
  return app.save(collection);
}, (app) => {
  try {
    const collection = app.findCollectionByNameOrId("reports");
    return app.delete(collection);
  } catch (e) { /* 已不存在 */ }
});
