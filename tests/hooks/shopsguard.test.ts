/**
 * B6 审查修（P1）店铺收权钩子（backend/pb_hooks/shopsguard.pb.js）离线契约：
 * 店主改 status/ownerId → 400 不续链；店主改资料放行；管理员改 status 放行；
 * 非管理员创建强制 active。
 */
import { describe, expect, it } from "vitest";
import { authOf, handlerOf, loadHook, makeApp, makeRecordEvent, MockRecord } from "./_harness";

const f = "shopsguard.pb.js";
const ME = "usr0000000001";
const ADMIN = "adm0000000001";

const appWith = (isAdmin: boolean) =>
  makeApp({ byId: (coll, id) => (coll === "users" ? new MockRecord({ id, collection: "users", data: { isAdmin } }) : null) });

const row = (data: Record<string, unknown>, original: Record<string, unknown>) =>
  new MockRecord({ id: "shop000000001", collection: "shops", data, original });

describe("注册面：shops 两系", () => {
  it("tag 归属正确", () => {
    const h = loadHook(f);
    expect(h.hooks.map((x) => [x.event, x.tags])).toEqual([
      ["onRecordUpdateRequest", ["shops"]],
      ["onRecordCreateRequest", ["shops"]],
    ]);
  });
});

describe("update：店主不可改 status/ownerId", () => {
  const fn = () => handlerOf(loadHook(f), "onRecordUpdateRequest", "shops");
  const base = { ownerId: ME, status: "disabled", url: "https://example.com/a", label: "店" };

  it("店主把停用改回 active → 400 不续链", () => {
    const { e, nextCount } = makeRecordEvent({ app: appWith(false), record: row({ ...base, status: "active" }, base), auth: authOf({}, { id: ME }) });
    expect(() => fn()(e)).toThrow();
    expect(nextCount()).toBe(0);
  });

  it("店主改 ownerId → 400 不续链", () => {
    const { e, nextCount } = makeRecordEvent({ app: appWith(false), record: row({ ...base, ownerId: "oth0000000001" }, base), auth: authOf({}, { id: ME }) });
    expect(() => fn()(e)).toThrow();
    expect(nextCount()).toBe(0);
  });

  it("店主改 url/label 放行续链", () => {
    const { e, nextCount } = makeRecordEvent({ app: appWith(false), record: row({ ...base, url: "https://example.com/b" }, base), auth: authOf({}, { id: ME }) });
    fn()(e);
    expect(nextCount()).toBe(1);
  });

  it("管理员恢复展示放行续链", () => {
    const { e, nextCount } = makeRecordEvent({ app: appWith(true), record: row({ ...base, status: "active" }, base), auth: authOf({}, { id: ADMIN }) });
    fn()(e);
    expect(nextCount()).toBe(1);
  });

  it("超管豁免", () => {
    const { e, nextCount } = makeRecordEvent({ app: appWith(false), record: row({ ...base, status: "active" }, base), auth: authOf({}, { id: ADMIN, superuser: true }) });
    fn()(e);
    expect(nextCount()).toBe(1);
  });
});

describe("create：非管理员强制 active", () => {
  it("店主创建带 disabled → 被盖回 active 且续链", () => {
    const rec = new MockRecord({ collection: "shops", data: { ownerId: ME, status: "disabled", url: "https://example.com", platform: "taobao" } });
    const { e, nextCount } = makeRecordEvent({ app: appWith(false), record: rec, auth: authOf({}, { id: ME }) });
    handlerOf(loadHook(f), "onRecordCreateRequest", "shops")(e);
    expect(rec.getString("status")).toBe("active");
    expect(nextCount()).toBe(1);
  });
});