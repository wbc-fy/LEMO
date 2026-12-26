/**
 * B6 治理审计钩子（backend/pb_hooks/reportsaudit.pb.js）离线契约：
 * filed 落痕 / 处置盖 handlerId+resolvedAt+审计行 / 冲突闸 400 不续链 /
 * 认领申请去重 + 批准联动 orgs.claimedBy。
 */
import { describe, expect, it } from "vitest";
import { authOf, handlerOf, loadHook, makeApp, makeRecordEvent, MockRecord } from "./_harness";

const f = "reportsaudit.pb.js";
const ADMIN = "adm0000000001";
const ME = "usr0000000001";

describe("注册面：reports 两系 + org_claims 两系", () => {
  it("tag 归属正确", () => {
    const h = loadHook(f);
    expect(h.hooks.map((x) => [x.event, x.tags])).toEqual([
      ["onRecordAfterCreateSuccess", ["reports"]],
      ["onRecordUpdateRequest", ["reports"]],
      ["onRecordCreateRequest", ["org_claims"]],
      ["onRecordUpdateRequest", ["org_claims"]],
    ]);
  });
});

describe("reports after-create：filed 审计落痕（举报时目标状态）", () => {
  it("目标 published → beforeState=published 落 audit 行", () => {
    const target = new MockRecord({ collection: "posts", data: { legacyId: "p1", status: "published" } });
    const app = makeApp({ findFirst: (coll) => (coll === "posts" ? target : null) });
    const rec = new MockRecord({ id: "rep000000001", collection: "reports", data: { targetKind: "post", targetId: "p1", status: "pending" } });
    const { e, nextCount } = makeRecordEvent({ app, record: rec, auth: authOf({}, { id: ME }) });
    handlerOf(loadHook(f), "onRecordAfterCreateSuccess", "reports")(e);
    expect(nextCount()).toBe(1);
    const audit = app.saved.find((s) => s.collection === "report_audit");
    expect(audit?.getString("action")).toBe("filed");
    expect(audit?.getString("beforeState")).toBe("published");
    expect(audit?.getString("reportId")).toBe("rep000000001");
  });
});

describe("reports update：处置盖章 + 冲突闸", () => {
  const fn = () => handlerOf(loadHook(f), "onRecordUpdateRequest", "reports");
  const row = (prev: string, next: string) =>
    new MockRecord({
      id: "rep000000001",
      collection: "reports",
      data: { targetKind: "post", targetId: "p1", status: next, resultNote: "核查后已处置" },
      original: { targetKind: "post", targetId: "p1", status: prev },
    });
  const appWith = () =>
    makeApp({
      findFirst: (coll) =>
        coll === "posts"
          ? new MockRecord({ collection: "posts", data: { legacyId: "p1", status: "removed" } })
          : coll === "report_audit"
            ? new MockRecord({ collection: "report_audit", data: { reportId: "rep000000001", action: "filed", beforeState: "published" } })
            : null,
    });

  it("pending→resolved：盖 handlerId/resolvedAt + 审计行携前后态与内部备注", () => {
    const app = appWith();
    const { e, nextCount } = makeRecordEvent({ app, record: row("pending", "resolved"), auth: authOf({}, { id: ADMIN }), body: { handleNote: "内部：广告实锤" } });
    fn()(e);
    expect(nextCount()).toBe(1);
    expect(e.record && (e.record as MockRecord).getString("handlerId")).toBe(ADMIN);
    expect((e.record as MockRecord).getString("resolvedAt")).not.toBe("");
    const audit = app.saved.find((s) => s.collection === "report_audit" && s.getString("action") === "resolved");
    expect(audit?.getString("beforeState")).toBe("published");
    expect(audit?.getString("afterState")).toBe("removed");
    expect(audit?.getString("handleNote")).toBe("内部：广告实锤");
  });

  it("已 resolved 再改 rejected → 400 冲突闸且不续链（双管理员可见提示）", () => {
    const { e, nextCount } = makeRecordEvent({ app: appWith(), record: row("resolved", "rejected"), auth: authOf({}, { id: ADMIN }) });
    expect(() => fn()(e)).toThrow();
    expect(nextCount()).toBe(0);
  });

  it("已 resolved 编辑结论（态不变）放行", () => {
    const { e, nextCount } = makeRecordEvent({ app: appWith(), record: row("resolved", "resolved"), auth: authOf({}, { id: ADMIN }) });
    fn()(e);
    expect(nextCount()).toBe(1);
  });
});

describe("org_claims：申请去重 + 批准联动", () => {
  it("同人同组织已有 pending → 400", () => {
    const app = makeApp({
      findFirst: (coll) => (coll === "org_claims" ? new MockRecord({ collection: "org_claims", data: { status: "pending" } }) : null),
    });
    const rec = new MockRecord({ collection: "org_claims", data: { orgId: "org1", userId: ME, status: "pending" } });
    const { e, nextCount } = makeRecordEvent({ app, record: rec, auth: authOf({}, { id: ME }) });
    expect(() => handlerOf(loadHook(f), "onRecordCreateRequest", "org_claims")(e)).toThrow();
    expect(nextCount()).toBe(0);
  });

  it("批准 → orgs.claimStatus=claimed + claimedBy=申请人", () => {
    const org = new MockRecord({ id: "org1", collection: "orgs", data: { claimStatus: "pending" } });
    const app = makeApp({ byId: (coll, id) => (coll === "orgs" && id === "org1" ? org : null) });
    const rec = new MockRecord({
      collection: "org_claims",
      data: { orgId: "org1", userId: ME, status: "approved" },
      original: { orgId: "org1", userId: ME, status: "pending" },
    });
    const { e, nextCount } = makeRecordEvent({ app, record: rec, auth: authOf({}, { id: ADMIN }) });
    handlerOf(loadHook(f), "onRecordUpdateRequest", "org_claims")(e);
    expect(nextCount()).toBe(1);
    expect(org.getString("claimStatus")).toBe("claimed");
    expect(org.getString("claimedBy")).toBe(ME);
  });
});

describe("reports update：审查 P2 同状态重提落 amend 痕", () => {
  const fn = () => handlerOf(loadHook(f), "onRecordUpdateRequest", "reports");
  const row = (oldNote: string, newNote: string) =>
    new MockRecord({
      id: "rep000000001",
      collection: "reports",
      data: { targetKind: "post", targetId: "p1", status: "resolved", resultNote: newNote },
      original: { targetKind: "post", targetId: "p1", status: "resolved", resultNote: oldNote },
    });

  it("同状态改结论 → amend 痕携修改人与前后结论", () => {
    const app = makeApp();
    const { e, nextCount } = makeRecordEvent({ app, record: row("旧结论", "新结论"), auth: authOf({}, { id: "adm0000000001" }) });
    fn()(e);
    expect(nextCount()).toBe(1);
    const amend = app.saved.find((s) => s.collection === "report_audit" && s.getString("action") === "amend");
    expect(amend?.getString("beforeState")).toBe("旧结论");
    expect(amend?.getString("afterState")).toBe("新结论");
    expect(amend?.getString("handlerId")).toBe("adm0000000001");
  });

  it("同状态同结论 → 不落 amend", () => {
    const app = makeApp();
    const { e, nextCount } = makeRecordEvent({ app, record: row("同", "同"), auth: authOf({}, { id: "adm0000000001" }) });
    fn()(e);
    expect(nextCount()).toBe(1);
    expect(app.saved.filter((s) => s.collection === "report_audit").length).toBe(0);
  });
});

describe("org_claims：审查 P2 创建强制 pending + 批准核对归属", () => {
  it("申请人自报 approved/handleNote → 被盖回 pending/空", () => {
    const org = new MockRecord({ id: "org1", collection: "orgs", data: { claimStatus: "none" } });
    const app = makeApp({ byId: (coll, id) => (coll === "orgs" && id === "org1" ? org : null), findFirst: () => null });
    const rec = new MockRecord({ collection: "org_claims", data: { orgId: "org1", userId: ME, status: "approved", handleNote: "自批" } });
    const { e, nextCount } = makeRecordEvent({ app, record: rec, auth: authOf({}, { id: ME }) });
    handlerOf(loadHook(f), "onRecordCreateRequest", "org_claims")(e);
    expect(rec.getString("status")).toBe("pending");
    expect(rec.getString("handleNote")).toBe("");
    expect(nextCount()).toBe(1);
  });

  it("组织已被他人认领时批准 → 400 不续链", () => {
    const org = new MockRecord({ id: "org1", collection: "orgs", data: { claimStatus: "claimed", claimedBy: "oth0000000001" } });
    const app = makeApp({ byId: (coll, id) => (coll === "orgs" && id === "org1" ? org : null) });
    const rec = new MockRecord({
      collection: "org_claims",
      data: { orgId: "org1", userId: ME, status: "approved" },
      original: { orgId: "org1", userId: ME, status: "pending" },
    });
    const { e, nextCount } = makeRecordEvent({ app, record: rec, auth: authOf({}, { id: "adm0000000001" }) });
    expect(() => handlerOf(loadHook(f), "onRecordUpdateRequest", "org_claims")(e)).toThrow();
    expect(nextCount()).toBe(0);
  });
});
