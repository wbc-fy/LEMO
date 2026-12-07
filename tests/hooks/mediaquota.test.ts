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


