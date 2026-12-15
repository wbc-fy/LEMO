#!/usr/bin/env node
/**
 * 生产公开数据只读核验（production-readonly audit）
 *
 * 目的：在没有生产写权限、也不接触任何写接口的前提下，从**命令行显式指定**的
 * PocketBase 站点抓取 P4/V1 上线所需的公开事实，生成可复算 SHA-256 的归档证据：
 *   ① kits / build_models 条数与字段可用性（canonicalId / itemNo / aliases 是否存在）；
 *   ② mod_parts 公开条数；
 *   ③ mod_part_kits 适配行的四态分布（按服务端派生口径本地复刻）；
 *   ④ 脱敏样本（不含作者 id、手机号、邮箱、凭据）。
 *
 * 硬约束（与本仓库审计口径一致，改动前先读 docs/audit/2026-12-15-prod-readonly-audit.md）：
 * - **只允许 GET**：HTTP 方法在 request() 内写死，没有 method 参数；任何非 GET 都是代码缺陷。
 * - **默认不连接任何后端**：必须显式给 --pb-url（或环境变量 PROD_AUDIT_PB_URL）。
 * - **https 优先**：http 必须显式 --allow-http（只用于隔离/回环环境，生产必须 https）。
 * - **超时 15s**：AbortSignal.timeout(15_000)，慢请求直接失败，不无限等待。
 * - **token 只进 Authorization 头**：不进 URL、不进输出、不进错误信息；缺省匿名公开读。
 * - **公开口径**：mod_parts 只统计 status="published"；mod_part_kits 只统计其父改件在公开
 *   集合内的行（即使误给了超管 token，也不会把 hidden 行算进公开分布）。
 * - **不内置任何“真实数量/结论”**：所有统计与 sha256 都从当次响应现算。
 *
 * 用法见 --help。退出码：0 成功；2 参数/配置错误；3 抓取失败（HTTP/网络/响应形状）。
 */

import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";

const SCHEMA = "lemo.prod.readonly-audit/1";
const REQUEST_TIMEOUT_MS = 15_000;
const PER_PAGE = 200;
const MAX_PAGES = 1000;

/** 审计投影字段：字段顺序固定，缺失字段（schema 未加列）在输出中省略。 */
const KIT_FIELDS = ["id", "name", "brand", "grade", "scale", "legacyId", "canonicalId", "itemNo", "aliases", "updated"];
const BUILD_MODEL_FIELDS = ["id", "modelId", "name", "series", "category", "integrity", "updated"];
const PART_FIELDS = ["id", "title", "status", "license", "updated"];
const LINK_FIELDS = [
  "id",
  "partId",
  "kitId",
  "claim",
  "conditions",
  "evidence",
  "testedStatus",
  "testedEvidence",
  "verifiedBy",
  "verifiedOn",
  "updated",
  "created",
];

/** 复刻服务端四态派生所需的字段（见 backend/pb_hooks/partfit.pb.js）。 */
const DERIVE_LINK_FIELDS = [
  "claim",
  "conditions",
  "evidence",
  "testedStatus",
  "testedEvidence",
  "verifiedBy",
  "verifiedOn",
  "updated",
];

/** P3 身份字段：生产 schema 是否已加列，直接决定身份映射能不能做。 */
const P3_KIT_FIELDS = ["canonicalId", "itemNo", "aliases"];

const HELP = `生产公开数据只读核验（只发 GET）

用法：
  node scripts/prod-readonly-audit.mjs --pb-url <url> [选项]

必填：
  --pb-url <url>        PocketBase 站点基址，必须 https（http 需显式 --allow-http）。
                        也接受环境变量 PROD_AUDIT_PB_URL。不要带账号密码、查询串或 #片段。

可选：
  --allow-http          允许 http 基址。**只用于隔离/回环环境**；生产必须 https。
  --token <token>       只读账号 token（原样放进 Authorization 头；也可用 PROD_AUDIT_PB_TOKEN）。
                        默认匿名公开读。**不要用超管 token**；脚本虽会剔除 hidden 行，
                        但超管 token 会扩大可见面，不符合“公开数据核验”最小权限。
  --out <file>          把完整脱敏 JSON 写入本地文件；默认只把 JSON 打到 stdout。
  --sample-size <n>     脱敏样本条数（每个集合），默认 5，取值 0–50。
  --quiet               不在 stderr 打印每条 GET（默认打印，作为“只读”的执行痕迹）。
  -h, --help            显示本帮助。

输出（stdout，或 --out 时写入文件）：
  {
    "schema": "lemo.prod.readonly-audit/1",
    "capturedAt": "2026-12-15T…Z",
    "source": { "pbUrl": "...", "tokenUsed": false, "httpAllowed": false, "timeoutMs": 15000,
                "methods": ["GET"], "requests": 0, "health": {...} },
    "counts": { "kits": 0, "build_models": 0, "mod_parts_public": 0,
                "mod_part_kits_public": 0, "excluded_non_public_links": 0, "orphan_links": 0 },
    "fields": { "kits": { "canonicalId": {"present": false, "nonEmpty": 0}, ... }, ... },
    "p3Identity": { "ready": false, "missing": ["canonicalId", "itemNo", "aliases"] },
    "derivation": { "enabled": true, "basis": "...", "states": { "confirmed": 0, ... },
                    "missingFields": [], "caveats": ["..."] },
    "raw": { "claim": {...}, "testedStatus": {...} },
    "samples": { "kits": [...], "build_models": [...], "mod_parts": [...], "mod_part_kits": [...] },
    "sha256": "<hex>",             // sha256(canonicalJson(data))，UTF-8；不含 capturedAt
    "sha256Basis": "canonical-json(public rows, keys sorted); UTF-8"
  }

四态派生口径：
  复刻 backend/pb_hooks/partfit.pb.js 的公开查询分支（confirmed / conditional /
  unverified / incompatible）。脚本无法调用该 POST 端点（本脚本只发 GET），因此是
  **本地同口径复刻**；若生产 schema 缺字段，derivation.enabled=false，
  只输出 claim / testedStatus 原值分布并在 caveats 中标注。

脱敏：
  样本只保留 id 与公开事实字段；text 统一掩码邮箱/手机号/凭据样式；
  **不抓取** authorId、作者昵称、handle、users 行、文件键或私人内容。

只读证明：源代码只使用 GET；不写库、不执行 SQL、不调用迁移、不发写请求。
退出码：0 成功；2 参数/配置错误；3 抓取失败。
`;

class AuditError extends Error {
  constructor(message, exitCode = 3) {
    super(message);
    this.exitCode = exitCode;
  }
}

function fail(message, exitCode = 2) {
  throw new AuditError(message, exitCode);
}

function parseArgs(argv) {
  const options = {
    pbUrl: process.env.PROD_AUDIT_PB_URL ?? "",
    token: process.env.PROD_AUDIT_PB_TOKEN ?? "",
    out: "",
    allowHttp: false,
    quiet: false,
    sampleSize: 5,
    help: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--help" || arg === "-h") {
      options.help = true;
    } else if (arg === "--allow-http") {
      options.allowHttp = true;
    } else if (arg === "--quiet") {
      options.quiet = true;
    } else if (arg === "--pb-url") {
      options.pbUrl = needValue(argv, ++index, arg);
    } else if (arg.startsWith("--pb-url=")) {
      options.pbUrl = arg.slice("--pb-url=".length);
    } else if (arg === "--token") {
      options.token = needValue(argv, ++index, arg);
    } else if (arg.startsWith("--token=")) {
      options.token = arg.slice("--token=".length);
    } else if (arg === "--out") {
      options.out = needValue(argv, ++index, arg);
    } else if (arg.startsWith("--out=")) {
      options.out = arg.slice("--out=".length);
    } else if (arg === "--sample-size") {
      options.sampleSize = parseSampleSize(needValue(argv, ++index, arg));
    } else if (arg.startsWith("--sample-size=")) {
      options.sampleSize = parseSampleSize(arg.slice("--sample-size=".length));
    } else {
      fail(`未知参数：${arg}（用 --help 查看用法）`);
    }
  }
  return options;
}

function needValue(argv, index, flag) {
  const value = argv[index];
  if (!value) fail(`${flag} 需要一个值`);
  return value;
}

function parseSampleSize(raw) {
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0 || value > 50) fail("--sample-size 必须是 0–50 的整数");
  return value;
}

/** 校验并规范化 PB 基址；拒绝内嵌凭据/查询串，避免 token 进入日志或快照。 */
function normalizeBaseUrl(raw, allowHttp) {
  const value = String(raw || "").trim();
  if (!value) {
    fail(
      "缺少 --pb-url（或环境变量 PROD_AUDIT_PB_URL）。本脚本默认不连接任何后端；" +
        "生产只读核验必须显式指定站点基址。"
    );
  }
  let url;
  try {
    url = new URL(value);
  } catch {
    fail(`--pb-url 不是合法 URL：${value}`);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") fail("--pb-url 只支持 http/https");
  if (url.protocol === "http:" && !allowHttp) {
    fail("拒绝 http：生产只读核验必须用 https；隔离/回环环境确需 http 时显式加 --allow-http。");
  }
  if (url.username || url.password) fail("--pb-url 不得包含用户名/密码；凭据请用 --token");
  if (url.search) fail("--pb-url 不得包含查询串");
  if (url.hash) fail("--pb-url 不得包含 #fragment");
  return `${url.origin}${url.pathname}`.replace(/\/+$/, "");
}

function authHeaders(token) {
  return token ? { Authorization: token } : {};
}

/* ---------- HTTP：只允许 GET ---------- */

const HTTP_METHOD = "GET";

let requestCount = 0;

/**
 * 唯一的网络出口。**没有 method 参数**：写死 GET，从代码结构上排除写请求。
 * 只把 origin+pathname 打到 stderr，不打印查询串/请求头（token 可能在里面）。
 */
async function requestJson(baseUrl, token, path, params = {}, quiet = false) {
  if (HTTP_METHOD !== "GET") throw new AuditError("内部错误：只允许 GET", 3); // 不可能触发，防改动
  const url = new URL(`${baseUrl}${path}`);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") url.searchParams.set(key, String(value));
  }
  requestCount += 1;
  if (!quiet) console.error(`[GET] ${url.origin}${url.pathname} page=${params.page ?? "-"}`);
  let response;
  try {
    response = await fetch(url, {
      method: HTTP_METHOD,
      headers: { Accept: "application/json", ...authHeaders(token) },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    throw new AuditError(
      `请求失败：${url.origin}${url.pathname}（${error instanceof Error ? error.message : String(error)}）`
    );
  }
  const text = await response.text();
  if (!response.ok) {
    /* PB 错误体可能带 message；只保留状态码与 message，绝不回显请求头/查询串。 */
    let message = "";
    try {
      message = JSON.parse(text)?.message ?? "";
    } catch {
      message = "";
    }
    throw new AuditError(
      `PocketBase 返回 ${response.status}：${url.origin}${url.pathname}${message ? `（${message}）` : ""}`
    );
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new AuditError(`响应不是合法 JSON：${url.origin}${url.pathname}`);
  }
}

/** 只读分页拉取；totalPages 由服务端给出，异常形状直接失败。 */
async function listAll(baseUrl, token, collection, options, quiet) {
  const items = [];
  let totalItems = null;
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const body = await requestJson(
      baseUrl,
      token,
      `/api/collections/${encodeURIComponent(collection)}/records`,
      {
        page,
        perPage: PER_PAGE,
        sort: "id",
        skipTotal: 0,
        ...(options.filter ? { filter: options.filter } : {}),
      },
      quiet
    );
    if (!body || !Array.isArray(body.items)) {
      throw new AuditError(`响应缺少 items 数组：${collection} 第 ${page} 页`);
    }
    items.push(...body.items);
    totalItems = Number(body.totalItems);
    const totalPages = Number(body.totalPages);
    if (Number.isFinite(totalPages)) {
      if (totalPages <= page) break;
    } else if (Number.isFinite(totalItems)) {
      /* 少数代理/旧版本可能不返回 totalPages：用 totalItems 兜底，防静默截断。 */
      if (items.length >= totalItems) break;
    } else {
      throw new AuditError(`${collection} 第 ${page} 页缺少 totalPages/totalItems，无法确认是否拉全`);
    }
    if (page === MAX_PAGES) throw new AuditError(`${collection} 分页超过 ${MAX_PAGES} 页，已中止`);
  }
  return { items, totalItems };
}

async function probeHealth(baseUrl, token, quiet) {
  try {
    const body = await requestJson(baseUrl, token, "/api/health", {}, quiet);
    return { ok: true, status: "ok", body };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

/* ---------- 投影 / 统计 / 脱敏 ---------- */

const TARGET_FIELDS = {
  kits: KIT_FIELDS,
  build_models: BUILD_MODEL_FIELDS,
  mod_parts: PART_FIELDS,
  mod_part_kits: LINK_FIELDS,
};

const PII_PATTERNS = [
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "<email>"],
  [/(?:\+?86[-\s]?)?1[3-9]\d{9}/g, "<phone>"],
  [/\b(?:sk|ak|key|token|secret|password)[-_:=][A-Za-z0-9_\-]{8,}/gi, "<redacted>"],
  [/https?:\/\/[^\s"']+/g, "<url>"],
];

/** 文本脱敏：只用于样本展示，不修改参与 SHA-256 的原始公开数据。 */
function redact(text) {
  let value = String(text ?? "");
  for (const [pattern, replacement] of PII_PATTERNS) value = value.replace(pattern, replacement);
  return value;
}

function hasValue(value) {
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === "string") return value.trim().length > 0;
  return value !== null && value !== undefined;
}

/** 字段可用性：present=服务端 schema 是否返回该键；nonEmpty=有值的行数。 */
function fieldPresence(rows, fields) {
  const result = {};
  for (const field of fields) {
    const present = rows.some((row) => Object.prototype.hasOwnProperty.call(row, field));
    result[field] = {
      present,
      nonEmpty: present ? rows.filter((row) => hasValue(row[field])).length : 0,
    };
  }
  return result;
}

/** 稳定投影：只保留登记字段，未知/增多字段丢弃；缺失字段直接省略。 */
function project(row, fields) {
  const result = {};
  for (const field of fields) {
    if (!Object.prototype.hasOwnProperty.call(row, field)) continue;
    const value = row[field];
    if (field === "aliases") {
      result[field] = Array.isArray(value)
        ? value.filter((item) => typeof item === "string")
        : typeof value === "string" && value
          ? [value]
          : [];
      continue;
    }
    if (Array.isArray(value) || (value !== null && typeof value === "object")) {
      result[field] = value;
      continue;
    }
    result[field] = typeof value === "string" ? value : value ?? "";
  }
  return result;
}

function sortById(rows) {
  return [...rows].sort((a, b) => String(a.id ?? "").localeCompare(String(b.id ?? "")));
}

function countValues(rows, field) {
  const counts = {};
  for (const row of rows) {
    const key = hasValue(row[field]) ? String(row[field]).trim() : "<empty>";
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return Object.fromEntries(Object.entries(counts).sort(([a], [b]) => a.localeCompare(b)));
}

/** 与 scripts/lib/p2g-frozen.mjs 同款：键排序的规范化 JSON。 */
function canonicalJson(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item)).join(",")}]`;
  return `{${Object.entries(value)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`)
    .join(",")}}`;
}

function digest(value) {
  return createHash("sha256").update(canonicalJson(value), "utf8").digest("hex");
}

/**
 * 服务端四态派生的本地同口径复刻（backend/pb_hooks/partfit.pb.js）。
 * 无法调用该 POST 端点，因此只对公开可读行、用同一字段与同一比较逻辑计算。
 */
function deriveStates(links, partsById, kitsById) {
  const states = { confirmed: 0, conditional: 0, unverified: 0, incompatible: 0 };
  const today = new Date().toISOString().slice(0, 10);
  for (const row of links) {
    const part = partsById.get(row.partId);
    const kit = kitsById.get(row.kitId);
    if (!part || !kit) continue;
    const conditions = String(row.conditions ?? "").trim();
    const evidence = String(row.evidence ?? "").trim();
    const claim =
      ["confirmed", "incompatible", "conditional"].includes(row.claim) &&
      evidence &&
      (row.claim !== "conditional" || conditions)
        ? row.claim
        : "unverified";
    const date = new Date(row.verifiedOn);
    const current = row.updated && row.updated >= part.updated && row.updated >= kit.updated;
    const tested =
      Boolean(current) &&
      String(row.testedEvidence ?? "").trim() &&
      String(row.verifiedBy ?? "").trim() &&
      Number.isFinite(date.getTime()) &&
      date.toISOString().slice(0, 10) === row.verifiedOn &&
      row.verifiedOn <= today &&
      row.verifiedOn >= String(part.updated).slice(0, 10) &&
      row.verifiedOn >= String(kit.updated).slice(0, 10) &&
      (row.testedStatus === "incompatible" ||
        (row.testedStatus === "conditional" && conditions) ||
        (row.testedStatus === "confirmed" && !conditions && claim !== "incompatible"));
    const status = tested ? row.testedStatus : claim === "confirmed" ? "unverified" : claim;
    states[status] = (states[status] ?? 0) + 1;
  }
  return states;
}

function sanitizedSamples(data, size) {
  if (size <= 0) return { kits: [], build_models: [], mod_parts: [], mod_part_kits: [] };
  const partSamples = data.mod_parts.slice(0, size).map((row) => ({
    id: row.id,
    title: redact(row.title ?? ""),
    status: row.status ?? "",
    license: row.license ?? "",
  }));
  const linkSamples = data.mod_part_kits.slice(0, size).map((row) => ({
    id: row.id,
    partId: row.partId,
    kitId: row.kitId,
    claim: row.claim ?? "",
    testedStatus: row.testedStatus ?? "",
    verifiedOn: row.verifiedOn ?? "",
    updated: row.updated ?? "",
  }));
  return {
    kits: data.kits.slice(0, size),
    build_models: data.build_models.slice(0, size),
    mod_parts: partSamples,
    mod_part_kits: linkSamples,
  };
}

/* ---------- 主流程 ---------- */

async function run(options) {
  const baseUrl = normalizeBaseUrl(options.pbUrl, options.allowHttp);

  const health = await probeHealth(baseUrl, options.token, options.quiet);

  const kitsResult = await listAll(baseUrl, options.token, "kits", {}, options.quiet);
  const buildModelsResult = await listAll(baseUrl, options.token, "build_models", {}, options.quiet);
  const partsResult = await listAll(
    baseUrl,
    options.token,
    "mod_parts",
    { filter: 'status = "published"' },
    options.quiet
  );
  const linksResult = await listAll(baseUrl, options.token, "mod_part_kits", {}, options.quiet);

  /* 防御性公开口径：即使误用超管 token，也不把非 published 改件下的关联算进公开统计。 */
  const publicParts = partsResult.items.filter((row) => row.status === "published");
  const publicPartIds = new Set(publicParts.map((row) => row.id));
  const kitIds = new Set(kitsResult.items.map((row) => row.id));
  const partsById = new Map(publicParts.map((row) => [row.id, row]));
  const kitsById = new Map(kitsResult.items.map((row) => [row.id, row]));

  const publicLinks = [];
  let excludedNonPublicLinks = 0;
  let orphanLinks = 0;
  for (const row of linksResult.items) {
    if (!publicPartIds.has(row.partId)) excludedNonPublicLinks += 1;
    else if (!kitIds.has(row.kitId)) orphanLinks += 1;
    else publicLinks.push(row);
  }

  const fields = {
    kits: fieldPresence(kitsResult.items, KIT_FIELDS),
    build_models: fieldPresence(buildModelsResult.items, BUILD_MODEL_FIELDS),
    mod_parts: fieldPresence(partsResult.items, PART_FIELDS),
    mod_part_kits: fieldPresence(linksResult.items, LINK_FIELDS),
  };

  const missingP3Fields = P3_KIT_FIELDS.filter((field) => !fields.kits[field]?.present);
  const missingDeriveFields = [
    ...DERIVE_LINK_FIELDS.filter((field) => !fields.mod_part_kits[field]?.present),
    ...(fields.mod_parts.updated?.present ? [] : ["mod_parts.updated"]),
    ...(fields.kits.updated?.present ? [] : ["kits.updated"]),
  ];
  const derivationEnabled = missingDeriveFields.length === 0;
  const derived = derivationEnabled
    ? deriveStates(publicLinks, partsById, kitsById)
    : { confirmed: 0, conditional: 0, unverified: 0, incompatible: 0 };

  const data = {
    kits: sortById(kitsResult.items.map((row) => project(row, KIT_FIELDS))),
    build_models: sortById(buildModelsResult.items.map((row) => project(row, BUILD_MODEL_FIELDS))),
    mod_parts: sortById(publicParts.map((row) => project(row, PART_FIELDS))),
    mod_part_kits: sortById(publicLinks.map((row) => project(row, LINK_FIELDS))),
  };

  const caveats = [];
  if (!derivationEnabled) {
    caveats.push(
      linksResult.items.length === 0
        ? "关联行集合为空：无法判断四态派生字段是否存在；derivation.enabled=false，raw 计数也为空。"
        : `生产 schema 缺少四态派生所需字段（${missingDeriveFields.join(", ")}）；` +
            "derivation.enabled=false，只统计 claim / testedStatus 原值，不能据此推断服务端四态分布。"
    );
  } else {
    caveats.push(
      "四态分布由本脚本按 backend/pb_hooks/partfit.pb.js 同口径本地复刻；" +
        "抓取时点不同（updated 变化）或抓取期间有新写入时，与服务端实时查询可能存在差异。"
    );
  }
  if (!health.ok) caveats.push("GET /api/health 未成功（不影响公开集合的读取，但需在报告中注明）。");
  if (missingP3Fields.length > 0) {
    caveats.push(
      `未观测到 P3 身份字段：${missingP3Fields.join(", ")}；` +
        "canonicalId/itemNo/aliases 的可用性以 fields.kits 的 present 为准；" +
        "若 kits 公开集合为 0 条，present=false 只代表“未观测到”，不能据此断定 schema 缺列。"
    );
  }
  if (kitsResult.items.length === 0) {
    caveats.push(
      "kits 公开集合为 0 条：字段可用性无法从记录判断（present=false 不代表 schema 无该列）；" +
        "需要读集合 schema 或换有数据的站点复核。"
    );
  }
  if (excludedNonPublicLinks > 0) {
    caveats.push(
      `有 ${excludedNonPublicLinks} 条关联行因父改件非 published 被排除（公开口径）；` +
        "若提供了 token，说明 token 可见面大于匿名公开面，报告需注明。"
    );
  }
  if (orphanLinks > 0) {
    caveats.push(`有 ${orphanLinks} 条关联行的 kitId 不在 kits 公开集合内（孤儿/已删机体），已排除。`);
  }

  const output = {
    schema: SCHEMA,
    capturedAt: new Date().toISOString(),
    source: {
      pbUrl: baseUrl,
      tokenUsed: Boolean(options.token),
      httpAllowed: options.allowHttp,
      timeoutMs: REQUEST_TIMEOUT_MS,
      methods: [HTTP_METHOD],
      requests: requestCount,
      health,
    },
    counts: {
      kits: data.kits.length,
      build_models: data.build_models.length,
      mod_parts_public: data.mod_parts.length,
      mod_part_kits_visible: linksResult.items.length,
      mod_part_kits_public: data.mod_part_kits.length,
      excluded_non_public_links: excludedNonPublicLinks,
      orphan_links: orphanLinks,
    },
    fields,
    p3Identity: {
      ready: missingP3Fields.length === 0,
      missing: missingP3Fields,
      note: "ready=false 表示未观测到这些字段（集合非空时= schema 缺列；集合为空时无法判断），P4 身份映射需先补迁移/回填。",
    },
    derivation: {
      enabled: derivationEnabled,
      basis: "backend/pb_hooks/partfit.pb.js 的公开查询分支（本地同口径复刻，非调用端点）",
      states: derived,
      missingFields: missingDeriveFields,
      caveats,
    },
    raw: {
      claim: countValues(publicLinks, "claim"),
      testedStatus: countValues(publicLinks, "testedStatus"),
    },
    samples: sanitizedSamples(data, options.sampleSize),
    sha256: digest(data),
    sha256Basis: "canonical-json(public rows, keys sorted); UTF-8; 不含 capturedAt",
  };

  const json = `${JSON.stringify(output, null, 2)}\n`;
  if (options.out) {
    const target = resolve(process.cwd(), options.out);
    writeFileSync(target, json, "utf8");
    console.log(`审计结果已写入：${options.out}`);
    console.log(`sha256：${output.sha256}`);
    console.log(
      `条数：kits ${output.counts.kits} / build_models ${output.counts.build_models} / ` +
        `mod_parts(公开) ${output.counts.mod_parts_public} / mod_part_kits(公开) ${output.counts.mod_part_kits_public}`
    );
    console.log(
      `四态：${derivationEnabled ? JSON.stringify(derived) : "未派生（schema 缺字段）"}；` +
        `GET 请求 ${requestCount} 次`
    );
    return;
  }
  process.stdout.write(json);
}

async function main() {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
    if (options.help) {
      console.log(HELP);
      return;
    }
    await run(options);
  } catch (error) {
    const exitCode = error instanceof AuditError ? error.exitCode : 3;
    console.error(`[prod-readonly-audit] ${error instanceof Error ? error.message : String(error)}`);
    process.exit(exitCode);
  }
}

main();
