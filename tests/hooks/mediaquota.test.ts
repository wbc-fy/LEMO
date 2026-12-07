/**
 * R-11 复审：媒体配额共享模块（backend/pb_hooks/_mediaquota.js）+ 各调用点的离线契约。
 *
 * 覆盖真实 PB 集成测试难以构造的分支（不依赖真实磁盘）：
 *   - 分页：用量统计必须按 LEMO_MEDIA_PAGE_SIZE 逐页取，禁止一次性 limit=2000 截断；
 *   - 磁盘异常：$os.stat 抛「非不存在」错误 → 上传 503（fail closed，不放行）；
 *   - 未知大小：既无上传文件大小、也无 Content-Length → 503；有 Content-Length 时按其上界判定；
 *   - 预留/结算：配额通过后必须落账（media_usage），删除记录必须冲减账本。
 *
 * 真实 DB / realtime 行为仍由 tests/pocketbase/media-quota.integration.mjs 用临时实例验收。
 */
import { describe, expect, it } from "vitest";
import { authOf, handlerOf, loadHook, makeApp, makeRecordEvent, makeRouteEvent, MockRecord } from "./_harness";

const OWNER = "usr0000000001";
const PHOTO = "p11e6cyxu93f_914t8ktivg.png";

/** 真实 JSVM 的 e.auth 是 users 行：collection() 是方法（不是字符串字段） */
type AuthLike = {
  id: string;
  isSuperuser: () => boolean;
  collection: () => { name: string };
  getBool: (key: string) => boolean;
  getString: (key: string) => string;
  getInt: (key: string) => number;
  publicExport: () => Record<string, unknown>;
};

function authUser(id = OWNER): AuthLike {
  return {
    id,
    isSuperuser: () => false,
    collection: () => ({ name: "users" }),
    getBool: () => false,
    getString: () => "",
    getInt: () => 0,
    publicExport: () => ({ id }),
  };
}

function mediaRow(bytes = 0, files = 0): MockRecord {
  return new MockRecord({
    id: "usage0000000001",
    collection: "media_usage",
    data: { ownerId: OWNER, bytes, files, reservedBytes: 0, reservedFiles: 0 },
  });
}

/** 基线条目：owned_models 有一条引用 PHOTO 的记录（供 usage 走真实磁盘统计分支） */
function ownedModel(photo: string | Array<unknown> = [PHOTO]): MockRecord {
  return new MockRecord({
    id: "row0000000001",
    collection: "owned_models",
    data: { ownerId: OWNER, photo: Array.isArray(photo) ? photo : [photo] },
  });
}

function createEvent(opts: {
  app: ReturnType<typeof makeApp>;
  record?: MockRecord;
  body?: Record<string, unknown>;
  headers?: Record<string, string>;
}) {
  return makeRecordEvent({
    collection: "owned_models",
    record: opts.record ?? ownedModel(),
    auth: authUser() as unknown as MockRecord,
    app: opts.app,
    body: opts.body ?? {},
    headers: opts.headers,
  });
}

function runHook(file: string, e: Record<string, unknown>, opts: Parameters<typeof loadHook>[1] = {}) {
  const hook = loadHook(file, opts);
  /* 共享模块 _mediaquota.js 里用全局 $app（与真实 JSVM 一致），离线必须挂上 mock */
  hook.setApp(e.app as ReturnType<typeof makeApp>);
  const handler = handlerOf(hook, "onRecordCreateRequest", "owned_models");
  let error: unknown = null;
  try {
    handler(e);
  } catch (err) {
    error = err;
  }
  return { error, hook };
}

const statIOError = (): never => {
  throw new Error("GetFileAttributesEx: 拒绝访问 (mock 权限/IO 故障)");
};

describe("分页：用量统计禁止一次性截断", () => {
  it("2500 条媒体记录跨页累加为 2500（不是 2000/一页）", () => {
    const photos: MockRecord[] = [];
    for (let i = 0; i < 2500; i += 1) {
      photos.push(new MockRecord({
        id: `row${String(i).padStart(10, "0")}`,
        collection: "owned_models",
        data: { ownerId: OWNER, photo: [`f${i}.png`] },
      }));
    }
    const limits: number[] = [];
    const app = makeApp({
      byFilter: (coll, filter, _sort, limit, offset) => {
        limits.push(limit);
        if (coll === "users") return [new MockRecord({ id: OWNER, collection: "users", data: { id: OWNER } })];
        if (coll === "owned_models" && filter.indexOf("ownerId") !== -1) {
          return photos.slice(offset, offset + limit);
        }
        return [];
      },
    });
    const hook = loadHook("mediaquota.pb.js", { env: { LEMO_MEDIA_PAGE_SIZE: "1000" } });
    hook.setApp(app);
    const route = hook.routes.find((r) => r.path === "/api/lemo/media/reconcile");
    expect(route).toBeTruthy();
    const e = makeRouteEvent({ app, auth: authOf({}, { superuser: true }), body: { limit: 1000 } });
    const result = route!.fn(e) as { status: number; data: Record<string, unknown> };
    expect(result.status).toBe(200);
    expect(result.data.totalFiles).toBe(2500);
    /* 每条 findRecordsByFilter 都不得超过注入的页大小（一次性 2000 会直接违背） */
    expect(limits.every((n) => n <= 1000)).toBe(true);
  });
});

describe("磁盘异常 fail closed", () => {
  it("stat 抛非 not-found 错误且文件仍在目录里 → 上传 503，不续链", () => {
    const record = ownedModel();
    const app = makeApp({
      findFirst: () => undefined,
      byFilter: (coll) => (coll === "owned_models" ? [record] : []),
    });
    const { e, nextCount } = createEvent({ app, body: { photo: [{ size: 300 }] } });
    const { error } = runHook("cabinetprivacy.pb.js", e, {
      env: { LEMO_MEDIA_MAX_FILES: "100", LEMO_MEDIA_MAX_BYTES: "1048576" },
      os: {
        stat: statIOError,
        readDir: (path) => (path.endsWith("col_owned_models/row0000000001")
          ? [{ name: () => PHOTO, isDir: () => false }]
          : []),
      },
    });
    expect(error).toBeTruthy();
    expect((error as { status?: number }).status).toBe(503);
    expect(nextCount()).toBe(0);
  });

  it("stat 报不存在且目录里没有该文件 → 按 0 字节放行（删除即释放）", () => {
    const record = ownedModel();
    const app = makeApp({
      findFirst: () => undefined,
      byFilter: (coll) => (coll === "owned_models" ? [record] : []),
    });
    const { e, nextCount } = createEvent({ app, body: { photo: [{ size: 300 }] } });
    const { error } = runHook("cabinetprivacy.pb.js", e, {
      env: { LEMO_MEDIA_MAX_FILES: "100", LEMO_MEDIA_MAX_BYTES: "1048576" },
      os: {
        stat: () => {
          throw new Error("The system cannot find the file specified.");
        },
        readDir: () => [],
      },
    });
    expect(error).toBeNull();
    expect(nextCount()).toBe(1);
  });
});

describe("未知大小 fail closed", () => {
  it("无文件大小、无 Content-Length，但确实带了新文件 → 503", () => {
    const app = makeApp({ findFirst: () => mediaRow() });
    const { e, nextCount } = createEvent({
      app,
      record: ownedModel([{ name: "p2.png" }]),
      body: { photo: [{ name: "p2.png" }] },
    });
    const { error } = runHook("cabinetprivacy.pb.js", e, { env: { LEMO_MEDIA_MAX_FILES: "100" } });
    expect(error).toBeTruthy();
    expect((error as { status?: number }).status).toBe(503);
    expect(nextCount()).toBe(0);
  });

  it("无文件大小但有 Content-Length → 用其作上界判定，超额 429（不是放行）", () => {
    const app = makeApp({ findFirst: () => mediaRow(0, 0), rowsAffected: () => 0 });
    const { e, nextCount } = createEvent({
      app,
      record: ownedModel([{ name: "p2.png" }]),
      body: { photo: [{ name: "p2.png" }] },
      headers: { "Content-Length": "8192" },
    });
    const { error } = runHook("cabinetprivacy.pb.js", e, {
      env: { LEMO_MEDIA_MAX_BYTES: "1024", LEMO_MEDIA_MAX_FILES: "100" },
    });
    expect(error).toBeTruthy();
    expect((error as { status?: number }).status).toBe(429);
    expect(nextCount()).toBe(0);
  });
});

describe("预留 / 结算 / 释放", () => {
  it("配额内：原子预留（单条 UPSERT 带 rowsAffected 判定）→ 放行 → 按真实大小结算", () => {
    const app = makeApp({ findFirst: () => undefined, rowsAffected: () => 1 });
    const { e, nextCount } = createEvent({ app, body: { photo: [{ size: 300 }] } });
    const { error } = runHook("cabinetprivacy.pb.js", e, {
      env: { LEMO_MEDIA_MAX_FILES: "100", LEMO_MEDIA_MAX_BYTES: "1048576" },
      os: { stat: () => ({ size: () => 300, isDir: () => false }) },
    });
    expect(error).toBeNull();
    expect(nextCount()).toBe(1);
    const sqls = app.queries.map((q) => q.sql);
    expect(sqls.some((sql) => sql.indexOf("media_usage") !== -1)).toBe(true);
    /* 预留语句必须把「条件 + rowsAffected」写进同一条 SQL（禁止先读再写） */
    const reserve = app.queries.find((q) => q.sql.indexOf("reservedBytes") !== -1 && q.sql.indexOf("ON CONFLICT") !== -1);
    expect(reserve).toBeTruthy();
    expect(String(reserve!.sql)).toContain("WHERE");
    /* 结算：按真实上传大小 300 记账并释放预留 */
    const settle = app.queries.find((q) => q.params && q.params.db === 300);
    expect(settle).toBeTruthy();
    expect(Number(settle!.params.rb)).toBe(300);
    /* P12：每次账本写入都必须在同一条 SQL 内 bump version（不允许读-改-写两次） */
    const reserveUpsert = app.queries.find(
      (q) => q.sql.indexOf("ON CONFLICT") !== -1 && q.sql.indexOf("reservedBytes") !== -1
    );
    expect(String(reserveUpsert!.sql)).toContain("`version` = COALESCE(`media_usage`.`version`, 0) + 1");
    expect(String(settle!.sql)).toContain("`version` = COALESCE(`media_usage`.`version`, 0) + 1");
  });

  it("释放预留（e.next 抛错）同样在一条 SQL 内 bump version", () => {
    const app = makeApp({ findFirst: () => mediaRow(300, 1), rowsAffected: () => 1 });
    const { e } = createEvent({ app, body: { photo: [{ size: 300 }] } });
    (e as Record<string, unknown>).next = () => {
      throw new Error("下游校验拒绝");
    };
    const hook = loadHook("cabinetprivacy.pb.js", {
      env: { LEMO_MEDIA_MAX_FILES: "100", LEMO_MEDIA_MAX_BYTES: "1048576" },
      os: { stat: () => ({ size: () => 300, isDir: () => false }) },
    });
    hook.setApp(app);
    const handler = handlerOf(hook, "onRecordCreateRequest", "owned_models");
    expect(() => handler(e)).toThrow();
    const release = app.queries.find((q) => q.sql.indexOf("reservedBytes` = MAX(0") !== -1);
    expect(release).toBeTruthy();
    expect(String(release!.sql)).toContain("`version` = COALESCE(`version`, 0) + 1");
  });

  it("删除记录：按磁盘真实大小冲减账本（额度可回收）", () => {
    const app = makeApp({ findFirst: () => mediaRow(500, 1) });
    const hook = loadHook("mediaquotadelete.pb.js", {
      os: { stat: () => ({ size: () => 500, isDir: () => false }) },
    });
    hook.setApp(app);
    const handler = handlerOf(hook, "onRecordDeleteRequest", "owned_models");
    const record = ownedModel();
    const { e, nextCount } = makeRecordEvent({
      collection: "owned_models",
      record,
      auth: { ...authUser(), isSuperuser: () => true } as unknown as MockRecord,
      app,
    });
    handler(e);
    expect(nextCount()).toBe(1);
    const settle = app.queries.find((q) => q.params && q.params.db === -500);
    expect(settle).toBeTruthy();
    expect(Number(settle!.params.df)).toBe(-1);
  });
});

/* ============================================================
 * P12 复审缺陷①：对账扫描上限导致正常记录目录被误报为孤儿
 *   known 只用于快速跳过；判决孤儿前必须 findRecordById 真正确认记录不存在；
 *   抛错但无法区分「不存在 / 数据库异常」时 fail-safe（不报，计 unconfirmedDirs）。
 * ============================================================ */

function routeOf(hook: ReturnType<typeof loadHook>, path: string) {
  const route = hook.routes.find((r) => r.path === path);
  expect(route).toBeTruthy();
  return route!;
}

describe("对账孤儿判定：先确认数据库里是否真有该记录（fail-safe）", () => {
  const GHOST = "ghostrecord0001";
  const appDataDir = "C:/mock/pb_data";

  function reconcileWith(byId: (collection: string, id: string) => MockRecord) {
    const app = makeApp({ byId });
    const hook = loadHook("mediaquota.pb.js", {
      env: { LEMO_MEDIA_PAGE_SIZE: "100" },
      os: {
        readDir: (path: string) => {
          /* 只有 owned_models 集合目录下有一个「没被扫描到」的记录目录 */
          if (path === appDataDir + "/storage/col_owned_models") {
            return [{ name: () => GHOST, isDir: () => true }];
          }
          if (path === appDataDir + "/storage/col_owned_models/" + GHOST) {
            return [{ name: () => "ghost.png", isDir: () => false }];
          }
          return [];
        },
      },
    });
    hook.setApp(app);
    const e = makeRouteEvent({ app, auth: authOf({}, { superuser: true }), body: { limit: 100 } });
    return routeOf(hook, "/api/lemo/media/reconcile").fn(e) as {
      status: number;
      data: Record<string, unknown>;
    };
  }

  it("findRecordById 抛数据库异常（无法判定不存在）→ 不标记孤儿，计 unconfirmedDirs", () => {
    const result = reconcileWith(() => {
      throw new Error("mock: database disk image is malformed");
    });
    expect(result.status).toBe(200);
    expect(result.data.orphanRecordDirs).toBe(0);
    expect(result.data.orphanFiles).toBe(0);
    expect(result.data.unconfirmedDirs).toBe(1);
    const samples = result.data.samples as string[];
    expect(samples.some((s) => s.indexOf("UNCONFIRMED") === 0 && s.indexOf(GHOST) !== -1)).toBe(true);
  });

  it("findRecordById 报「查无该行」→ 计入 orphanRecordDirs 且样例带记录 id", () => {
    const result = reconcileWith(() => {
      /* 真 PB 0.40.5 实测：findRecordById 查无 = `GoError: sql: no rows in result set` */
      throw new Error("sql: no rows in result set");
    });
    expect(result.status).toBe(200);
    expect(result.data.orphanRecordDirs).toBe(1);
    expect(result.data.unconfirmedDirs).toBe(0);
    expect(result.data.orphanFiles).toBe(1);
    const samples = result.data.samples as string[];
    expect(samples.some((s) => s.indexOf(GHOST) !== -1)).toBe(true);
  });
});

/* ============================================================
 * P12 复审缺陷②：recalc 的版本 CAS
 *   扫描前记 owner→version 快照，写回带 version 条件；rowsAffected=0 = 跳过。
 * ============================================================ */

describe("账本重算：版本 CAS 不覆盖扫描期间的并发变更", () => {
  function ledger(version: number) {
    return new MockRecord({
      id: "usage0000000001",
      collection: "media_usage",
      data: { ownerId: OWNER, bytes: 100, files: 1, reservedBytes: 0, reservedFiles: 0, version },
    });
  }

  function runRecalc(row: MockRecord, rowsAffected: (sql: string, params: Record<string, unknown>) => number) {
    const applied: Array<{ sql: string; params: Record<string, unknown>; applied: boolean }> = [];
    const app = makeApp({
      tables: { media_usage: [row] },
      byFilter: (coll: string) => (coll === "owned_models" ? [ownedModel()] : []),
      rowsAffected: (sql: string, params: Record<string, unknown>) => {
        const rows = rowsAffected(sql, params);
        applied.push({ sql, params, applied: rows > 0 });
        return rows;
      },
    });
    const hook = loadHook("mediaquota.pb.js", {
      env: { LEMO_MEDIA_PAGE_SIZE: "100" },
      os: { stat: () => ({ size: () => 300, isDir: () => false }) },
    });
    hook.setApp(app);
    const e = makeRouteEvent({ app, auth: authOf({}, { superuser: true }), body: {} });
    const result = routeOf(hook, "/api/lemo/media/recalc").fn(e) as {
      status: number;
      data: Record<string, unknown>;
    };
    return { result, applied };
  }

  it("写回时 version 已变（rowsAffected=0）→ 跳过写入并计 skippedOwners", () => {
    const { result, applied } = runRecalc(ledger(5), (sql) =>
      sql.indexOf("COALESCE(`version`, 0) = {:v}") !== -1 ? 0 : 1
    );
    expect(result.status).toBe(200);
    expect(Number(result.data.skippedOwners)).toBe(1);
    const cas = applied.find((q) => q.sql.indexOf("COALESCE(`version`, 0) = {:v}") !== -1);
    expect(cas).toBeTruthy();
    /* 快照 version=5 必须进 WHERE 条件，且写入同一条 SQL 内自增 */
    expect(Number(cas!.params.v)).toBe(5);
    expect(cas!.sql).toContain("`version` = COALESCE(`version`, 0) + 1");
    /* 快照值 300 字节不得被写进去（CAS 失败即整条 UPDATE 不生效） */
    const snapshotWrite = applied.find((q) => q.params && Number(q.params.b) === 300);
    expect(snapshotWrite).toBeTruthy();
    expect(snapshotWrite!.applied).toBe(false);
  });

  it("version 未变（rowsAffected=1）→ 写回快照且不跳过", () => {
    const { result, applied } = runRecalc(ledger(5), () => 1);
    expect(result.status).toBe(200);
    expect(Number(result.data.skippedOwners)).toBe(0);
    const snapshotWrite = applied.find((q) => q.params && Number(q.params.b) === 300);
    expect(snapshotWrite).toBeTruthy();
    expect(snapshotWrite!.applied).toBe(true);
    expect(snapshotWrite!.sql).toContain("`version` = COALESCE(`version`, 0) + 1");
  });
});

describe("R-11 无媒体内容的行数总量配额", () => {
  function rowOnlyApp(rowsPerCollection: number) {
    return makeApp({
      byFilter: (coll, filter, _sort, limit, offset) => {
        if (filter.indexOf("ownerId") === -1 && filter.indexOf("authorId") === -1) return [];
        const rows: MockRecord[] = [];
        for (let i = 0; i < rowsPerCollection; i += 1) {
          rows.push(new MockRecord({
            id: `row${coll}${String(i).padStart(6, "0")}`,
            collection: coll,
            data: { ownerId: OWNER, authorId: OWNER, photo: [] },
          }));
        }
        return rows.slice(offset, offset + limit);
      },
    });
  }

  it("纯文字行数达到上限 → 429，且不续链", () => {
    const app = rowOnlyApp(2);
    const { e, nextCount } = createEvent({
      app,
      record: ownedModel([]),
      body: {},
    });
    const { error } = runHook("cabinetprivacy.pb.js", e, {
      env: { LEMO_MEDIA_MAX_ROWS: "2", LEMO_MEDIA_MAX_FILES: "100", LEMO_MEDIA_MAX_BYTES: "1048576" },
    });
    expect(error).toBeTruthy();
    expect((error as { status?: number }).status).toBe(429);
    expect(nextCount()).toBe(0);
    expect(String((error as Error).message)).toContain("内容条目已达上限");
  });

  it("行数未达上限 → 继续原流程（无附件直接放行）", () => {
    const app = rowOnlyApp(1);
    const { e, nextCount } = createEvent({
      app,
      record: ownedModel([]),
      body: {},
    });
    const { error } = runHook("cabinetprivacy.pb.js", e, {
      env: { LEMO_MEDIA_MAX_ROWS: "10", LEMO_MEDIA_MAX_FILES: "100", LEMO_MEDIA_MAX_BYTES: "1048576" },
    });
    expect(error).toBeNull();
    expect(nextCount()).toBe(1);
  });
});

describe("R-11 行数配额边界与 users 排除", () => {
  function rowsApp(counts: Record<string, number>, usersRows = 0) {
    const queried: string[] = [];
    const app = makeApp({
      byFilter: (coll, _filter, _sort, limit, offset) => {
        queried.push(coll);
        const total = coll === "users" ? usersRows : (counts[coll] ?? 0);
        const size = Math.max(0, Math.min(total, offset + limit) - offset);
        return Array.from({ length: size }, (_, i) => new MockRecord({
          id: `${coll}${offset + i}`,
          collection: coll,
          data: { ownerId: OWNER, authorId: OWNER },
        }));
      },
    });
    return { app, queried };
  }

  function runCreate(app: ReturnType<typeof makeApp>, maxRows: string) {
    const { e, nextCount } = createEvent({ app, record: ownedModel([]), body: {} });
    const { error } = runHook("cabinetprivacy.pb.js", e, {
      env: { LEMO_MEDIA_MAX_ROWS: maxRows, LEMO_MEDIA_MAX_FILES: "100", LEMO_MEDIA_MAX_BYTES: "1048576" },
    });
    return { error, nextCount };
  }

  it("users 身份行不计入配额，也不会被统计查询", () => {
    const { app, queried } = rowsApp(
      { posts: 500, owned_models: 500, virtual_collectibles: 500, mod_parts: 499 },
      1,
    );
    const { error, nextCount } = runCreate(app, "2000");
    expect(error).toBeNull();
    expect(nextCount()).toBe(1);
    expect(queried).not.toContain("users");
  });

  it("恰好 2000 行 → 429（边界值本身即拒绝）", () => {
    const { app } = rowsApp({ posts: 500, owned_models: 500, virtual_collectibles: 500, mod_parts: 500 });
    const { error, nextCount } = runCreate(app, "2000");
    expect(error).toBeTruthy();
    expect((error as { status?: number }).status).toBe(429);
    expect(nextCount()).toBe(0);
  });

  it("1999 行 → 放行（上限 -1 仍可创建）", () => {
    const { app } = rowsApp({ posts: 500, owned_models: 500, virtual_collectibles: 500, mod_parts: 499 });
    const { error, nextCount } = runCreate(app, "2000");
    expect(error).toBeNull();
    expect(nextCount()).toBe(1);
  });

  it("跨页统计：单集合 600 行按 200 分页累加，仍按真实行数判定", () => {
    const { app } = rowsApp({ posts: 600, owned_models: 0, virtual_collectibles: 0, mod_parts: 0 });
    const denied = runCreate(app, "500");
    expect((denied.error as { status?: number })?.status).toBe(429);
    const allowed = runCreate(app, "700");
    expect(allowed.error).toBeNull();
  });
});
