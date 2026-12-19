/**
 * 改件事件计数路由（backend/pb_hooks/events.pb.js）离线契约测试。
 * 测真实钩子文件本体（harness vm 沙箱跑源码）。覆盖面：
 *   注册面（两路由一 cron 错峰）/ 入参三档 400 / 不可见 404 / 去重首写与复写两分支
 *   （persons 只加一次、total 每次都加、SQL 自增形状）/ authorId 钩子侧盖 /
 *   D3 量级桶（<10 藏、10+/100+/1000+）/ 异常 500 不吞链。
 */
import { describe, expect, it } from "vitest";
import { authOf, loadHook, makeApp, makeRouteEvent, MockRecord } from "./_harness";

const f = "events.pb.js";
const ME = "usr0000000001";

function route(method: string, path: string) {
  const h = loadHook(f);
  const hit = h.routes.find((r) => r.method === method && r.path === path);
  if (!hit) throw new Error("未注册路由: " + method + " " + path);
  return { h, fn: hit.fn };
}

const partRow = (over: Record<string, unknown> = {}) =>
  new MockRecord({ id: "mp1", collection: "mod_parts", data: { status: "published", authorId: ME, ...over } });

/** days 行"建前查无、建后回读"的状态化 findFirst（harness 对 falsy 转 throw = PB 查无语义） */
function appWithSavedLookup(extra: Parameters<typeof makeApp>[0] = {}) {
  const holder: { app: ReturnType<typeof makeApp> | null } = { app: null };
  const app = makeApp({
    ...extra,
    findFirst:
      extra.findFirst ??
      ((coll: string) => (holder.app ? holder.app.saved.find((s) => s.collection === coll) ?? null : null)),
  });
  holder.app = app;
  return app;
}

function evFor(body: Record<string, unknown>, opts: { app?: ReturnType<typeof makeApp>; auth?: MockRecord | null; realIP?: string; query?: Record<string, string> } = {}) {
  return makeRouteEvent({ app: opts.app ?? makeApp(), auth: opts.auth, body, query: opts.query, realIP: opts.realIP ?? "203.0.113.9" });
}

describe("注册面：events.pb.js 三路由 + 一 cron", () => {
  it("routerAdd 路径全仓唯一形态、cron 与 counters/lifecycle 错峰", () => {
    const h = loadHook(f);
    expect(h.routes.map((r) => [r.method, r.path])).toEqual([
      ["POST", "/api/lemo/mod-events"],
      ["GET", "/api/lemo/mod-magnitude"],
      ["POST", "/api/lemo/mod-stats"],
    ]);
    expect(h.crons.map((c) => [c.name, c.expr])).toEqual([["mod_event_seen_clean", "23 19 * * *"]]);
  });
});

describe("POST /api/lemo/mod-events：入参与可见性", () => {
  it("缺 partId / 坏 kind / jump 缺 link → 三档 400 可区分", () => {
    const { fn } = route("POST", "/api/lemo/mod-events");
    expect((fn(evFor({ kind: "jump", link: "x" })) as { status: number }).status).toBe(400);
    expect((fn(evFor({ partId: "mp1", kind: "play" })) as { status: number }).status).toBe(400);
    expect((fn(evFor({ partId: "mp1", kind: "jump" })) as { status: number }).status).toBe(400);
  });

  it("M2-a 体验两种 kind 收（experience_open / experience），旧枚举不受影响", () => {
    const { fn } = route("POST", "/api/lemo/mod-events");
    const app = appWithSavedLookup({ byId: (c, id) => (id === "mp1" ? partRow() : null) });
    const open = fn(evFor({ partId: "mp1", kind: "experience_open" }, { app })) as { status: number };
    const done = fn(evFor({ partId: "mp1", kind: "experience" }, { app })) as { status: number };
    expect(open.status).toBe(200);
    expect(done.status).toBe(200);
  });

  it("改件不存在 → 404（不泄露存在性给乱猜的 id）", () => {
    const { fn } = route("POST", "/api/lemo/mod-events");
    const r = fn(evFor({ partId: "ghost", kind: "download" })) as { status: number };
    expect(r.status).toBe(404);
  });

  it("draft 件：游客与他人 404，作者本人可试计", () => {
    const { fn } = route("POST", "/api/lemo/mod-events");
    const app = appWithSavedLookup({ byId: (c, id) => (id === "mp1" ? partRow({ status: "draft" }) : null) });
    const guest = fn(evFor({ partId: "mp1", kind: "download" }, { app })) as { status: number };
    expect(guest.status).toBe(404);
    const other = fn(evFor({ partId: "mp1", kind: "download" }, { app, auth: authOf({}, { id: "oth000000001" }) })) as { status: number };
    expect(other.status).toBe(404);
    const author = fn(evFor({ partId: "mp1", kind: "download" }, { app, auth: authOf({}, { id: ME }) })) as { status: number };
    expect(author.status).toBe(200);
  });
});

describe("POST /api/lemo/mod-events：D2 去重两分支", () => {
  const daysRow = (persons: number, total: number) =>
    new MockRecord({ id: "day1", collection: "mod_event_days", data: { persons, total } });

  it("首写：建 seen 行 + days 行，SQL 同时加 persons 与 total，authorId 钩子侧盖（客户端传无效）", () => {
    const { fn } = route("POST", "/api/lemo/mod-events");
    const app = appWithSavedLookup({ byId: (c, id) => (id === "mp1" ? partRow() : null) });
    const e = evFor({ partId: "mp1", kind: "jump", link: "https://shop.example/1", authorId: "hacker" }, { app });
    const r = fn(e) as { status: number; data: { deduped: boolean } };
    expect(r.status).toBe(200);
    expect(r.data.deduped).toBe(false);
    const seen = app.saved.find((s) => s.collection === "mod_event_seen");
    const days = app.saved.find((s) => s.collection === "mod_event_days");
    expect(seen?.getString("dedupKey")).toMatch(/^[0-9a-f]{32}$/);
    expect(days?.getString("authorId")).toBe(ME); // 不是 hacker
    const sql = app.queries.map((q) => q.sql).join(" ");
    expect(sql).toContain("`persons` = COALESCE(`persons`, 0) + 1");
    expect(sql).toContain("`total` = COALESCE(`total`, 0) + 1");
  });

  it("复写（同 ip+ua+link+kind+日）：seen UNIQUE 冲突 → 只加 total 不加 persons", () => {
    const { fn } = route("POST", "/api/lemo/mod-events");
    const app = makeApp({
      byId: (c, id) => (id === "mp1" ? partRow() : null),
      findFirst: () => daysRow(1, 2),
      saveShouldThrow: (rec) => rec.collection === "mod_event_seen",
    });
    const r = fn(evFor({ partId: "mp1", kind: "jump", link: "https://shop.example/1" }, { app })) as {
      status: number;
      data: { deduped: boolean };
    };
    expect(r.status).toBe(200);
    expect(r.data.deduped).toBe(true);
    const sql = app.queries.map((q) => q.sql).join(" ");
    expect(sql).toContain("`total` = COALESCE(`total`, 0) + 1");
    expect(sql).not.toContain("`persons` = COALESCE(`persons`, 0) + 1");
  });

  it("同 ip 不同 link = 不同人次（D2 的同链接是去重键的一部分）", () => {
    const { fn } = route("POST", "/api/lemo/mod-events");
    const keys: string[] = [];
    const app = appWithSavedLookup({ byId: (c, id) => (id === "mp1" ? partRow() : null) });
    const origSave = app.save;
    app.save = (rec) => {
      if (rec.collection === "mod_event_seen") keys.push(rec.getString("dedupKey"));
      origSave(rec);
    };
    fn(evFor({ partId: "mp1", kind: "jump", link: "https://a.example/" }, { app }));
    fn(evFor({ partId: "mp1", kind: "jump", link: "https://b.example/" }, { app }));
    expect(keys).toHaveLength(2);
    expect(keys[0]).not.toBe(keys[1]);
  });

  it("事务整体抛错 → 500 且错误只进日志（R-23 固定中文文案）", () => {
    const { fn } = route("POST", "/api/lemo/mod-events");
    const app = makeApp({ byId: (c, id) => (id === "mp1" ? partRow() : null) });
    app.runInTransaction = () => {
      throw new Error("mock: tx 崩");
    };
    const r = fn(evFor({ partId: "mp1", kind: "download" }, { app })) as {
      status: number;
      data: Record<string, unknown>;
    };
    expect(r.status).toBe(500);
    expect(r.data.error).toBe("操作失败，请稍后重试");
    expect(String(r.data.error)).not.toContain("mock:");
  });
});

describe("GET /api/lemo/mod-magnitude：D3 量级桶", () => {
  const mag = (persons: number) => {
    const { fn } = route("GET", "/api/lemo/mod-magnitude");
    const app = makeApp({
      byFilter: (coll) =>
        coll === "mod_event_days"
          ? [new MockRecord({ collection: coll, data: { persons, total: persons * 2 } })]
          : [],
    });
    const r = fn(evFor({}, { app, query: { partId: "mp1" } })) as { status: number; data: { magnitudes: Record<string, string> } };
    return r.data.magnitudes;
  };

  it("缺 partId → 400", () => {
    const { fn } = route("GET", "/api/lemo/mod-magnitude");
    const r = fn(evFor({}, { app: makeApp() })) as { status: number };
    expect(r.status).toBe(400);
  });

  it("R-23：内部异常返回固定中文文案（不回传 String(err)）", () => {
    const { fn } = route("GET", "/api/lemo/mod-magnitude");
    const ev = evFor({}, { app: makeApp(), query: { partId: "mp1" } });
    (ev as { requestInfo: () => never }).requestInfo = () => {
      throw new Error("mock: requestInfo 崩溃");
    };
    const r = fn(ev) as { status: number; data: Record<string, unknown> };
    expect(r.status).toBe(500);
    expect(r.data.error).toBe("操作失败，请稍后重试");
    expect(String(r.data.error)).not.toContain("mock:");
  });

  it("<10 藏、10/100/1000 三档量级（真值不出这个路由）", () => {
    expect(mag(9).download).toBe("");
    expect(mag(10).download).toBe("10+");
    expect(mag(99).download).toBe("10+");
    expect(mag(100).download).toBe("100+");
    expect(mag(1000).download).toBe("1000+");
  });
});

describe("POST /api/lemo/mod-stats：B4 服务端汇总权限与口径", () => {
  const day = (partId: string, kind: string, dayKey: string, persons: number, total: number, authorId = ME) =>
    new MockRecord({ collection: "mod_event_days", data: { partId, kind, dayKey, persons, total, authorId } });
  const rows = [
    day("mp1", "jump", "2026-11-01", 2, 5),
    day("mp1", "jump", "2026-11-02", 3, 4),
    day("mp2", "download", "2026-11-02", 1, 1),
    day("mp1", "experience", "2026-11-02", 2, 2),
  ];
  const app = (sample = rows) =>
    makeApp({
      byFilter: (coll, filter, sort, limit, offset, params) => {
        if (coll !== "mod_event_days") return [];
        let out = sample.filter((r) => r.getString("authorId") === (params as Record<string, string>).a);
        const f = (params as Record<string, string>).f;
        const t = (params as Record<string, string>).t;
        const p = (params as Record<string, string>).p;
        if (f) out = out.filter((r) => r.getString("dayKey") >= f);
        if (t) out = out.filter((r) => r.getString("dayKey") <= t);
        if (p) out = out.filter((r) => r.getString("partId") === p);
        if (sort === "dayKey" && limit === 1) return out.slice(0, 1);
        return out;
      },
      byId: (coll, id) =>
        coll === "users"
          ? new MockRecord({ id, collection: "users", data: { isAdmin: id === "adm0000000001" } })
          : coll === "mod_parts"
            ? new MockRecord({ id, collection: "mod_parts", data: { title: "件" + id } })
            : null,
    });
  const call = (body: Record<string, unknown>, auth: MockRecord | null, sample?: MockRecord[]) =>
    route("POST", "/api/lemo/mod-stats").fn(makeRouteEvent({ app: app(sample), auth, body })) as { status: number; data: Record<string, unknown> };

  it("匿名 401", () => {
    expect(call({}, null).status).toBe(401);
  });

  it("本人读自己：跨日 persons 求和=累计日人次，total 求和=次数", () => {
    const r = call({}, authOf({}, { id: ME }));
    expect(r.status).toBe(200);
    const kinds = r.data.kinds as Record<string, { persons: number; total: number }>;
    expect(kinds.jump).toEqual({ persons: 5, total: 9 });
    expect(kinds.download).toEqual({ persons: 1, total: 1 });
    expect(kinds.experience).toEqual({ persons: 2, total: 2 });
    expect(r.data.earliestDay).toBe("2026-11-01");
  });

  it("普通用户代读他人 403", () => {
    expect(call({ authorId: "oth0000000001" }, authOf({}, { id: ME })).status).toBe(403);
  });

  it("只有超过上限才提示截断，同一批记录同时用于日趋势和总览", () => {
    const actor = authOf({}, { id: ME });
    const sample = Array<MockRecord>(5000).fill(day("mp1", "jump", "2026-11-01", 1, 2));
    expect(call({}, actor, sample).data.truncated).toBe(false);
    sample.push(day("mp1", "jump", "2026-11-02", 10, 30));
    const { data } = call({}, actor, sample);
    expect(data.truncated).toBe(true);
    expect(data.daily).toEqual([{ dayKey: "2026-11-01", kinds: { jump: { persons: 5000, total: 10000 } } }]);
    expect(data.kinds).toMatchObject({ jump: { persons: 5000, total: 10000 } });
  });

  it("isAdmin 可代读；区间闭区间过滤生效", () => {
    const r = call({ authorId: ME, from: "2026-11-02", to: "2026-11-02" }, authOf({}, { id: "adm0000000001" }));
    expect(r.status).toBe(200);
    const kinds = r.data.kinds as Record<string, { persons: number; total: number }>;
    expect(kinds.jump).toEqual({ persons: 3, total: 4 });
    expect((r.data.parts as unknown[]).length).toBe(2);
  });

  it("partId 过滤 + 坏日期 400 + 起晚于止 400", () => {
    const r = call({ partId: "mp2" }, authOf({}, { id: ME }));
    expect((r.data.kinds as Record<string, { persons: number }>).download.persons).toBe(1);
    expect((r.data.parts as Array<{ partId: string }>).map((x) => x.partId)).toEqual(["mp2"]);
    expect(call({ from: "2026/11/01" }, authOf({}, { id: ME })).status).toBe(400);
    expect(call({ from: "2026-11-03", to: "2026-11-01" }, authOf({}, { id: ME })).status).toBe(400);
  });
});
