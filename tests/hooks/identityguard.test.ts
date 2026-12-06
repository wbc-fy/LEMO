/**
 * identityguard.pb.js 契约测试 —— R-04 创建归属 + 封禁。
 */
import { describe, expect, it } from "vitest";
import { authOf, handlerOf, loadHook, makeApp, makeRecordEvent, MockRecord } from "./_harness";

const CREATE = "onRecordCreateRequest";
const file = "identityguard.pb.js";

describe("注册面", () => {
  it("virtual_collectibles / collection_sets / build_sessions 同一 Create Request", () => {
    const h = loadHook(file);
    expect(h.hooks.map((x) => [x.event, ...x.tags])).toEqual([
      [CREATE, "virtual_collectibles", "collection_sets", "build_sessions"],
    ]);
  });
});

describe("R-04：ownerId/ownerHandle 服务端钉死", () => {
  for (const coll of ["virtual_collectibles", "collection_sets", "build_sessions"]) {
    it(`${coll} 自带他人 ownerId → 覆盖为当前用户`, () => {
      const app = makeApp();
      const rec = new MockRecord({ collection: coll, data: { ownerId: "victim", ownerHandle: "victim" } });
      const ev = makeRecordEvent({
        collection: coll,
        record: rec,
        auth: authOf({ handle: "alice" }, { id: "u1" }),
        app,
      });
      handlerOf(loadHook(file), CREATE)(ev.e);
      expect(rec.data.ownerId).toBe("u1");
      if (coll === "collection_sets") expect(rec.data.ownerHandle).toBe("alice");
      expect(ev.nextCount()).toBe(1);
    });
  }

  it("封禁期用户 → 400 且不续链", () => {
    const app = makeApp();
    const rec = new MockRecord({ collection: "collection_sets", data: {} });
    const ev = makeRecordEvent({
      collection: "collection_sets",
      record: rec,
      auth: authOf({ isBanned: true, bannedUntil: "2099-01-01 00:00:00" }, { id: "u1" }),
      app,
    });
    expect(() => handlerOf(loadHook(file), CREATE)(ev.e)).toThrow(/封禁/);
    expect(ev.nextCount()).toBe(0);
  });

  it("超管豁免：不改写、续链", () => {
    const app = makeApp();
    const rec = new MockRecord({ collection: "collection_sets", data: { ownerId: "seed", ownerHandle: "seed" } });
    const ev = makeRecordEvent({
      collection: "collection_sets",
      record: rec,
      auth: authOf({}, { id: "root", superuser: true }),
      app,
    });
    handlerOf(loadHook(file), CREATE)(ev.e);
    expect(rec.data.ownerId).toBe("seed");
    expect(ev.nextCount()).toBe(1);
  });
});
