/**
 * 设计师索引路由（backend/pb_hooks/designers.pb.js）的输入边界契约测试。
 *
 * 输入边界和搜索排序（在内存 SQLite 中执行钩子实际生成的查询）：
 *   1) 关键词超长截断到 64，不是 400——搜索框粘贴长文本不把整页打成错误态；
 *   2) `%` / `_` / `\` 走了 LIKE 转义且 SQL 带 `ESCAPE`，用户输入按字面量匹配；
 *   3) 页码收敛到 1..1000，超大页码不会构造出巨型 OFFSET；
 *   4) 推荐搜索先按昵称、乐模号匹配程度排序再分页，其他排序保持原契约。
 *
 * 真库的分页正确性、代表作窗口函数、作者资料失败必须 500 等，仍由
 * tests/pocketbase 与 REST 探针覆盖；这里用的是 vm 沙箱里的**真实钩子源码**。
 */
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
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

describe("designers.pb.js 搜索排序", () => {
  it("昵称或乐模号精确命中排在前缀和包含之前，跨页不重复，计数沿用原过滤条件", () => {
    const db = new DatabaseSync(":memory:");
    try {
      db.exec(`
        CREATE TABLE users (id, name, handle, official);
        CREATE TABLE mod_parts (authorId, created, status);
        INSERT INTO users VALUES
          ('contains', '玩家A_社', '', 1), ('prefixId', '玩家', 'a_X', 0),
          ('prefixName', 'A_社', '', 1), ('exactId', '工作室', 'A_', 0),
          ('exactName', 'a_', '', 1), ('wildcard', 'AB', '', 1), ('draft', 'A_', '', 1);
        INSERT INTO mod_parts SELECT id, 1, 'published' FROM users WHERE id != 'draft';
        INSERT INTO mod_parts VALUES ('contains', 2, 'published'), ('draft', 3, 'draft');
      `);
      const run = ({ sql, params }: QueryCall) =>
        db.prepare(sql.replace(/\{:(\w+)\}/g, ":$1")).all(params as Record<string, SQLInputValue>);
      const pages = [1, 2, 3].map(page => {
        const { app } = call({ keyword: " a_ ", sort: "recommend", page, perPage: 2 });
        expect(run(app.queries[1])[0].c).toBe(5);
        return run(listQuery(app)).map(row => row.id);
      });
      expect(pages).toEqual([["exactName", "exactId"], ["prefixName", "prefixId"], ["contains"]]);
    } finally {
      db.close();
    }
  });

  it.each([
    ["works", "worksCount DESC, name ASC, id ASC"],
    ["latest", "lastWorkAt DESC, worksCount DESC, name ASC, id ASC"],
    ["unknown", "official DESC, worksCount DESC, name ASC, id ASC"],
  ])("带关键词的 %s 保留原排序和绑定", (sort, order) => {
    const q = listQuery(call({ keyword: "乐模", sort }).app);
    expect(q.sql).toContain("ORDER BY " + order + " LIMIT");
    expect(q.params).toEqual({ kw: "%乐模%" });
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
