/**
 * B5 展柜/收藏集版本校验钩子（backend/pb_hooks/cabinetrev.pb.js）离线契约。
 * 三集合各一 handler；expectedUpdatedAt（body 或 query）与库原值不符 = 400 不续链；
 * 不带基线放行（旧客户端兼容）；超管豁免。
 */
import { describe, expect, it } from "vitest";
import { authOf, handlerOf, loadHook, makeApp, makeRecordEvent, MockRecord } from "./_harness";

const f = "cabinetrev.pb.js";
const ME = "usr0000000001";
const BASE = "2026-11-23 01:02:03.000Z";

describe("注册面：三集合各占一个 update handler", () => {
  it("tag 归属正确且不与既有占用者相撞", () => {
    const h = loadHook(f);
    expect(h.hooks.map((x) => [x.event, x.tags])).toEqual([
      ["onRecordUpdateRequest", ["collection_sets"]],
      ["onRecordUpdateRequest", ["owned_models"]],
      ["onRecordUpdateRequest", ["virtual_collectibles"]],
      ["onRecordUpdateRequest", ["build_sessions"]],
    ]);
  });
});

for (const coll of ["collection_sets", "owned_models", "virtual_collectibles"]) {
  describe(`${coll}：版本基线校验`, () => {
    const fn = () => handlerOf(loadHook(f), "onRecordUpdateRequest", coll);
    const row = () =>
      new MockRecord({ id: "row000000001", collection: coll, data: { ownerId: ME, updated: BASE }, original: { ownerId: ME, updated: BASE } });

    it("基线不符 → 抛错且不续链", () => {
      const { e, nextCount } = makeRecordEvent({ app: makeApp(), record: row(), auth: authOf({}, { id: ME }), body: { expectedUpdatedAt: "2026-11-22 00:00:00.000Z" } });
      expect(() => fn()(e)).toThrow();
      expect(nextCount()).toBe(0);
    });

    it("基线相符 → 续链", () => {
      const { e, nextCount } = makeRecordEvent({ app: makeApp(), record: row(), auth: authOf({}, { id: ME }), body: { expectedUpdatedAt: BASE } });
      fn()(e);
      expect(nextCount()).toBe(1);
    });

    it("query 基线同样生效（multipart 路径）", () => {
      const { e, nextCount } = makeRecordEvent({ app: makeApp(), record: row(), auth: authOf({}, { id: ME }), query: { expectedUpdatedAt: "stale" } });
      expect(() => fn()(e)).toThrow();
      expect(nextCount()).toBe(0);
    });

    it("不带基线放行（旧客户端兼容）", () => {
      const { e, nextCount } = makeRecordEvent({ app: makeApp(), record: row(), auth: authOf({}, { id: ME }) });
      fn()(e);
      expect(nextCount()).toBe(1);
    });

    it("超管豁免（运营代改是职能）", () => {
      const { e, nextCount } = makeRecordEvent({ app: makeApp(), record: row(), auth: authOf({}, { id: "adm0000000001", superuser: true }), body: { expectedUpdatedAt: "stale" } });
      fn()(e);
      expect(nextCount()).toBe(1);
    });
  });
}

describe("R-04：更新侧归属/ownerHandle 回滚", () => {
  it("collection_sets 把 ownerId/ownerHandle 改走 → 回滚为原 owner 派生值", () => {
    const app = makeApp({
      byId: (coll, id) => (coll === "users" && id === ME ? new MockRecord({ id: ME, data: { handle: "alice" } }) : undefined),
    });
    const rec = new MockRecord({
      id: "row000000001",
      collection: "collection_sets",
      data: { ownerId: "victim", ownerHandle: "victim", updated: BASE },
      original: { ownerId: ME, ownerHandle: "alice", updated: BASE },
    });
    const ev = makeRecordEvent({ app, record: rec, auth: authOf({}, { id: ME }) });
    handlerOf(loadHook(f), "onRecordUpdateRequest", "collection_sets")(ev.e);
    expect(rec.data.ownerId).toBe(ME);
    expect(rec.data.ownerHandle).toBe("alice");
    expect(ev.nextCount()).toBe(1);
  });

  it("owned_models 把 ownerId 改走 → 回滚", () => {
    const rec = new MockRecord({
      id: "row000000002",
      collection: "owned_models",
      data: { ownerId: "victim", updated: BASE },
      original: { ownerId: ME, updated: BASE },
    });
    const ev = makeRecordEvent({ app: makeApp(), record: rec, auth: authOf({}, { id: ME }) });
    handlerOf(loadHook(f), "onRecordUpdateRequest", "owned_models")(ev.e);
    expect(rec.data.ownerId).toBe(ME);
  });
});
