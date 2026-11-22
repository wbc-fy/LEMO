/// <reference path="../pb_data/types.d.ts" />
/**
 * 2026-11-23 ROADMAP 批 4 B6：治理审计 + 设计师服务。
 *  ① reports + resultNote（举报者可见结论）/ resolvedAt / handlerId；
 *    内部证据（处置备注/前后状态）另表 report_audit（仅管理员可读）——
 *    「举报者结果同内部证据分开」不靠字段隐藏靠表隔离（hidden 会连管理员一起剥）。
 *  ② reports 去重唯一索引 (reporterId, targetKind, targetId)：同人同对象只一条
 *    （submitReport 的 isUniqueConflict 幂等分支此前无索引兜底=并发可双插）。
 *  ③ shops + status（active/disabled）：失效标记停用后详情仍可访问（消费端过滤）；
 *    写规则开本人维护 + 管理员治理（原 null=仅超管，设计师无法自维外链）。
 *  ④ orgs + claimStatus/claimedBy + org_claims 认领申请表：M3 人工认领通道
 *    （用户申请 → 管理员核验批准 → claimedBy 落位；认证不收费 C3 不变）。
 * 幂等：字段/索引判重；规则按值覆写。
 */
migrate((app) => {
  let reports;
  try { reports = app.findCollectionByNameOrId("reports"); } catch (e) { reports = null; }
  if (reports) {
    for (const f of [
      new TextField({ name: "resultNote" }),
      new TextField({ name: "handlerId" }),
      new TextField({ name: "resolvedAt" }),
    ]) {
      if (!reports.fields.getByName(f.name)) reports.fields.add(f);
    }
    app.save(reports);
    const arr = [];
    for (let i = 0; i < reports.indexes.length; i++) arr.push(String(reports.indexes[i]));
    const marker = "idx_reports_reporter_target";
    if (!arr.some((sql) => sql.indexOf(marker) !== -1)) {
      arr.push("CREATE UNIQUE INDEX `" + marker + "` ON `reports` (`reporterId`, `targetKind`, `targetId`)");
      reports.indexes = arr;
      app.save(reports);
    }
  }
  try {
    app.findCollectionByNameOrId("report_audit");
  } catch (e) {
    const audit = new Collection({
      type: "base",
      name: "report_audit",
      listRule: "@request.auth.isAdmin = true",
      viewRule: "@request.auth.isAdmin = true",
      createRule: null, // 钩子 app.save 写入（不经 API）
      updateRule: null,
      deleteRule: null,
      fields: [
        { name: "reportId", type: "text", required: true },
        // filed 痕无处置人：required 会拒空串（PB required text 按 IsZero 判，探针实锤）
        { name: "handlerId", type: "text" },
        { name: "handleNote", type: "text" },
        { name: "beforeState", type: "text" },
        { name: "afterState", type: "text" },
        { name: "action", type: "text" },
      ],
    });
    audit.fields.add(new AutodateField({ name: "created", onCreate: true, onUpdate: false }));
    app.save(audit);
  }
  let shops;
  try { shops = app.findCollectionByNameOrId("shops"); } catch (e) { shops = null; }
  if (shops) {
    if (!shops.fields.getByName("status")) {
      shops.fields.add(new SelectField({ name: "status", maxSelect: 1, values: ["active", "disabled"] }));
      app.save(shops);
    }
    shops.createRule = "@request.auth.id != '' && ownerId = @request.auth.id";
    shops.updateRule = "ownerId = @request.auth.id || @request.auth.isAdmin = true";
    app.save(shops);
  }
  let orgs;
  try { orgs = app.findCollectionByNameOrId("orgs"); } catch (e) { orgs = null; }
  if (orgs) {
    if (!orgs.fields.getByName("claimStatus")) {
      orgs.fields.add(new SelectField({ name: "claimStatus", maxSelect: 1, values: ["none", "pending", "claimed", "rejected"] }));
      orgs.fields.add(new TextField({ name: "claimedBy" }));
      app.save(orgs);
    }
  }
  try {
    app.findCollectionByNameOrId("org_claims");
  } catch (e) {
    const claims = new Collection({
      type: "base",
      name: "org_claims",
      listRule: "userId = @request.auth.id || @request.auth.isAdmin = true",
      viewRule: "userId = @request.auth.id || @request.auth.isAdmin = true",
      createRule: "@request.auth.id != '' && userId = @request.auth.id",
      updateRule: "@request.auth.isAdmin = true",
      deleteRule: null,
      fields: [
        { name: "orgId", type: "text", required: true },
        { name: "userId", type: "text", required: true },
        { name: "note", type: "text" },
        { name: "status", type: "select", maxSelect: 1, values: ["pending", "approved", "rejected"], required: true },
        { name: "handleNote", type: "text" },
      ],
    });
    claims.fields.add(new AutodateField({ name: "created", onCreate: true, onUpdate: false }));
    claims.fields.add(new AutodateField({ name: "updated", onCreate: true, onUpdate: true }));
    app.save(claims);
  }
}, (app) => {
  // down：规则回旧值；新表/新列保留（审计与认领是数据，回滚不丢痕）
  let shops;
  try { shops = app.findCollectionByNameOrId("shops"); } catch (e) { shops = null; }
  if (shops) {
    shops.createRule = null;
    shops.updateRule = null;
    app.save(shops);
  }
});