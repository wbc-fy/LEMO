/// <reference path="../pb_data/types.d.ts" />
/**
 * B6（ROADMAP 批 4）：举报处置审计链 + 组织认领核验。
 * 职责一（reports create）：落一条 report_audit(action=filed) 记**举报时**目标状态
 *   （beforeState 的真相源；targetId 是 legacyId，按 legacyId 查 posts/comments）。
 * 职责二（reports update）：pending→resolved/rejected 时：
 *   - 盖 handlerId/resolvedAt（服务端盖，客户端声称无效）；
 *   - 落 report_audit(action=处置态) 携 beforeState(=filed 行)/afterState(=处置时目标状态)/handleNote；
 *   - **冲突闸**：原态已非 pending 再改态 → 400「已被处理，刷新查看最新结果」
 *     （两位管理员同处一条的可见提示，B6 退出条件）；
 *   - 内部证据只进 report_audit（管理员表），reports.resultNote 才是举报者可见结论。
 * 职责三（org_claims create/update）：申请去重（同组织同人 pending 只一条）+
 *   orgs.claimStatus 联动；管理员批准 → claimedBy 落位 + claimStatus=claimed（人工核验）。
 * 拒绝分支 throw 不 next（§八.20 例外）；放行恒 e.next()；匿名续链交规则拒。
 * 判定逻辑内联 handler 体内（§八.8 顶层函数在 handler 里 ReferenceError）。
 */
/* filed 落痕放 AfterCreateSuccess：create **request** 阶段 record.id 尚未分配
   （save 时才生成），request 钩子里落痕会写空 reportId（隔离探针实锤）。 */
onRecordAfterCreateSuccess(
  (e) => {
    // 注意：PB 0.40 after 钩子 e.auth 恒 null（隔离探针实锤）——filed 落痕不需要
    // 身份（reporterId 在行上），不能拿 e.auth 当门。
    try {
      const kind = e.record.getString("targetKind");
      const legacy = e.record.getString("targetId");
      const coll = kind === "comment" ? "comments" : "posts";
      let state = "";
      try {
        const t = e.app.findFirstRecordByFilter(coll, "legacyId={:t}", { t: legacy });
        state = t.getString("status");
      } catch (err) { /* 目标已删 = 空串（missing 分支处置时自愈） */ }
      const auditCol = e.app.findCollectionByNameOrId("report_audit");
      e.app.save(new Record(auditCol, {
        reportId: e.record.id,
        handlerId: "",
        handleNote: "",
        beforeState: state,
        afterState: "",
        action: "filed",
      }));
    } catch (err) {
      console.log("[reportsaudit] filed 审计落痕失败（不挡举报）: " + err);
    }
    e.next(); // 续钩子链（realtime 广播在后，§八 铁律④）
  },
  "reports"
);

onRecordUpdateRequest(
  (e) => {
    if (e.auth) {
      const original = e.record.original();
      const prev = original.getString("status");
      const next = e.record.getString("status");
      if (prev !== "pending" && next !== prev) {
        throw new BadRequestError("这条举报已被处理，请刷新查看最新结果");
      }
      if (prev !== "pending" && next === prev) {
        // 审查 P2：同状态重提不得静默覆盖公开结论——落 amend 痕（修改人+前后结论）
        const oldNote = original.getString("resultNote");
        const newNote = e.record.getString("resultNote");
        if (newNote !== oldNote) {
          try {
            const auditCol = e.app.findCollectionByNameOrId("report_audit");
            e.app.save(new Record(auditCol, {
              reportId: e.record.id,
              handlerId: e.auth.id,
              handleNote: "",
              beforeState: oldNote,
              afterState: newNote,
              action: "amend",
            }));
          } catch (err) {
            console.log("[reportsaudit] amend 审计落痕失败（不挡结论更新）: " + err);
          }
        }
      }
      if (prev === "pending" && (next === "resolved" || next === "rejected")) {
        e.record.set("handlerId", e.auth.id);
        e.record.set("resolvedAt", new Date().toISOString());
        try {
          const kind = e.record.getString("targetKind");
          const legacy = e.record.getString("targetId");
          const coll = kind === "comment" ? "comments" : "posts";
          let after = "";
          try {
            const t = e.app.findFirstRecordByFilter(coll, "legacyId={:t}", { t: legacy });
            after = t.getString("status");
          } catch (err) { after = "missing"; }
          let before = "";
          try {
            const filed = e.app.findFirstRecordByFilter("report_audit", "reportId={:r} && action='filed'", { r: e.record.id });
            before = filed.getString("beforeState");
          } catch (err) { /* filed 痕缺 = 空串 */ }
          let handleNote = "";
          try {
            const body = e.requestInfo().body || {};
            handleNote = String(body.handleNote || "");
          } catch (err) { /* 读不到 = 空 */ }
          const auditCol = e.app.findCollectionByNameOrId("report_audit");
          e.app.save(new Record(auditCol, {
            reportId: e.record.id,
            handlerId: e.auth.id,
            handleNote: handleNote,
            beforeState: before,
            afterState: after,
            action: next,
          }));
        } catch (err) {
          console.log("[reportsaudit] 处置审计落痕失败（不挡处置）: " + err);
        }
      }
    }
    e.next();
  },
  "reports"
);

onRecordCreateRequest(
  (e) => {
    if (e.auth && !e.auth.isSuperuser()) {
      const orgId = e.record.getString("orgId");
      const userId = e.record.getString("userId");
      try {
        e.app.findFirstRecordByFilter("org_claims", "orgId={:o} && userId={:u} && status='pending'", { o: orgId, u: userId });
        throw new BadRequestError("已提交过该组织的认领申请，等待核验即可");
      } catch (err) {
        if (err instanceof BadRequestError) throw err;
        /* 查无 = 首申请，放行 */
      }
      // 审查 P2：申请人不得自报审批态/处理备注——服务端固定 pending + 清空
      e.record.set("status", "pending");
      e.record.set("handleNote", "");
      try {
        const org = e.app.findRecordById("orgs", orgId);
        if (org.getString("claimStatus") !== "claimed") {
          org.set("claimStatus", "pending");
          e.app.save(org);
        }
      } catch (err) {
        console.log("[reportsaudit] 认领申请联动 orgs 失败（不挡申请）: " + err);
      }
    }
    e.next();
  },
  "org_claims"
);

onRecordUpdateRequest(
  (e) => {
    if (e.auth && !e.auth.isSuperuser()) {
      const original = e.record.original();
      const next = e.record.getString("status");
      if (original.getString("status") === "pending" && (next === "approved" || next === "rejected")) {
        // 审查 P2：批准前核对组织当前归属（已被他人认领 → 拒），查无组织 = 拒（throw 不被 catch 吞）
        const org = e.app.findRecordById("orgs", e.record.getString("orgId"));
        if (next === "approved") {
          if (org.getString("claimStatus") === "claimed" && org.getString("claimedBy") !== e.record.getString("userId")) {
            throw new BadRequestError("该组织已被其他账号认领，请先核验归属");
          }
          org.set("claimStatus", "claimed");
          org.set("claimedBy", e.record.getString("userId"));
        } else if (org.getString("claimStatus") === "pending") {
          org.set("claimStatus", "rejected");
        }
        e.app.save(org);
      }
    }
    e.next();
  },
  "org_claims"
);