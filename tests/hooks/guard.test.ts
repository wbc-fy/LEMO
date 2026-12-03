/**
 * guard.pb.js 契约测试 —— users 特权字段守卫（批次7/批次10）
 * 断言物：红线5 的「改值续行静默回滚」+ 提权探针六连里可离线复现的部分。
 */
import { describe, expect, it } from "vitest";
import {
  authOf,
  handlerOf,
  loadHook,
  makeApp,
  makeRecordEvent,
  MockRecord,
  wordsTable,
  type AppMockOptions,
} from "./_harness";

function load(words: string[] = []) {
  const opts: AppMockOptions = { tables: wordsTable(words) };
  return { hook: loadHook("guard.pb.js"), app: makeApp(opts) };
}

const UPDATE = "onRecordUpdateRequest";
const CREATE = "onRecordCreateRequest";

describe("注册面（铁律②：Create/Update Request × users 全仓仅本文件）", () => {
  it("users 的 Create/Update Request 与 Delete AfterSuccess 注册", () => {
    const { hook } = load();
    expect(hook.hooks.map((x) => [x.event, ...x.tags])).toEqual([
      [CREATE, "users"],
      [UPDATE, "users"],
      ["onRecordAfterDeleteSuccess", "users"],
    ]);
  });
});

describe("update：特权字段「改值续行」静默回滚", () => {
  const orig = {
    isAdmin: false,
    official: false,
    verified: true,
    isBanned: false,
    bannedUntil: "",
    handle: "alice",
    name: "Alice",
    bio: "hi",
  };

  function attempt(data: Record<string, unknown>, auth = authOf({}, { id: "u1" })) {
    const { hook, app } = load();
    const rec = new MockRecord({ data: { ...orig, ...data }, original: orig });
    const ev = makeRecordEvent({ collection: "users", record: rec, auth, app });
    handlerOf(hook, UPDATE)(ev.e);
    return { rec, next: ev.nextCount };
  }

  it("普通用户自提 isAdmin/official/verified/isBanned/bannedUntil → 全部回滚原值且放行（探针①③④）", () => {
    const { rec, next } = attempt({
      isAdmin: true,
      official: true,
      verified: false,
      isBanned: true,
      bannedUntil: "2099-01-01 00:00:00",
      handle: "alice",
    });
    expect(next()).toBe(1); // 改值续行：请求 200、其余字段照常生效
    expect(rec.data.isAdmin).toBe(false);
    expect(rec.data.official).toBe(false);
    expect(rec.data.verified).toBe(true);
    expect(rec.data.isBanned).toBe(false);
    expect(rec.data.bannedUntil).toBe("");
  });

  it("handle 改动 → 回滚（D4 不可改）", () => {
    const { rec, next } = attempt({ handle: "alice2" });
    expect(rec.data.handle).toBe("alice");
    expect(next()).toBe(1);
  });

  it("管理员改 official/isBanned 放行，handle 仍回滚（职能是运营 flag 不是身份重建）", () => {
    const admin = authOf({ isAdmin: true }, { id: "u_adm" });
    const { rec, next } = attempt({ official: true, isBanned: true, bannedUntil: "2099-01-01 00:00:00", handle: "newhandle" }, admin);
    expect(rec.data.official).toBe(true);
    expect(rec.data.isBanned).toBe(true);
    expect(rec.data.handle).toBe("alice");
    expect(next()).toBe(1);
  });

  it("超管 early-return：零改写、恰好一次 next", () => {
    const root = authOf({}, { id: "root", superuser: true });
    const { rec, next } = attempt({ isAdmin: true, handle: "x" }, root);
    expect(rec.sets).toHaveLength(0);
    expect(next()).toBe(1);
  });

  it("name 改值命中敏感词 → 400 拒绝且不 next（Request 链例外条款，探针⑥）", () => {
    const { hook, app } = load(["坏词"]);
    const rec = new MockRecord({ data: { ...orig, name: "我叫坏词" }, original: orig });
    const ev = makeRecordEvent({ collection: "users", record: rec, auth: authOf({}, { id: "u1" }), app });
    expect(() => handlerOf(hook, UPDATE)(ev.e)).toThrow(/违规词/);
    expect(ev.nextCount()).toBe(0); // 拒绝分支绝不续链
  });

  it("name 未变的存量违规词不拦（改值才查，R4）", () => {
    const dirty = { ...orig, name: "存量坏词" };
    const { hook, app } = load(["坏词"]);
    const rec = new MockRecord({ data: { ...dirty, bio: "只改签名" }, original: dirty });
    const ev = makeRecordEvent({ collection: "users", record: rec, auth: authOf({}, { id: "u1" }), app });
    handlerOf(hook, UPDATE)(ev.e);
    expect(ev.nextCount()).toBe(1);
  });

  it("词表读取异常 → 放行 + next（可用性优先）", () => {
    const hook = loadHook("guard.pb.js");
    const app = makeApp({ failFindAll: ["sensitive_words"] });
    const rec = new MockRecord({ data: { ...orig, name: "新名字" }, original: orig });
    const ev = makeRecordEvent({ collection: "users", record: rec, auth: authOf({}, { id: "u1" }), app });
    handlerOf(hook, UPDATE)(ev.e);
    expect(ev.nextCount()).toBe(1);
  });
});

describe("create：注册压特权字段", () => {
  it("注册自带特权字段 → 压默认值（探针②）", () => {
    const { hook, app } = load();
    const rec = new MockRecord({
      data: { isAdmin: true, official: true, verified: true, isBanned: true, name: "新人", handle: " newbie" },
    });
    const ev = makeRecordEvent({ collection: "users", record: rec, auth: null, app }); // 匿名注册
    handlerOf(hook, CREATE)(ev.e);
    expect(rec.data.isAdmin).toBe(false);
    expect(rec.data.official).toBe(false);
    expect(rec.data.verified).toBe(false);
    expect(rec.data.isBanned).toBe(false);
    expect(ev.nextCount()).toBe(1);
  });

  it("注册昵称命中敏感词 → 400 拒绝且不 next（探针⑥）", () => {
    const { hook, app } = load(["违规"]);
    const rec = new MockRecord({ data: { name: "违规名字", handle: "okguy" } });
    const ev = makeRecordEvent({ collection: "users", record: rec, auth: null, app });
    expect(() => handlerOf(hook, CREATE)(ev.e)).toThrow(/违规词/);
    expect(ev.nextCount()).toBe(0);
  });
});
