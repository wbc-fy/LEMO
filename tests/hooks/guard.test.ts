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

/** V3.1.1：权限边界的失败即拒 = ApiError(503) + 不续链 */
function expectRejected503(fn: () => void) {
  let caught: unknown = null;
  try {
    fn();
  } catch (err) {
    caught = err;
  }
  expect(caught).toBeTruthy();
  const err = caught as { status?: number; message?: string };
  expect(err.status).toBe(503);
  expect(String(err.message)).toContain("暂时无法校验账号权限");
}

describe("注册面（铁律②：Create/Update Request × users 全仓仅本文件）", () => {
  it("users 的 Create/Update Request 与 Delete AfterSuccess 注册", () => {
    const { hook } = load();
    expect(hook.hooks.map((x) => [x.event, ...x.tags])).toEqual([
      [CREATE, "users"],
      [UPDATE, "users"],
      ["onRecordDeleteRequest", "users"],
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

  it("普通用户和管理员改资料均不能伪造手机核验，未绑定也能正常更新", () => {
    for (const isAdmin of [false, true]) {
      const { rec, next } = attempt({ smsReceipt: "fake", bio: "更新资料" }, authOf({ isAdmin }, { id: "u1" }));
      expect(rec.data.smsReceipt).toBeFalsy();
      expect(rec.data.bio).toBe("更新资料");
      expect(next()).toBe(1);
    }
  });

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

  it("词表读取异常 → 503 拒绝", () => {
    const hook = loadHook("guard.pb.js");
    const app = makeApp({ failFindAll: ["sensitive_words"] });
    const rec = new MockRecord({ data: { ...orig, name: "新名字" }, original: orig });
    const ev = makeRecordEvent({ collection: "users", record: rec, auth: authOf({}, { id: "u1" }), app });
    expect(() => handlerOf(hook, UPDATE)(ev.e)).toThrow(/无法审核/);
    expect(ev.nextCount()).toBe(0);
  });

  /* V3.1.1：权限边界的回滚失败必须拒绝，不能"回滚不了就放行"（提权落库窗口）。 */
  it("取不到 original → 503 拒绝且不 next", () => {
    const { hook, app } = load();
    const rec = new MockRecord({ data: { ...orig, isAdmin: true }, original: orig });
    (rec as unknown as { original: () => never }).original = () => {
      throw new Error("db read failed");
    };
    const ev = makeRecordEvent({ collection: "users", record: rec, auth: authOf({}, { id: "u1" }), app });
    expectRejected503(() => handlerOf(hook, UPDATE)(ev.e));
    expect(ev.nextCount()).toBe(0);
  });

  it("特权回滚 set 抛错 → 503 拒绝且不 next（isAdmin 不会落库）", () => {
    const { hook, app } = load();
    const rec = new MockRecord({ data: { ...orig, isAdmin: true }, original: orig });
    (rec as unknown as { set: () => never }).set = () => {
      throw new Error("write failed");
    };
    const ev = makeRecordEvent({ collection: "users", record: rec, auth: authOf({}, { id: "u1" }), app });
    expectRejected503(() => handlerOf(hook, UPDATE)(ev.e));
    expect(ev.nextCount()).toBe(0);
  });

  it("update 事件缺 record → 503 拒绝", () => {
    const { hook, app } = load();
    const ev = makeRecordEvent({ collection: "users", record: null, auth: authOf({}, { id: "u1" }), app });
    expectRejected503(() => handlerOf(hook, UPDATE)(ev.e));
    expect(ev.nextCount()).toBe(0);
  });
});

describe("create：注册压特权字段", () => {
  it("注册自带特权字段 → 压默认值（探针②）", () => {
    const { hook, app } = load();
    const rec = new MockRecord({
      data: { smsReceipt: "fake", isAdmin: true, official: true, verified: true, isBanned: true, name: "新人", handle: " newbie" },
    });
    const ev = makeRecordEvent({ collection: "users", record: rec, auth: null, app }); // 匿名注册
    handlerOf(hook, CREATE)(ev.e);
    expect(rec.data.isAdmin).toBe(false);
    expect(rec.data.official).toBe(false);
    expect(rec.data.verified).toBe(false);
    expect(rec.data.isBanned).toBe(false);
    expect(rec.data.smsReceipt).toBe("");
    expect(ev.nextCount()).toBe(1);
  });

  it("注册昵称命中敏感词 → 400 拒绝且不 next（探针⑥）", () => {
    const { hook, app } = load(["违规"]);
    const rec = new MockRecord({ data: { name: "违规名字", handle: "okguy" } });
    const ev = makeRecordEvent({ collection: "users", record: rec, auth: null, app });
    expect(() => handlerOf(hook, CREATE)(ev.e)).toThrow(/违规词/);
    expect(ev.nextCount()).toBe(0);
  });

  it("压特权字段失败 → 503 拒绝且不 next（不能带着 isAdmin 落库）", () => {
    const { hook, app } = load();
    const rec = new MockRecord({ data: { isAdmin: true, verified: true, handle: "evil" } });
    (rec as unknown as { set: () => never }).set = () => {
      throw new Error("write failed");
    };
    const ev = makeRecordEvent({ collection: "users", record: rec, auth: null, app });
    expectRejected503(() => handlerOf(hook, CREATE)(ev.e));
    expect(ev.nextCount()).toBe(0);
  });

  it("R-06/R-25：严格模式下 TURNSTILE_SECRET 缺失 → 503 fail-closed", () => {
    const hook = loadHook("guard.pb.js", { env: { LEMO_SECURITY_STRICT: "1" } });
    const rec = new MockRecord({ data: { handle: "newbie" } });
    const ev = makeRecordEvent({ collection: "users", record: rec, auth: null, app: makeApp() });
    let caught: unknown = null;
    try { handlerOf(hook, CREATE)(ev.e); } catch (err) { caught = err; }
    expect((caught as { status?: number })?.status).toBe(503);
    expect(ev.nextCount()).toBe(0);
  });

  it("R-05 复审：处罚记录查询异常 → 503 且不 next（封禁检查不得放行）", () => {
    const app = makeApp({ byFilter: () => { throw new Error("db down"); } });
    const rec = new MockRecord({ data: { handle: "newbie", name: "新人" } });
    const ev = makeRecordEvent({ collection: "users", record: rec, auth: null, app });
    let caught: unknown = null;
    try { handlerOf(loadHook("guard.pb.js"), CREATE)(ev.e); } catch (err) { caught = err; }
    expect((caught as { status?: number })?.status).toBe(503);
    expect(ev.nextCount()).toBe(0);
  });

  it("R-05：被封禁 handle 重新注册 → 400 且不 next", () => {
    const app = makeApp({
      byFilter: (coll) => {
        if (coll === "user_sanctions") return [new MockRecord({ data: { handle: "banned", active: true } })];
        return [];
      },
    });
    const rec = new MockRecord({ data: { handle: "banned", name: "新人" } });
    const ev = makeRecordEvent({ collection: "users", record: rec, auth: null, app });
    expect(() => handlerOf(loadHook("guard.pb.js"), CREATE)(ev.e)).toThrow(/已被封禁/);
    expect(ev.nextCount()).toBe(0);
  });
});

describe("R-24：注册 handle 服务端校验", () => {
  const register = (handle: string, app = makeApp()) => {
    const rec = new MockRecord({ data: { handle, name: "新人" } });
    const ev = makeRecordEvent({ collection: "users", record: rec, auth: null, app });
    return { rec, ev, hook: loadHook("guard.pb.js") };
  };

  const expectBadHandle = (handle: string) => {
    const { hook, ev } = register(handle);
    let caught: unknown = null;
    try { handlerOf(hook, CREATE)(ev.e); } catch (err) { caught = err; }
    expect(caught).toBeTruthy();
    expect(String((caught as Error).message)).toContain(
      "用户名须为 3-20 位小写字母、数字或下划线，且不能是保留名"
    );
    expect(ev.nextCount()).toBe(0);
  };

  it("大写 / 过短 / 过长 / 非法字符 / 保留名 → 400 且不 next", () => {
    expectBadHandle("Newbie");            // 大写
    expectBadHandle("ab");                // 过短
    expectBadHandle("a".repeat(21));      // 过长
    expectBadHandle("bad-name");          // 非法字符
    expectBadHandle("admin");             // 保留名
    expectBadHandle("lemo");              // 保留名（品牌词）
    expectBadHandle("");                  // 空 handle 不允许新注册
  });

  it("合法 handle 放行（3/20 边界与下划线）", () => {
    for (const handle of ["abc", "a".repeat(20), "lemon_01"]) {
      const { hook, ev } = register(handle);
      handlerOf(hook, CREATE)(ev.e);
      expect(ev.nextCount()).toBe(1);
    }
  });

  it("大小写变体不能绕过封禁记录（封禁 banned，注册 BANNED）→ 400 不 next", () => {
    const app = makeApp({
      byFilter: (coll, filter, sort, limit, offset, params) => {
        if (coll === "user_sanctions") {
          return String(params.h || "").toLowerCase() === "banned"
            ? [new MockRecord({ data: { handle: "banned", active: true } })]
            : [];
        }
        return [];
      },
    });
    const rec = new MockRecord({ data: { handle: "BANNED", name: "新人" } });
    const ev = makeRecordEvent({ collection: "users", record: rec, auth: null, app });
    expect(() => handlerOf(loadHook("guard.pb.js"), CREATE)(ev.e)).toThrow(/用户名须为/);
    expect(ev.nextCount()).toBe(0);
  });

  it("handle 校验先于处罚表查询（非法 handle 不触达 user_sanctions）", () => {
    const seen: string[] = [];
    const app = makeApp({
      byFilter: (coll, filter, sort, limit, offset, params) => {
        if (coll === "user_sanctions") seen.push(String(params.h || ""));
        return [];
      },
    });
    const rec = new MockRecord({ data: { handle: " Mad_User ", name: "新人" } });
    const ev = makeRecordEvent({ collection: "users", record: rec, auth: null, app });
    expect(() => handlerOf(loadHook("guard.pb.js"), CREATE)(ev.e)).toThrow(/用户名须为/);
    expect(seen).toEqual([]); // 非法 handle 不得再读处罚表
  });
});

describe("R-21：avatarStyle.url 服务端剥离", () => {
  const evilStyle = {
    gradient: ["#101820", "#f2aa4c"],
    emoji: "🦅",
    url: "https://evil.example/avatar.png",
  };

  it("create：avatarStyle 带 url → 落库前剥掉，渐变/emoji 保留", () => {
    const { hook, app } = load();
    const rec = new MockRecord({ data: { handle: "newbie", name: "新人", avatarStyle: { ...evilStyle } } });
    const ev = makeRecordEvent({ collection: "users", record: rec, auth: null, app });
    handlerOf(hook, CREATE)(ev.e);
    const style = rec.data.avatarStyle as Record<string, unknown>;
    expect(style.url).toBeUndefined();
    expect(style.gradient).toEqual(evilStyle.gradient);
    expect(style.emoji).toBe("🦅");
    expect(ev.nextCount()).toBe(1);
  });

  it("update：avatarStyle 带 url → 落库前剥掉，其余字段照常生效", () => {
    const orig = { isAdmin: false, official: false, verified: true, handle: "alice", name: "Alice", bio: "hi" };
    const { hook, app } = load();
    const rec = new MockRecord({ data: { ...orig, avatarStyle: { ...evilStyle } }, original: orig });
    const ev = makeRecordEvent({ collection: "users", record: rec, auth: authOf({}, { id: "u1" }), app });
    handlerOf(hook, UPDATE)(ev.e);
    const style = rec.data.avatarStyle as Record<string, unknown>;
    expect(style.url).toBeUndefined();
    expect(style.gradient).toEqual(evilStyle.gradient);
    expect(style.emoji).toBe("🦅");
    expect(ev.nextCount()).toBe(1);
  });

  it("avatarStyle 无 url 时不改动（零 diff）", () => {
    const { hook, app } = load();
    const style = { gradient: ["#101820", "#f2aa4c"], emoji: "🦅" };
    const rec = new MockRecord({ data: { handle: "newbie", name: "新人", avatarStyle: { ...style } } });
    const ev = makeRecordEvent({ collection: "users", record: rec, auth: null, app });
    handlerOf(hook, CREATE)(ev.e);
    expect(rec.data.avatarStyle).toEqual(style);
    expect(ev.nextCount()).toBe(1);
  });
});

describe("R-05：封禁账号不能自删", () => {
  it("普通用户删除自己且 isBanned=true → 400 不 next", () => {
    const app = makeApp();
    const rec = new MockRecord({ collection: "users", data: { isBanned: true } });
    const ev = makeRecordEvent({ collection: "users", record: rec, auth: authOf({ isBanned: true }, { id: "u1" }), app });
    expect(() => handlerOf(loadHook("guard.pb.js"), "onRecordDeleteRequest")(ev.e)).toThrow(/不能自行注销/);
    expect(ev.nextCount()).toBe(0);
  });

  it("非封禁用户自删 → 放行", () => {
    const app = makeApp();
    const rec = new MockRecord({ collection: "users", data: { isBanned: false } });
    const ev = makeRecordEvent({ collection: "users", record: rec, auth: authOf({}, { id: "u1" }), app });
    handlerOf(loadHook("guard.pb.js"), "onRecordDeleteRequest")(ev.e);
    expect(ev.nextCount()).toBe(1);
  });
});
