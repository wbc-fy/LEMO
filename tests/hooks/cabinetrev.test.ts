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
