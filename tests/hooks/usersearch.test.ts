/**
 * 用户搜索路由（backend/pb_hooks/usersearch.pb.js）的契约测试。
 *
 * 只断言"不碰真 DB 就能验证"的部分：
 *   1) 关键词 >64 字符截断（不把搜索页打成错误态）；
 *   2) `%` / `_` / `\` 走 LIKE 转义且 SQL 带 `ESCAPE`（用户输入按字面量匹配）；
 *   3) 分页收敛 1..1000 / perPage 1..100；
 *   4) 只搜未封禁账号，认证位从 designer_grants 现查（codes + certified 列存在）；
 *   5) 三种排序的 SQL 口径。
 *
 * 真库的分页/代表作品/用户资料失败 500 由 REST 探针覆盖；这里加载的是真实钩子源码。
 */
import { describe, expect, it } from "vitest";
import { loadHook, makeRouteEvent } from "./_harness";
import type { AppMock } from "./_harness";

const FILE = "usersearch.pb.js";

interface QueryCall {
  sql: string;
  params: Record<string, unknown> | null;
}

interface UserApp {
  queries: QueryCall[];
  runInTransaction(cb: (tx: UserApp) => void): void;
  db(): { newQuery(sql: string): unknown };
  findRecordsByFilter(): unknown[];
}

/** 让 handler 的 all()/one() 落进同一份 queries；默认空页，不触发资料/代表作查询 */
function makeUserApp(rows: Array<Record<string, unknown>> = [], total = 0): UserApp {
  const queries: QueryCall[] = [];
  const query = (sql: string) => {
    const push = (params: Record<string, unknown> | null) => queries.push({ sql, params });
    const readAll = (target: unknown[], params: Record<string, unknown> | null) => {
      push(params);
      for (const row of rows) target.push({ ...row });
    };
    const readOne = (target: Record<string, unknown>, params: Record<string, unknown> | null) => {
      push(params);
      target.c = total;
    };
    return {
      all: (target: unknown[]) => readAll(target, null),
      one: (target: Record<string, unknown>) => readOne(target, null),
      bind: (params: Record<string, unknown>) => ({
        all: (target: unknown[]) => readAll(target, params),
        one: (target: Record<string, unknown>) => readOne(target, params),
        execute: () => {
          push(params);
          return { rowsAffected: () => 1, lastInsertId: () => 0 };
        },
      }),
    };
  };
  const app: UserApp = {
    queries,
    runInTransaction: (cb) => cb(app),
    db: () => ({ newQuery: (sql: string) => query(sql) }),
    findRecordsByFilter: () => [],
  };
  return app;
}

function call(body: Record<string, unknown>, app = makeUserApp()) {
  const hook = loadHook(FILE);
  const route = hook.routes.find((r) => r.path === "/api/lemo/users/query");
  if (!route) throw new Error("usersearch.pb.js 未注册 /api/lemo/users/query");
  const res = route.fn(makeRouteEvent({ app: app as unknown as AppMock, body })) as {
    status: number;
    data: { ok?: boolean; page?: number; perPage?: number; users?: unknown[] };
  };
  return { res, app, hook };
}

const listQuery = (app: UserApp): QueryCall => {
  const hit = app.queries.find((q) => q.sql.includes("LEFT JOIN mod_parts") && q.sql.includes("LIMIT"));
  if (!hit) throw new Error("未发出分页查询");
  return hit;
};

describe("usersearch.pb.js 输入边界：关键词", () => {
  it("超过 64 字符被截断（保持 200 + 正常查询）", () => {
    const { res, app } = call({ keyword: "a".repeat(120), page: 1, perPage: 20 });
    expect(res.status).toBe(200);
    expect(res.data.ok).toBe(true);
    expect(listQuery(app).params?.kw).toBe("%" + "a".repeat(64) + "%");
  });

  it("% / _ / \\ 转义为字面量，SQL 带 ESCAPE", () => {
    const { res, app } = call({ keyword: "100%_\\", page: 1, perPage: 20 });
    expect(res.status).toBe(200);
    const q = listQuery(app);
    expect(q.sql).toContain("LIKE {:kw} ESCAPE '\\'");
    expect(q.params?.kw).toBe("%100\\%\\_\\\\%");
  });

  it("空关键词不列出账号，不读数据库", () => {
    for (const keyword of ["   ", null, {}, []]) {
      const { app, res } = call({ keyword });
      expect(app.queries).toHaveLength(0);
      expect(res.data).toMatchObject({ users: [], totalItems: 0 });
    }
  });
});

describe("usersearch.pb.js 输入边界：分页", () => {
  it("页码收敛到 1000（超大页码不构造巨型 OFFSET）", () => {
    const { res, app } = call({ keyword: "甲", page: 999999, perPage: 20 });
    expect(listQuery(app).sql).toContain("OFFSET 19980");
    expect(res.data.page).toBe(1000);
  });

  it("页码 0 / 负数 / 非数字回落到 1", () => {
    for (const page of [0, -3, "abc", null]) {
      const { res, app } = call({ keyword: "甲", page, perPage: 20 });
      expect(listQuery(app).sql).toContain("OFFSET 0");
      expect(res.data.page).toBe(1);
    }
  });

  it("perPage 上限 100，下限回落 20", () => {
    expect(listQuery(call({ keyword: "甲", perPage: 500 }, makeUserApp()).app).sql).toContain("LIMIT 100");
    expect(listQuery(call({ keyword: "甲", perPage: 0 }, makeUserApp()).app).sql).toContain("LIMIT 20");
  });
});

describe("usersearch.pb.js 口径：封禁/认证/排序", () => {
  it("只搜未封禁账号；认证位与 codes 从 designer_grants 现查", () => {
    const { app } = call({ keyword: "甲", page: 1, perPage: 20 });
    const sql = listQuery(app).sql;
    expect(sql).toContain("COALESCE(u.isBanned, 0) = 0");
    expect(sql).toContain("FROM designer_grants h");
    expect(sql).toContain("h.code = 'certified'");
    expect(sql).toContain("group_concat(h2.code)");
    /* 无任何荣誉的用户 group_concat 返回 NULL：DynamicModel 字符串列扫 NULL 会 500 */
    expect(sql).toContain("COALESCE((SELECT group_concat(h2.code)");
  });

  it("推荐优先精确与前缀匹配，然后认证、官方、作品数，最新按最近作品时间；作品数按作品数", () => {
    expect(listQuery(call({ keyword: "甲", sort: "recommend" }).app).sql).toContain(
      "END, certified DESC, official DESC, worksCount DESC, name ASC, id ASC"
    );
    expect(listQuery(call({ keyword: "甲", sort: "latest" }).app).sql).toContain(
      "ORDER BY lastWorkAt DESC, worksCount DESC, name ASC, id ASC"
    );
    expect(listQuery(call({ keyword: "甲", sort: "works" }).app).sql).toContain(
      "ORDER BY worksCount DESC, name ASC, id ASC"
    );
  });

  it("空页也返回 200（不把'没有用户'打成错误）", () => {
    const { res } = call({ keyword: "没有这个人" });
    expect(res.status).toBe(200);
    expect(res.data).toMatchObject({ ok: true, totalItems: 0, users: [] });
  });
});
