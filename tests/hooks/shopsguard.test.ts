/**
 * B6 审查修（P1）店铺收权钩子（backend/pb_hooks/shopsguard.pb.js）离线契约：
 * 店主改 status/ownerId → 400 不续链；店主改资料放行；管理员改 status 放行；
 * 非管理员创建强制 active。
 * 本轮 R-14 扩职：url 协议白名单（https / 可解析 / host 非空 / 无 userinfo），
 * 改链即回到「待复核」（needsReview=true，仅管理员可核准）。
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

describe("注册面：shops 三系", () => {
  it("tag 归属正确", () => {
    const h = loadHook(f);
    expect(h.hooks.map((x) => [x.event, x.tags])).toEqual([
      ["onRecordUpdateRequest", ["shops"]],
      ["onRecordCreateRequest", ["shops"]],
      ["onRecordDeleteRequest", ["shops"]],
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

/* /me/shops 店主自删（迁移 1800011900 只放行本人）：钩子补与 create/update 同口径的封禁拦截。 */
describe("delete：封禁账号不可删", () => {
  const fn = () => handlerOf(loadHook(f), "onRecordDeleteRequest", "shops");

  it("正常店主删除 → 续链", () => {
    const { e, nextCount } = makeRecordEvent({
      app: appWith(false),
      record: new MockRecord({ collection: "shops", data: { ownerId: ME } }),
      auth: authOf({}, { id: ME }),
    });
    fn()(e);
    expect(nextCount()).toBe(1);
  });

  it("封禁未到期 → 400 不续链", () => {
    const { e, nextCount } = makeRecordEvent({
      app: appWith(false),
      record: new MockRecord({ collection: "shops", data: { ownerId: ME } }),
      auth: authOf({ isBanned: true, bannedUntil: "2099-01-01 00:00:00.000Z" }, { id: ME }),
    });
    expect(() => fn()(e)).toThrow();
    expect(nextCount()).toBe(0);
  });

  it("封禁已到期 → 放行", () => {
    const { e, nextCount } = makeRecordEvent({
      app: appWith(false),
      record: new MockRecord({ collection: "shops", data: { ownerId: ME } }),
      auth: authOf({ isBanned: true, bannedUntil: "2000-01-01 00:00:00.000Z" }, { id: ME }),
    });
    fn()(e);
    expect(nextCount()).toBe(1);
  });

  it("超管豁免", () => {
    const { e, nextCount } = makeRecordEvent({
      app: appWith(false),
      record: new MockRecord({ collection: "shops", data: { ownerId: ME } }),
      auth: authOf({ isBanned: true }, { id: ADMIN, superuser: true }),
    });
    fn()(e);
    expect(nextCount()).toBe(1);
  });
});

/* R-14：shops.url 是店主可自维的外链，最终直接进 <a href>。
   服务端必须做协议白名单（前端 zod 只是体验层，API 直写要同口径拒绝）。 */
describe("R-14：url 协议校验（create/update 同口径）", () => {
  const base = {
    ownerId: ME,
    status: "active",
    url: "https://example.com/a",
    platform: "taobao",
    label: "店",
    needsReview: false,
  };
  const createWith = (url: string, auth = authOf({}, { id: ME }), admin = false) => {
    const rec = new MockRecord({ collection: "shops", data: { ...base, url } });
    const ev = makeRecordEvent({ app: appWith(admin), record: rec, auth });
    return { rec, ev };
  };
  const updateWith = (data: Record<string, unknown>, auth = authOf({}, { id: ME }), admin = false) => {
    const rec = row({ ...base, ...data }, base);
    const ev = makeRecordEvent({ app: appWith(admin), record: rec, auth });
    return { rec, ev };
  };

  const bad = [
    ["javascript: 伪协议", "javascript:alert(document.cookie)"],
    ["data: 内联文档", "data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg=="],
    ["缺 host（三斜杠）", "https:///evil"],
    ["带 userinfo", "https://user:pass@example.com/a"],
    ["http 明文", "http://example.com/a"],
    ["非 http(s) 协议", "ftp://example.com/a"],
    ["相对/裸域名", "example.com/a"],
    ["空串", ""],
  ] as const;

  for (const [label, url] of bad) {
    it(`create 拒绝 ${label} → 400 不续链`, () => {
      const { ev } = createWith(url);
      expect(() => handlerOf(loadHook(f), "onRecordCreateRequest", "shops")(ev.e)).toThrow();
      expect(ev.nextCount()).toBe(0);
    });

    it(`update 改链为 ${label} → 400 不续链`, () => {
      const { ev } = updateWith({ url });
      expect(() => handlerOf(loadHook(f), "onRecordUpdateRequest", "shops")(ev.e)).toThrow();
      expect(ev.nextCount()).toBe(0);
    });
  }

  it("合法 https create → 放行，并标记「待复核」（未复核外链不可直接展示）", () => {
    const { rec, ev } = createWith("https://shop.example.com/items?id=1");
    handlerOf(loadHook(f), "onRecordCreateRequest", "shops")(ev.e);
    expect(rec.getString("url")).toBe("https://shop.example.com/items?id=1");
    expect(rec.getBool("needsReview")).toBe(true);
    expect(ev.nextCount()).toBe(1);
  });

  it("店主改 url → needsReview 置 true 且续链（静默标记，不打断保存）", () => {
    const { rec, ev } = updateWith({ url: "https://example.com/new" });
    handlerOf(loadHook(f), "onRecordUpdateRequest", "shops")(ev.e);
    expect(rec.getBool("needsReview")).toBe(true);
    expect(ev.nextCount()).toBe(1);
  });

  it("店主改 url 同时自带 needsReview=false → 仍被置 true（复核位非客户端可改）", () => {
    const { rec, ev } = updateWith({ url: "https://example.com/new", needsReview: false });
    handlerOf(loadHook(f), "onRecordUpdateRequest", "shops")(ev.e);
    expect(rec.getBool("needsReview")).toBe(true);
    expect(ev.nextCount()).toBe(1);
  });

  it("只改 label/平台不改 url → 不误伤（needsReview 保持原值）", () => {
    const { rec, ev } = updateWith({ label: "改名了", platform: "xianyu" });
    handlerOf(loadHook(f), "onRecordUpdateRequest", "shops")(ev.e);
    expect(rec.getBool("needsReview")).toBe(false);
    expect(ev.nextCount()).toBe(1);
  });

  it("管理员改 url → needsReview 置 false（运营改链=已复核）", () => {
    const { rec, ev } = updateWith({ url: "https://example.com/admin-set" }, authOf({ isAdmin: true }, { id: ADMIN }), true);
    handlerOf(loadHook(f), "onRecordUpdateRequest", "shops")(ev.e);
    expect(rec.getString("url")).toBe("https://example.com/admin-set");
    expect(rec.getBool("needsReview")).toBe(false);
    expect(ev.nextCount()).toBe(1);
  });

  it("管理员 create 合法 https → needsReview=false（运营直建视为已复核）", () => {
    const { rec, ev } = createWith("https://example.com/admin-new", authOf({ isAdmin: true }, { id: ADMIN }), true);
    handlerOf(loadHook(f), "onRecordCreateRequest", "shops")(ev.e);
    expect(rec.getBool("needsReview")).toBe(false);
    expect(ev.nextCount()).toBe(1);
  });

  it("存量脏 url 未改动时管理员仍可停用（不在无关编辑上误拒）", () => {
    const legacy = { ...base, url: "javascript:alert(1)", status: "active", needsReview: true };
    const rec = new MockRecord({ collection: "shops", data: { ...legacy, status: "disabled" }, original: legacy });
    const ev = makeRecordEvent({ app: appWith(true), record: rec, auth: authOf({ isAdmin: true }, { id: ADMIN }) });
    handlerOf(loadHook(f), "onRecordUpdateRequest", "shops")(ev.e);
    expect(rec.getString("status")).toBe("disabled");
    expect(ev.nextCount()).toBe(1);
  });
});
