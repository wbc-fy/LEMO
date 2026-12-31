/**
 * ============================================================
 * pb_hooks 离线测试 harness —— JSVM mock 层（2026-10-24）
 * ============================================================
 * 原理：读 backend/pb_hooks/<file> 真实源码，在 node:vm 沙箱里注入
 * PocketBase JSVM 全局绑定（onRecord 系 / routerAdd / cronAdd / $app /
 * Record / BadRequestError）后执行，捕获注册的 handler 再用 mock 事件对象逐个调用。
 * **测的是真实钩子文件本体，不是抄出来的复制品**——钩子改动即被测试感知。
 *
 * Mock 语义对齐 backend/pb_data/types.d.ts 与既有探针结论（LESSONS §八）：
 *   - findFirstRecordByFilter / findRecordById 查无 → **throw**（钩子全部按
 *     try/catch 当"无行"处理，返回 null 反而测不到真实分支）；
 *   - findAllRecords 返回可配数组（failFindAll 可强制抛错）；
 *   - app.db().newQuery(sql).bind(params).execute() → 捕获 SQL 文本与参数
 *     （原子 SQL 红线的断言物）；runInTransaction 直接以同一 app 回调；
 *   - Record.get(json 列) 返回原值（真实 PB 返回字节数组、钩子侧用
 *     publicExport() 绕开——mock 给干净对象不破坏该路径的语义）。
 *
 * 只覆盖可离线断言的契约；真 DB 行为 / realtime 广播 / 提权探针六连
 * 仍走 CDP/REST 探针（LESSONS §八「pb_hooks 职责总表」尾段）。
 */
import { readFileSync } from "node:fs";
import { createHash, createHmac } from "node:crypto";
import { join } from "node:path";
import vm from "node:vm";

/* ---------- Record mock ---------- */

export class MockOriginal {
  constructor(private readonly snap: Record<string, unknown>) {}
  get(k: string): unknown {
    return this.snap[k];
  }
  getString(k: string): string {
    const v = this.snap[k];
    return v == null ? "" : String(v);
  }
  getBool(k: string): boolean {
    return this.snap[k] === true;
  }
  getInt(k: string): number {
    const v = Number(this.snap[k]);
    return Number.isFinite(v) ? Math.trunc(v) : 0;
  }
}

export interface MockRecordInit {
  id?: string;
  collection?: string;
  data?: Record<string, unknown>;
  /** DB 原值（请求事件里 record 是"合并请求体后的终态"，original() 是库里的旧值） */
  original?: Record<string, unknown>;
}

export class MockRecord {
  id: string;
  collection: string;
  data: Record<string, unknown>;
  readonly originalData: Record<string, unknown>;
  /** set 调用流水（回滚集断言用） */
  sets: Array<[string, unknown]> = [];
  /** unhide 调用流水（字段级隐藏的"本人恢复"契约断言用） */
  unhidden: string[] = [];

  constructor(init: MockRecordInit = {}) {
    this.id = init.id ?? "rec_" + Math.random().toString(36).slice(2, 12);
    this.collection = init.collection ?? "";
    this.data = { ...(init.data ?? {}) };
    this.originalData = { ...(init.original ?? init.data ?? {}) };
  }
  get(k: string): unknown {
    return this.data[k];
  }
  getString(k: string): string {
    const v = this.data[k];
    return v == null ? "" : String(v);
  }
  getBool(k: string): boolean {
    return this.data[k] === true;
  }
  getInt(k: string): number {
    const v = Number(this.data[k]);
    return Number.isFinite(v) ? Math.trunc(v) : 0;
  }
  set(k: string, v: unknown): void {
    this.sets.push([k, v]);
    this.data[k] = v;
  }
  /** PB Record.unhide：把 schema 层隐藏字段临时恢复序列化（cabinetprivacy 用） */
  unhide(...names: string[]): void {
    this.unhidden.push(...names);
  }
  original(): MockOriginal {
    return new MockOriginal(this.originalData);
  }
  isSuperuser(): boolean {
    return false;
  }
  publicExport(): Record<string, unknown> {
    return { id: this.id, ...this.data };
  }
}

/** e.auth 工厂：users 行 + isSuperuser 覆盖（非超管 token 时 auth=实时加载的 users 行） */
export function authOf(
  fields: Record<string, unknown> = {},
  opts: { id?: string; superuser?: boolean } = {},
): MockRecord {
  const a = new MockRecord({ id: opts.id ?? "auth_user", collection: "users", data: fields });
  (a as { isSuperuser: () => boolean }).isSuperuser = () => !!opts.superuser;
  return a;
}

/* ---------- App mock ---------- */

export interface QueryCall {
  sql: string;
  params: Record<string, unknown>;
}

export interface AppMockOptions {
  /** findAllRecords 数据源（sensitive_words 词表 / comments 级联 / notifications 撤回遍历） */
  tables?: Record<string, MockRecord[]>;
  /** 这些集合的 findAllRecords 抛错（finally 续链 / 可用性优先分支的故障注入） */
  failFindAll?: string[];
  /** findFirstRecordByFilter：返回 undefined/null = 查无（harness 转 throw，对齐 PB） */
  findFirst?: (
    collection: string,
    filter: string,
    params: Record<string, unknown>,
  ) => MockRecord | null | undefined;
  /** findRecordsByFilter（messages 路由 / lifecycle cron） */
  byFilter?: (
    collection: string,
    filter: string,
    sort: string,
    limit: number,
    offset: number,
    params: Record<string, unknown>,
  ) => MockRecord[];
  /** findRecordById：返回 undefined/null = 查无（harness 转 throw） */
  byId?: (collection: string, id: string) => MockRecord | null | undefined;
  /** save 对命中行抛错（counters 去重行 UNIQUE 冲突模拟） */
  saveShouldThrow?: (rec: MockRecord) => boolean;
  /** db().execute() 的 rowsAffected（默认 1；幂等 INSERT ... ON CONFLICT DO NOTHING 用它判断是否首次） */
  rowsAffected?: (sql: string, params: Record<string, unknown>) => number;
  /** db().all(target) 注入行（默认空数组；R-11 recalc 的残留预留盘点用） */
  queryAll?: (sql: string, params: Record<string, unknown>) => unknown[];
  /** dataDir()（R-11：媒体配额按 $app.dataDir()/storage 拼绝对路径；默认如 Windows 形状） */
  dataDir?: string;
  /** newFilesystem().exists(fileKey)（R-11 真实存在性判定；默认恒 false） */
  fsExists?: (fileKey: string) => boolean;
}

export interface AppMock {
  queries: QueryCall[];
  saved: MockRecord[];
  deleted: MockRecord[];
  findAllRecords(coll: string): MockRecord[];
  findFirstRecordByFilter(
    coll: string,
    filter: string,
    params: Record<string, unknown>,
  ): MockRecord;
  findRecordsByFilter(
    coll: string,
    filter: string,
    sort: string,
    limit: number,
    offset: number,
    params?: Record<string, unknown>,
  ): MockRecord[];
  findRecordById(coll: string, id: string): MockRecord;
  findCollectionByNameOrId(name: string): { name: string; id: string };
  dataDir(): string;
  newFilesystem(): { exists(fileKey: string): boolean; close(): void };
  save(rec: MockRecord): void;
  delete(rec: MockRecord): void;
  runInTransaction(cb: (tx: AppMock) => void): void;
  db(): {
    newQuery(sql: string): {
      bind(params: Record<string, unknown>): {
        execute(): { rowsAffected(): number; lastInsertId(): number };
        /**
         * JSVM 的 `q.all(arrayOf(new DynamicModel({...})))` 形状（R-11 recalc 的残留预留盘点）。
         * harness 的 arrayOf(DynamicModel) 返回空数组 → 默认不填充；需要行的用例用 queryAll 注入。
         */
        all(target: unknown[]): void;
      };
    };
  };
}

export function makeApp(opts: AppMockOptions = {}): AppMock {
  const queries: QueryCall[] = [];
  const saved: MockRecord[] = [];
  const deleted: MockRecord[] = [];
  const app = {
    queries,
    saved,
    deleted,
    findAllRecords: (coll: string): MockRecord[] => {
      if (opts.failFindAll?.includes(coll)) throw new Error("mock: findAllRecords 失败 (" + coll + ")");
      return opts.tables?.[coll] ?? [];
    },
    findFirstRecordByFilter: (
      coll: string,
      filter: string,
      params: Record<string, unknown>,
    ): MockRecord => {
      const r = opts.findFirst?.(coll, filter, params);
      if (!r) throw new Error("mock: 查无行 (" + coll + ")");
      return r;
    },
    findRecordsByFilter: (
      coll: string,
      filter: string,
      sort: string,
      limit: number,
      offset: number,
      params: Record<string, unknown> = {},
    ): MockRecord[] => opts.byFilter?.(coll, filter, sort, limit, offset, params) ?? [],
    findRecordById: (coll: string, id: string): MockRecord => {
      const r = opts.byId?.(coll, id);
      if (!r) throw new Error("mock: 查无行 by id (" + coll + "/" + id + ")");
      return r;
    },
    findCollectionByNameOrId: (name: string) => ({ name, id: "col_" + name }),
    dataDir: () => opts.dataDir ?? "C:/mock/pb_data",
    newFilesystem: () => ({
      exists: (fileKey: string) => opts.fsExists?.(fileKey) ?? false,
      close: () => undefined,
    }),
    save: (rec: MockRecord): void => {
      if (opts.saveShouldThrow?.(rec)) throw new Error("mock: save 冲突");
      saved.push(rec);
    },
    delete: (rec: MockRecord): void => {
      deleted.push(rec);
    },
    db: () => ({
      newQuery: (sql: string) => ({
        bind: (params: Record<string, unknown>) => ({
          execute: () => {
            queries.push({ sql, params });
            const rows = opts.rowsAffected ? opts.rowsAffected(sql, params) : 1;
            return { rowsAffected: () => rows, lastInsertId: () => 0 };
          },
          all: (target: unknown[]) => {
            queries.push({ sql, params });
            const rows = opts.queryAll?.(sql, params) ?? [];
            if (Array.isArray(target)) {
              for (const row of rows) target.push(row);
            }
          },
        }),
      }),
    }),
  } as AppMock;
  app.runInTransaction = (cb: (tx: AppMock) => void) => cb(app);
  return app;
}

/** 敏感词表快捷构造 */
export function wordsTable(words: string[]): Record<string, MockRecord[]> {
  return {
    sensitive_words: words.map((w) => new MockRecord({ data: { word: w } })),
  };
}

/* ---------- 事件 mock ---------- */

export interface RecordEventOptions {
  collection?: string;
  record?: MockRecord | null;
  auth?: MockRecord | null;
  app: AppMock;
  /** B5：update 钩子读 requestInfo().body/query（版本基线 expectedUpdatedAt） */
  body?: Record<string, unknown>;
  query?: Record<string, string>;
  /** R-11：requestInfo().headers（PB 实测键为小写下划线，如 content_length） */
  headers?: Record<string, string>;
}

/** record 钩子事件；返回 nextCount 读取器（铁律④断言物） */
export function makeRecordEvent(opts: RecordEventOptions): {
  // eslint 无——显式 any 换取对钩子事件的宽松形状
  e: Record<string, unknown>;
  nextCount: () => number;
} {
  let next = 0;
  const e: Record<string, unknown> = {
    record: opts.record ?? null,
    collection: opts.collection ? { name: opts.collection } : undefined,
    auth: opts.auth ?? undefined,
    app: opts.app,
    requestInfo: () => ({
      auth: opts.auth ?? undefined,
      body: opts.body ?? {},
      query: opts.query ?? {},
      headers: normalizedHeaders(opts.headers),
    }),
    next: () => {
      next++;
    },
    /* cabinetprivacy / agent-citations 的 create/update 钩子对隐藏字段走 e.bindBody(...)；
       mock 把请求体里与模型同名的键赋进去，模拟 JSVM 的隐藏字段绑定。 */
    bindBody: (model: unknown) => {
      const target = model as Record<string, unknown>;
      for (const [key, value] of Object.entries(opts.body ?? {})) {
        if (Object.prototype.hasOwnProperty.call(target, key)) target[key] = value;
      }
    },
  };
  return { e, nextCount: () => next };
}

/**
 * onRecordEnrich 事件：真实 JSVM 的 `RecordEnrichEvent.requestInfo?` 是**属性**
 * （types.d.ts: RecordEnrichEvent.requestInfo?: RequestInfo），不是 request 事件那种
 * `requestInfo()` 方法——钩子写 `e.requestInfo?.auth`，harness 必须给对象。
 */
export function makeEnrichEvent(opts: {
  app: AppMock;
  record: MockRecord;
  auth?: unknown;
}): { e: Record<string, unknown>; nextCount: () => number } {
  let next = 0;
  const e: Record<string, unknown> = {
    record: opts.record,
    app: opts.app,
    requestInfo: { auth: opts.auth ?? undefined, body: {}, query: {}, headers: {} },
    next: () => {
      next++;
    },
  };
  return { e, nextCount: () => next };
}

export interface RouteEventOptions {
  app: AppMock;
  auth?: MockRecord | null;
  body?: Record<string, unknown>;
  query?: Record<string, string>;
  /** 原始请求头（按 HTTP 原样写：`X-Lemo-Internal-Key`）；mock 会同时提供 PB 的两种读取面 */
  headers?: Record<string, string>;
  realIP?: string;
}

/** PB 实测（2026-12-05）：requestInfo().headers 的键是**小写下划线**（x_lemo_internal_key） */
function normalizedHeaders(raw: Record<string, string> | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw ?? {})) {
    out[key.toLowerCase().replace(/-/g, "_")] = value;
  }
  return out;
}

/** 路由事件：handler return e.json(...) → { status, data } */
export function makeRouteEvent(opts: RouteEventOptions): Record<string, unknown> {
  const raw = opts.headers ?? {};
  const get = (name: string): string => {
    const hit = Object.keys(raw).find((key) => key.toLowerCase() === String(name).toLowerCase());
    return hit === undefined ? "" : raw[hit];
  };
  return {
    auth: opts.auth ?? undefined,
    app: opts.app,
    /* 与真实 PB 同形：e.request.header.get 读原头；requestInfo().headers 是规范化 Map */
    request: { header: { get } },
    requestInfo: () => ({ body: opts.body ?? {}, query: opts.query ?? {}, headers: normalizedHeaders(raw) }),
    realIP: () => opts.realIP ?? "203.0.113.9",
    json: (status: number, data: unknown) => ({ status, data }),
  };
}

/* ---------- 钩子加载 ---------- */

export type HookFn = (e: Record<string, unknown>) => unknown;
export type RouteFn = (e: Record<string, unknown>) => unknown;

export interface LoadedHook {
  hooks: Array<{ event: string; tags: string[]; fn: HookFn }>;
  routes: Array<{ method: string; path: string; fn: RouteFn }>;
  crons: Array<{ name: string; expr: string; fn: () => void }>;
  logs: string[];
  /** cron handler 用全局 $app 取实例——调用前先挂 app mock */
  setApp(app: AppMock): void;
}

/** 加载钩子文件。env 注入 $os.getenv（信任边界类断言用；默认全空 = 未配置）。 */
export function loadHook(
  file: string,
  opts: {
    env?: Record<string, string>;
    clock?: DateConstructor;
    httpSend?: (request: { url: string; body: string }) => unknown;
    /** R-11：文件系统故障注入（stat 抛错 / readDir 返回伪造目录项） */
    os?: {
      stat?: (path: string) => unknown;
      readDir?: (path: string) => Array<{ name(): string; isDir(): boolean }>;
    };
  } = {},
): LoadedHook {
  const source = readFileSync(join(process.cwd(), "backend", "pb_hooks", file), "utf8");
  const hooks: LoadedHook["hooks"] = [];
  const routes: LoadedHook["routes"] = [];
  const crons: LoadedHook["crons"] = [];
  const logs: string[] = [];
  const reg =
    (event: string) =>
    (fn: HookFn, ...tags: string[]): void => {
      hooks.push({ event, tags, fn });
    };
  const sandbox: Record<string, unknown> = {
    console: {
      log: (...a: unknown[]) => {
        logs.push(a.map((x) => String(x)).join(" "));
      },
    },
    // PB 形态 new Record(collection, data)：函数返回对象，new 表达式取该对象
    Record: function PbRecord(
      collection: { name?: string } | undefined,
      data: Record<string, unknown>,
    ) {
      return new MockRecord({ collection: collection?.name ?? "", data: { ...(data ?? {}) } });
    },
    ...(opts.clock && { Date: opts.clock }),
    $http: { send: opts.httpSend },
    UnauthorizedError: class MockUnauthorizedError extends Error {},
    ForbiddenError: class MockForbiddenError extends Error {},
    ValidationError: class MockValidationError extends Error {},
    BadRequestError: class MockBadRequestError extends Error {},
    ApiError: class MockApiError extends Error {
      status: number;
      constructor(status: number, message: string) {
        super(message);
        this.status = status;
      }
    },
    /* designers.pb.js 的原始 SQL 行扫描：arrayOf(new DynamicModel({...})) → 可推入的数组。
       JSVM 里这两个是内置全局；传空给 all() 会抛 "must be a pointer"，故 mock 只保证形状。 */
    arrayOf: (value: unknown): unknown[] => (Array.isArray(value) ? value : []),
    DynamicModel: class MockDynamicModel {
      [key: string]: unknown;
      constructor(init?: Record<string, unknown>) {
        Object.assign(this, init ?? {});
      }
    },
    /* cabinetprivacy 的 e.bindBody(new DynamicModel({ price: nullFloat() ... }))：
       JSVM 里 nullFloat/nullString/nullArray 是内置占位符，离线给 null 即可。 */
    nullFloat: () => null,
    nullString: () => null,
    nullArray: () => null,
    /* PB 0.40.5 JSVM 内置全局 `sleep(ms)`（types.d.ts declare function sleep）；
       R-11 recalc 的测试注入点 LEMO_MEDIA_RECALC_SCAN_DELAY_MS 会用它，离线不真睡。 */
    sleep: (_ms: number) => undefined,
    // events.pb.js 用 $security.sha256 算去重键、$os.getenv 读盐：mock 给真 sha256
    // （去重契约要真哈希才测得出"同输入同键"）与空盐（走固定盐分支）
    $security: {
      sha256: (s: string) => createHash("sha256").update(String(s)).digest("hex"),
      hs256: (s: string) => createHmac("sha256", "mock").update(String(s)).digest("hex"),
      // agent.pb.js 的 upsert 主键：长度契约（15）要真实，值本身不参与断言
      randomString: (n: number) => {
        const len = Math.max(1, Number(n) || 1);
        let s = "";
        while (s.length < len) s += Math.random().toString(36).slice(2);
        return s.slice(0, len);
      },
    },
    /* routerAdd 的中间件参数（follows.pb.js 形如 `$apis.requireAuth("users")`）。
       真实 PB 返回中间件函数；本 harness 的 routerAdd 只捕获 handler 本体，
       这里给一个幂等 stub —— 缺了它 follows.pb.js 整文件加载即 ReferenceError，
       会让 `expect(...).toThrow()` 的用例**假绿**（2026-12-07 R-12 复审实证）。 */
    $apis: {
      requireAuth: () => () => undefined,
      bodyLimit: () => () => undefined,
    },
    $os: {
      getenv: (k: string) => opts.env?.[k] ?? "",
      /* R-11：媒体配额按磁盘文件统计。默认不模拟文件系统（大小恒 0、目录恒空）；
         故障注入用 opts.os.stat / opts.os.readDir 覆盖（如 stat 抛非 not-found 错误）。 */
      stat: (path: string) =>
        opts.os?.stat?.(path) ?? { size: () => 0, name: () => "", isDir: () => false },
      readDir: (path: string) => opts.os?.readDir?.(path) ?? [],
      readFile: (_path: string) => [],
    },
    onRecordCreateRequest: reg("onRecordCreateRequest"),
    onRecordUpdateRequest: reg("onRecordUpdateRequest"),
    onRecordDeleteRequest: reg("onRecordDeleteRequest"),
    onRecordEnrich: reg("onRecordEnrich"),
    onRecordAfterCreateSuccess: reg("onRecordAfterCreateSuccess"),
    onRecordAfterUpdateSuccess: reg("onRecordAfterUpdateSuccess"),
    onRecordAfterDeleteSuccess: reg("onRecordAfterDeleteSuccess"),
    routerAdd: (method: string, path: string, fn: RouteFn): void => {
      routes.push({ method, path, fn });
    },
    cronAdd: (name: string, expr: string, fn: () => void): void => {
      crons.push({ name, expr, fn });
    },
    $app: undefined,
  };
  vm.createContext(sandbox as vm.Context);

  /* R-11：允许钩子在 handler 内 `require(__hooks + "/_xxx.js")` 复用共享模块，
     与真实 PB JSVM 行为一致（模块在同一 vm 上下文求值，能看见 $app/$os/ApiError）。 */
  const hooksDir = join(process.cwd(), "backend", "pb_hooks");
  const moduleCache = new Map<string, { exports: Record<string, unknown> }>();
  sandbox.__hooks = hooksDir;
  sandbox.require = (request: string) => {
    const file = /^([A-Za-z]:|[\\/])/.test(request) ? request : join(hooksDir, request);
    const cached = moduleCache.get(file);
    if (cached) return cached.exports;
    const mod: { exports: Record<string, unknown> } = { exports: {} };
    moduleCache.set(file, mod);
    // 与 PB CommonJS 一致。嵌套 require 各持有自己的 module，不能覆盖父模块的导出。
    const initialize = vm.runInContext(
      "(function(module, exports) {\n" + readFileSync(file, "utf8") + "\n})",
      sandbox as vm.Context, { filename: file },
    );
    initialize(mod, mod.exports);
    return mod.exports;
  };

  vm.runInContext(source, sandbox as vm.Context, { filename: file });
  return {
    hooks,
    routes,
    crons,
    logs,
    setApp: (app: AppMock) => {
      sandbox.$app = app;
    },
  };
}

/** 按事件名（+可选集合 tag，notifier 的 Create×comments/follows 同名需它消歧）取 handler */
export function handlerOf(h: LoadedHook, event: string, tag?: string): HookFn {
  const hit = h.hooks.find((x) => x.event === event && (!tag || x.tags.includes(tag)));
  if (!hit) throw new Error("未注册事件: " + event + (tag ? " × " + tag : ""));
  return hit.fn;
}
