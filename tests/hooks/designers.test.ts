/**
 * 设计师索引路由（backend/pb_hooks/designers.pb.js）的输入边界契约测试。
 *
 * 只测"不碰真 DB 就能断言"的三件事（2026-12-07 复审 P2）：
 *   1) 关键词超长截断到 64，不是 400——搜索框粘贴长文本不把整页打成错误态；
 *   2) `%` / `_` / `\` 走了 LIKE 转义且 SQL 带 `ESCAPE`，用户输入按字面量匹配；
 *   3) 页码收敛到 1..1000，超大页码不会构造出巨型 OFFSET。
 *
 * 真库的分页正确性、代表作窗口函数、作者资料失败必须 500 等，仍由
 * tests/pocketbase 与 REST 探针覆盖；这里用的是 vm 沙箱里的**真实钩子源码**。
 */
import { describe, expect, it } from "vitest";
import { loadHook, makeRouteEvent } from "./_harness";
import type { AppMock } from "./_harness";

const FILE = "designers.pb.js";

interface QueryCall {
  sql: string;
  params: Record<string, unknown> | null;
}

interface DesignerApp {
  queries: QueryCall[];
  runInTransaction(cb: (tx: DesignerApp) => void): void;
  db(): { newQuery(sql: string): unknown };
  findRecordsByFilter(): unknown[];
}

/** 让 handler 的 all()/one() 落进同一份 queries，行数据由 rows 提供（默认空页） */
function makeDesignerApp(rows: Array<Record<string, unknown>> = [], total = 0): DesignerApp {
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
  const app: DesignerApp = {
    queries,
    runInTransaction: (cb) => cb(app),
    db: () => ({ newQuery: (sql: string) => query(sql) }),
    findRecordsByFilter: () => [],
  };
  return app;
}

function call(body: Record<string, unknown>, app = makeDesignerApp()) {
  const hook = loadHook(FILE);
  const route = hook.routes.find((r) => r.path === "/api/lemo/designers/query");
  if (!route) throw new Error("designers.pb.js 未注册 /api/lemo/designers/query");
  const res = route.fn(makeRouteEvent({ app: app as unknown as AppMock, body })) as {
    status: number;
    data: { ok?: boolean; page?: number; perPage?: number; designers?: unknown[] };
  };
  return { res, app, hook };
}

const listQuery = (app: DesignerApp): QueryCall => {
  const hit = app.queries.find((q) => q.sql.includes("GROUP BY p.authorId") && q.sql.includes("LIMIT"));
  if (!hit) throw new Error("未发出分页查询");
  return hit;
};

describe("designers.pb.js 输入边界：关键词", () => {
  it("超过 64 字符被截断（保持 200 + 正常查询，不返回 400）", () => {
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

  it("空关键词不绑定参数，也不带 ESCAPE 子句", () => {
    const { app } = call({ keyword: "   ", page: 1, perPage: 20 });
    const q = listQuery(app);
    expect(q.params).toBeNull();
    expect(q.sql).not.toContain("ESCAPE");
  });
});

describe("designers.pb.js 输入边界：分页", () => {
  it("页码收敛到 1000（超大页码不构造巨型 OFFSET）", () => {
    const { res, app } = call({ page: 999999, perPage: 20 });
    expect(listQuery(app).sql).toContain("OFFSET 19980");
    expect(res.data.page).toBe(1000);
  });

  it("页码 0 / 负数 / 非数字回落到 1", () => {
    for (const page of [0, -3, "abc", null]) {
      const { res, app } = call({ page, perPage: 20 });
      expect(listQuery(app).sql).toContain("OFFSET 0");
      expect(res.data.page).toBe(1);
    }
  });

  it("perPage 上限仍是 100，下限 1", () => {
    expect(listQuery(call({ perPage: 500 }, makeDesignerApp()).app).sql).toContain("LIMIT 100");
    expect(listQuery(call({ perPage: 0 }, makeDesignerApp()).app).sql).toContain("LIMIT 20");
  });
});
