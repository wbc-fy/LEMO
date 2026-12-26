/**
 * messages.pb.js 契约测试 —— 私信三数据路由（批次12④）
 * 断言物：read 结构性只动"我是接收方"的行、hide 按角色置位 + 非当事人 404
 * 反枚举、admin 上下文的三重闸门（登录→管理员→**审计闸门**）。
 */
import { describe, expect, it } from "vitest";
import { authOf, loadHook, makeApp, makeRouteEvent, MockRecord, wordsTable, type AppMock } from "./_harness";

function call(app: AppMock, path: string, opts: { body?: Record<string, unknown>; query?: Record<string, string>; auth?: MockRecord | null } = {}) {
  const h = loadHook("messages.pb.js");
  const route = h.routes.find((r) => r.path === path);
  if (!route) throw new Error("路由未注册: " + path);
  return route.fn(makeRouteEvent({ app, auth: opts.auth ?? null, body: opts.body, query: opts.query })) as {
    status: number;
    data: Record<string, unknown>;
  };
}

const ME = "u_me";
const PEER = "u_peer";

describe("注册面", () => {
  it("三条路由：read/hide POST、message-context GET", () => {
    const h = loadHook("messages.pb.js");
    expect(h.routes.map((r) => [r.method, r.path])).toEqual([
      ["POST", "/api/lemo/messages/read"],
      ["POST", "/api/lemo/messages/hide"],
      ["GET", "/api/lemo/admin/message-context"],
      ["POST", "/api/lemo/messages/send"],
    ]);
  });
});

describe("① read：未读置位", () => {
  it("未登录 401 / 缺 peerId 400", () => {
    expect(call(makeApp(), "/api/lemo/messages/read", { body: { peerId: PEER } }).status).toBe(401);
    expect(call(makeApp(), "/api/lemo/messages/read", { body: {}, auth: authOf({}, { id: ME }) }).status).toBe(400);
  });

  it("filter 结构性限定 recipientId=本人 && senderId=对端 && 未读；逐行置 read", () => {
    const seenFilters: string[] = [];
    const unread1 = new MockRecord({ id: "m1", data: { recipientId: ME, senderId: PEER, read: false } });
    const unread2 = new MockRecord({ id: "m2", data: { recipientId: ME, senderId: PEER, read: false } });
    const app = makeApp({
      byFilter: (coll, filter) => {
        if (coll === "private_messages") {
          seenFilters.push(filter);
          return [unread1, unread2];
        }
        return [];
      },
    });
    const res = call(app, "/api/lemo/messages/read", { body: { peerId: PEER }, auth: authOf({}, { id: ME }) });
    expect(res.status).toBe(200);
    expect(res.data).toEqual({ ok: true, marked: 2 });
    expect(seenFilters[0]).toContain("recipientId={:me}"); // 只动"我是接收方"的行（我发的行 read 恒 false）
    expect(unread1.data.read).toBe(true);
    expect(unread2.data.read).toBe(true);
    expect(app.saved).toEqual([unread1, unread2]); // save 触发 update 广播 = 红点递减数据源
  });
});

describe("② hide：单方隐藏 / 管理员双端软删", () => {
  const msg = () => new MockRecord({ id: "m9", data: { senderId: PEER, recipientId: ME, read: false } });

  it("未登录 401 / 缺参 400 / 查无 404", () => {
    expect(call(makeApp(), "/api/lemo/messages/hide", { body: { messageId: "m9" } }).status).toBe(401);
    expect(call(makeApp(), "/api/lemo/messages/hide", { body: {}, auth: authOf({}, { id: ME }) }).status).toBe(400);
    expect(call(makeApp(), "/api/lemo/messages/hide", { body: { messageId: "ghost" }, auth: authOf({}, { id: ME }) }).status).toBe(404);
  });

  it("非当事人 404（与查无同文案，反枚举不泄露存在性）且零写入", () => {
    const m = msg();
    const app = makeApp({ byId: (coll, id) => (coll === "private_messages" && id === "m9" ? m : undefined) });
    const res = call(app, "/api/lemo/messages/hide", { body: { messageId: "m9" }, auth: authOf({}, { id: "u_stranger" }) });
    expect(res.status).toBe(404);
    expect(app.saved).toHaveLength(0);
  });

  it("接收方隐藏 → 只置 deletedForRecipient，不碰 read", () => {
    const m = msg();
    const app = makeApp({ byId: (coll, id) => (coll === "private_messages" && id === "m9" ? m : undefined) });
    const res = call(app, "/api/lemo/messages/hide", { body: { messageId: "m9" }, auth: authOf({}, { id: ME }) });
    expect(res.status).toBe(200);
    expect(m.data.deletedForRecipient).toBe(true);
    expect(m.data.deletedForSender).toBeUndefined();
    expect(m.data.read).toBe(false); // 隐藏≠已读，语义分离
  });

  it("发送方隐藏 → 只置 deletedForSender；管理员 → 双端置位（举报处置留审计痕）", () => {
    const sender = msg();
    const appS = makeApp({ byId: () => sender });
    call(appS, "/api/lemo/messages/hide", { body: { messageId: "m9" }, auth: authOf({}, { id: PEER }) });
    expect(sender.data.deletedForSender).toBe(true);
    expect(sender.data.deletedForRecipient).toBeUndefined();

    const adminMsg = msg();
    const missing = makeApp({ byId: () => adminMsg });
    expect(call(missing, "/api/lemo/messages/hide", { body: { messageId: "m9" }, auth: authOf({ isAdmin: true }, { id: "u_adm" }) }).status).toBe(404);
    const appA = makeApp({ byId: () => adminMsg, findFirst: () => new MockRecord({id:"report",data:{status:"pending",reporterId:ME}}) });
    call(appA, "/api/lemo/messages/hide", { body: { messageId: "m9" }, auth: authOf({ isAdmin: true }, { id: "u_adm" }) });
    expect(adminMsg.data.deletedForSender).toBe(true);
    expect(adminMsg.data.deletedForRecipient).toBe(true);
  });
});

describe("③ admin/message-context：三重闸门", () => {
  const target = () => new MockRecord({ id: "m5", data: { senderId: PEER, recipientId: ME, text: "内容", read: false } });

  it("未登录 401 → 普通用户 403", () => {
    expect(call(makeApp(), "/api/lemo/admin/message-context", { query: { messageId: "m5" } }).status).toBe(401);
    const res = call(makeApp(), "/api/lemo/admin/message-context", {
      query: { messageId: "m5" },
      auth: authOf({}, { id: ME }),
    });
    expect(res.status).toBe(403);
  });

  it("管理员但无关联举报行 → 404（审计闸门：操作员不能凭权窥私）", () => {
    const app = makeApp({ byId: () => target() });
    const res = call(app, "/api/lemo/admin/message-context", {
      query: { messageId: "m5" },
      auth: authOf({ isAdmin: true }, { id: "u_adm" }),
    });
    expect(res.status).toBe(404);
    expect(res.data.error).toContain("举报");
  });

  it("缺 messageId 400；有举报 → 200 最小字段形状 + 仅被举报消息", () => {
    const admin = authOf({ isAdmin: true }, { id: "u_adm" });
    expect(call(makeApp(), "/api/lemo/admin/message-context", { query: {}, auth: admin }).status).toBe(400);

    const t = target();
    const rows = Array.from({ length: 12 }, (_, i) =>
      new MockRecord({ id: "m" + i, data: { senderId: i % 2 ? ME : PEER, recipientId: i % 2 ? PEER : ME, text: "msg" + i, read: true } }),
    );
    const report = new MockRecord({ id: "rep1", data: { reason: "spam", detail: "d", reporterId: ME, status: "pending" } });
    const app = makeApp({
      findFirst: (coll) => (coll === "reports" ? report : undefined),
      byId: (coll, id) => {
        if (coll === "private_messages" && id === "m5") return t;
        if (coll === "users") return new MockRecord({ id, data: { handle: "h" + id, name: "n" + id } });
        return undefined;
      },
      byFilter: (coll, filter, sort) => {
        expect(sort).toBe("created"); // 会话窗口按时间升序
        return coll === "private_messages" ? rows : [];
      },
    });
    const res = call(app, "/api/lemo/admin/message-context", { query: { messageId: "m5" }, auth: admin });
    expect(res.status).toBe(200);
    const ctx = res.data.context as Array<{ id: string }>;
    expect(ctx.map((m) => m.id)).toEqual(["m5"]); // 不披露相邻消息
    expect(res.data.target).toMatchObject({ id: "m5", senderId: PEER, recipientId: ME, text: "内容" });
    expect(res.data.report).toMatchObject({ id: "rep1", reason: "spam", status: "pending" });
  });
});

describe("POST /api/lemo/messages/send：B5 请求标识去重 + 拉黑镜像", () => {
  const ME = "usr0000000001";
  const PEER = "usr0000000002";
  const route = () => {
    const h = loadHook("messages.pb.js");
    const hit = h.routes.find((r) => r.path === "/api/lemo/messages/send");
    if (!hit) throw new Error("send 路由未注册");
    return hit.fn;
  };
  const call = (body: Record<string, unknown>, opts: { auth?: MockRecord | null; blocks?: MockRecord | null; dup?: MockRecord | null } = {}) => {
    const app = makeApp({
      findFirst: (coll) => (coll === "private_messages" ? opts.dup ?? null : null),
      /* 拉黑查询走 findRecordsByFilter（查无=空数组，只有真异常才 throw） */
      byFilter: (coll) => (coll === "user_blocks" && opts.blocks ? [opts.blocks] : []),
    });
    return route()(makeRouteEvent({ app, auth: opts.auth === undefined ? authOf({}, { id: ME }) : opts.auth, body })) as { status: number; data: Record<string, unknown> };
  };

  it("匿名 401；空文本/缺接收方/自送 400", () => {
    expect(call({ recipientId: PEER, text: "hi" }, { auth: null }).status).toBe(401);
    expect(call({ recipientId: PEER, text: "  " }).status).toBe(400);
    expect(call({ text: "hi" }).status).toBe(400);
    expect(call({ recipientId: ME, text: "hi" }).status).toBe(400);
  });

  it("对方拉黑我 → 400 对方拒收；我拉黑对方 → 400 黑名单文案（moderation 逐字镜像）", () => {
    const blockedByPeer = new MockRecord({ collection: "user_blocks", data: { blockerId: PEER, blockedId: ME } });
    const r1 = call({ recipientId: PEER, text: "hi" }, { blocks: blockedByPeer });
    expect(r1.status).toBe(400);
    expect((r1.data as { error: string }).error).toBe("对方拒收你的私信");
    const blockedByMe = new MockRecord({ collection: "user_blocks", data: { blockerId: ME, blockedId: PEER } });
    const r2 = call({ recipientId: PEER, text: "hi" }, { blocks: blockedByMe });
    expect((r2.data as { error: string }).error).toBe("你已将对方加入黑名单，移除后才能发送");
  });

  it("同 token 重发 → 200 deduped=true 回原行（不建新行）", () => {
    const orig = new MockRecord({ id: "msg000000001", collection: "private_messages", data: { senderId: ME, recipientId: PEER, text: "hi", clientToken: "tok-1" } });
    const app = makeApp({ findFirst: (coll) => (coll === "private_messages" ? orig : null) });
    const r = route()(makeRouteEvent({ app, auth: authOf({}, { id: ME }), body: { recipientId: PEER, text: "hi", clientToken: "tok-1" } })) as { status: number; data: { deduped: boolean; message: { id: string } } };
    expect(r.status).toBe(200);
    expect(r.data.deduped).toBe(true);
    expect(r.data.message.id).toBe("msg000000001");
    expect(app.saved.length).toBe(0);
  });

  it("首发送建行：senderId 盖本人 + clientToken 落库", () => {
    const app = makeApp({ findFirst: () => null });
    const r = route()(makeRouteEvent({ app, auth: authOf({}, { id: ME }), body: { recipientId: PEER, text: " hi ", clientToken: "tok-2" } })) as { status: number; data: { deduped: boolean } };
    expect(r.status).toBe(200);
    expect(r.data.deduped).toBe(false);
    expect(app.saved.length).toBe(1);
    expect(app.saved[0].getString("senderId")).toBe(ME);
    expect(app.saved[0].getString("text")).toBe("hi");
    expect(app.saved[0].getString("clientToken")).toBe("tok-2");
  });
});

/* V3.1.1：路由用 e.app.save 直写，绕过 moderation 的 Record Request 钩子；
   封禁兜底与私信敏感词必须在路由内自校（与 moderation 同口径、同文案）。 */
describe("POST /api/lemo/messages/send：封禁与敏感词镜像", () => {
  const ME = "usr0000000001";
  const PEER = "usr0000000002";
  const send = (body: Record<string, unknown>, opts: { auth: MockRecord; tables?: Record<string, MockRecord[]> }) => {
    const app = makeApp({ findFirst: () => null, tables: opts.tables });
    const r = loadHook("messages.pb.js").routes.find((x) => x.path === "/api/lemo/messages/send")!.fn(
      makeRouteEvent({ app, auth: opts.auth, body }),
    ) as { status: number; data: Record<string, unknown> };
    return { r, app };
  };

  it("被封禁账号（旧 token 直写）→ 400 账号已被封禁，不建行", () => {
    const { r, app } = send(
      { recipientId: PEER, text: "hi" },
      { auth: authOf({ isBanned: true, bannedUntil: "2099-12-31 23:59:59" }, { id: ME }) },
    );
    expect(r.status).toBe(400);
    expect(r.data.error).toBe("账号已被封禁");
    expect(app.saved.length).toBe(0);
  });

  it("bannedUntil 已到期 / isAdmin → 放行（与 authRule、moderation 同口径）", () => {
    const expired = send(
      { recipientId: PEER, text: "hi" },
      { auth: authOf({ isBanned: true, bannedUntil: "2000-01-01 00:00:00" }, { id: ME }) },
    );
    expect(expired.r.status).toBe(200);
    expect(expired.app.saved.length).toBe(1);

    const admin = send(
      { recipientId: PEER, text: "hi" },
      { auth: authOf({ isBanned: true, isAdmin: true }, { id: ME }) },
    );
    expect(admin.r.status).toBe(200);
  });

  it("敏感词命中 → 400 违规词文案，不建行（大小写不敏感）", () => {
    const { r, app } = send(
      { recipientId: PEER, text: "这里有 BADWORD 出现" },
      { auth: authOf({}, { id: ME }), tables: wordsTable(["badword"]) },
    );
    expect(r.status).toBe(400);
    expect(String(r.data.error)).toContain("违规词");
    expect(app.saved.length).toBe(0);
  });

  it("超管豁免敏感词（与 moderation 的超管豁免一致）", () => {
    const { r } = send(
      { recipientId: PEER, text: "这里有 badword" },
      { auth: authOf({}, { id: ME, superuser: true }), tables: wordsTable(["badword"]) },
    );
    expect(r.status).toBe(200);
  });

  it("词表读取异常 → 503 拒绝", () => {
    const app = makeApp({ findFirst: () => null, failFindAll: ["sensitive_words"] });
    const h = loadHook("messages.pb.js");
    const r = h.routes.find((x) => x.path === "/api/lemo/messages/send")!.fn(
      makeRouteEvent({ app, auth: authOf({}, { id: ME }), body: { recipientId: PEER, text: "hi" } }),
    ) as { status: number };
    expect(r.status).toBe(503);
  });

  /* 二次审查（2026-12-05）：权限边界不允许"读不到就照发"。
     封禁判定异常、拉黑查询异常都必须失败即拒，且不写库。 */
  it("封禁判定异常 → 503 拒绝，不建行", () => {
    const brokenAuth = {
      id: ME,
      getBool: () => { throw new Error("auth record 读取失败"); },
      getString: () => "",
      isSuperuser: () => false,
    } as unknown as MockRecord;
    const app = makeApp({ findFirst: () => null });
    const r = loadHook("messages.pb.js").routes.find((x) => x.path === "/api/lemo/messages/send")!.fn(
      makeRouteEvent({ app, auth: brokenAuth, body: { recipientId: PEER, text: "hi" } }),
    ) as { status: number; data: { error: string } };
    expect(r.status).toBe(503);
    expect(r.data.error).toContain("暂时无法校验发送权限");
    expect(app.saved.length).toBe(0);
  });

  it("拉黑查询异常 → 503 拒绝（不是「未拉黑」），不建行", () => {
    const app = makeApp({
      findFirst: () => null,
      byFilter: () => { throw new Error("sql: database is locked"); },
    });
    const r = loadHook("messages.pb.js").routes.find((x) => x.path === "/api/lemo/messages/send")!.fn(
      makeRouteEvent({ app, auth: authOf({}, { id: ME }), body: { recipientId: PEER, text: "hi" } }),
    ) as { status: number; data: { error: string } };
    expect(r.status).toBe(503);
    expect(app.saved.length).toBe(0);
  });

  it("未拉黑（查询返回空数组）→ 正常发送", () => {
    const app = makeApp({ findFirst: () => null, byFilter: () => [] });
    const r = loadHook("messages.pb.js").routes.find((x) => x.path === "/api/lemo/messages/send")!.fn(
      makeRouteEvent({ app, auth: authOf({}, { id: ME }), body: { recipientId: PEER, text: "hi" } }),
    ) as { status: number };
    expect(r.status).toBe(200);
    expect(app.saved.length).toBe(1);
  });
});

describe("R-23：内部异常不回传 String(err)", () => {
  const fixed = "操作失败，请稍后重试";
  const assertFixed = (res: { status: number; data: Record<string, unknown> }) => {
    expect(res.status).toBe(500);
    expect(res.data.error).toBe(fixed);
    expect(String(res.data.error)).not.toContain("mock:");
  };

  it("read：查询与降级全表都失败 → 500 固定文案", () => {
    const app = makeApp({
      byFilter: () => { throw new Error("mock: byFilter 崩"); },
      failFindAll: ["private_messages"],
    });
    assertFixed(call(app, "/api/lemo/messages/read", { body: { peerId: PEER }, auth: authOf({}, { id: ME }) }));
  });

  it("hide：save 抛错 → 500 固定文案", () => {
    const m = new MockRecord({ id: "m9", data: { senderId: PEER, recipientId: ME, read: false } });
    const app = makeApp({
      byId: (coll, id) => (coll === "private_messages" && id === "m9" ? m : undefined),
      saveShouldThrow: () => true,
    });
    assertFixed(call(app, "/api/lemo/messages/hide", { body: { messageId: "m9" }, auth: authOf({}, { id: ME }) }));
  });

  it("message-context：目标行读取抛错 → 500 固定文案", () => {
    const t = new MockRecord({ id: "m5", data: { senderId: PEER, recipientId: ME, text: "内容", read: false } });
    (t as unknown as { getString: () => never }).getString = () => {
      throw new Error("mock: 字段读取崩溃");
    };
    const report = new MockRecord({ id: "rep1", data: { reason: "spam", status: "open" } });
    const app = makeApp({
      findFirst: (coll) => (coll === "reports" ? report : undefined),
      byId: (coll, id) => (coll === "private_messages" && id === "m5" ? t : undefined),
    });
    assertFixed(call(app, "/api/lemo/admin/message-context", {
      query: { messageId: "m5" },
      auth: authOf({ isAdmin: true }, { id: "u_adm" }),
    }));
  });
});
