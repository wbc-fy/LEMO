#!/usr/bin/env node
/**
 * P4 真实 PB 身份快照（只读）
 *
 * 目的：从命令行**显式指定**的 PocketBase 站点拉取 P4 身份对账所需的公开字段，
 * 生成可归档、可复算 sha256 的 JSON 快照，供 scripts/partfit-identity-audit.mjs
 * 与人工抽验使用。
 *
 * 硬约束：
 * - **默认不连接任何后端**：必须显式给 --pb-url（或环境 PARTFIT_PB_URL）；
 *   缺少时直接报错退出，绝不回落到 localhost / 生产默认地址。
 * - **只读**：只用 GET，不写库、不执行 SQL、不创建/修改任何记录。
 * - **最小投影**：kits 只取身份/公开事实字段；mod_parts 只取 id/title/status。
 *   不拉作者、文件键、私人展柜、users 行或未公开素材。
 * - **不内置任何“真实数量”**：统计与 sha256 都从当次响应现算。
 * - token 只进 Authorization 头，不进 URL、不进输出、不进错误信息。
 *
 * 用法见 --help。
 */

import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";

const SCHEMA = "lemo.partfit.pb-snapshot/1";
const KIT_FIELDS = ["id", "name", "grade", "scale", "brand", "legacyId", "canonicalId", "itemNo", "aliases"];
const PART_FIELDS = ["id", "title", "status"];
const PER_PAGE = 200;
const REQUEST_TIMEOUT_MS = 15_000;
const MAX_PAGES = 1000;

const HELP = `P4 真实 PB 身份快照（只读）

用法：
  node scripts/partfit-pb-snapshot.mjs --pb-url <url> [--token <token>] [--out <file>]
                                       [--parts published|all]

必填：
  --pb-url <url>        PocketBase 站点基址（如 https://pb.example.com）。
                        默认**不连接**；缺失时报错退出。也可用环境变量 PARTFIT_PB_URL。
                        不要带用户名/密码或 #片段。

可选：
  --token <token>       只读账号 token（原样放进 Authorization 头）。
                        也可用环境变量 PARTFIT_PB_TOKEN。
                        留空只读公开数据（kits 与已发布 mod_parts 通常公开可读）。
  --out <file>          把 JSON 写入本地文件；默认只输出到 stdout。
  --parts published     只拉 status="published" 的改件（默认）。
  --parts all           拉取所有状态（需要 token 具备读权限；输出会记录该口径）。
  -h, --help            显示本帮助。

输出（stdout，或在 --out 时写到文件）：
  {
    "schema": "lemo.partfit.pb-snapshot/1",
    "capturedAt": "2026-12-14T…Z",
    "source": { "pbUrl": "...", "tokenUsed": true, "partStatusFilter": "published" },
    "counts": { "kits": 0, "mod_parts": 0 },
    "sha256": "<hex>",            // = sha256(JSON.stringify(data))，UTF-8
    "data": { "kits": [...], "mod_parts": [...] }
  }

字段口径：
  kits      id/name/grade/scale/brand/legacyId/canonicalId/itemNo/aliases
  mod_parts id/title/status

只读证明：脚本源代码只使用 GET；不写库、不写迁移、不发写请求。
退出码：0 成功；2 参数/配置错误；3 拉取失败（HTTP/网络/响应形状）。
`;

class SnapshotError extends Error {
  constructor(message, exitCode = 3) {
    super(message);
    this.exitCode = exitCode;
  }
}

function fail(message, exitCode = 2) {
  throw new SnapshotError(message, exitCode);
}

function parseArgs(argv) {
  const options = {
    pbUrl: process.env.PARTFIT_PB_URL ?? "",
    token: process.env.PARTFIT_PB_TOKEN ?? "",
    out: "",
    parts: "published",
    help: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--help" || arg === "-h") {
      options.help = true;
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
    } else if (arg === "--parts") {
      options.parts = needValue(argv, ++index, arg);
    } else if (arg.startsWith("--parts=")) {
      options.parts = arg.slice("--parts=".length);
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

/** 校验并规范化 PB 基址；拒绝内嵌凭据，避免 token/密码被写进日志或快照。 */
function normalizePbUrl(raw) {
  const value = String(raw || "").trim();
  if (!value) {
    fail(
      "缺少 --pb-url（或环境变量 PARTFIT_PB_URL）。本脚本默认不连接任何后端；" +
        "生产只读快照必须显式指定站点基址。"
    );
  }
  let url;
  try {
    url = new URL(value);
  } catch {
    fail(`--pb-url 不是合法 URL：${value}`);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") fail("--pb-url 只支持 http/https");
  if (url.username || url.password) fail("--pb-url 不得包含用户名/密码；凭据请用 --token");
  if (url.hash) fail("--pb-url 不得包含 #fragment");
  url.search = "";
  const normalized = url.toString().replace(/\/+$/, "");
  return normalized;
}

function authHeaders(token) {
  return token ? { Authorization: token } : {};
}

async function requestJson(url, token) {
  let response;
  try {
    response = await fetch(url, {
      method: "GET",
      headers: { Accept: "application/json", ...authHeaders(token) },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    throw new SnapshotError(
      `请求失败：${url.origin}${url.pathname}（${error instanceof Error ? error.message : String(error)}）`
    );
  }
  const text = await response.text();
  if (!response.ok) {
    /* PB 错误体可能带 message；只保留状态码与 message，绝不回显请求头。 */
    let message = "";
    try {
      message = JSON.parse(text)?.message ?? "";
    } catch {
      message = "";
    }
    throw new SnapshotError(
      `PocketBase 返回 ${response.status}：${url.origin}${url.pathname}${message ? `（${message}）` : ""}`
    );
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new SnapshotError(`响应不是合法 JSON：${url.origin}${url.pathname}`);
  }
}

/** 只读分页拉取；只允许 GET。fields 省略时由本地投影裁剪（兼容尚未加列的 kits schema）。 */
async function listAll(baseUrl, token, collection, filter, fields = []) {
  const items = [];
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const url = new URL(`${baseUrl}/api/collections/${encodeURIComponent(collection)}/records`);
    url.searchParams.set("page", String(page));
    url.searchParams.set("perPage", String(PER_PAGE));
    url.searchParams.set("sort", "id");
    url.searchParams.set("skipTotal", "0");
    if (fields.length > 0) url.searchParams.set("fields", fields.join(","));
    if (filter) url.searchParams.set("filter", filter);
    const body = await requestJson(url, token);
    if (!body || !Array.isArray(body.items)) {
      throw new SnapshotError(`响应缺少 items 数组：${collection} 第 ${page} 页`);
    }
    items.push(...body.items);
    const totalPages = Number(body.totalPages);
    if (!Number.isFinite(totalPages) || totalPages <= page) break;
    if (page === MAX_PAGES) throw new SnapshotError(`${collection} 分页超过 ${MAX_PAGES} 页，已中止`);
  }
  return items;
}

/** 稳定投影：字段顺序固定，未知/多余字段丢弃（防上游把私有字段带进快照）。 */
function pick(row, fields) {
  const result = {};
  for (const field of fields) {
    const value = row?.[field];
    if (field === "aliases") {
      result[field] = Array.isArray(value)
        ? value.filter((item) => typeof item === "string")
        : typeof value === "string" && value
          ? [value]
          : [];
      continue;
    }
    result[field] = typeof value === "string" ? value : value ?? "";
  }
  return result;
}

function digest(data) {
  return createHash("sha256").update(JSON.stringify(data), "utf8").digest("hex");
}

async function run(options) {
  const pbUrl = normalizePbUrl(options.pbUrl);
  if (options.parts !== "published" && options.parts !== "all") {
    fail("--parts 只能是 published 或 all");
  }
  const partFilter = options.parts === "all" ? "" : 'status = "published"';

  const [kits, modParts] = await Promise.all([
    /* kits 的 canonicalId/itemNo/aliases 可能尚未随 P3 迁移落库：不传 fields，
       由下方 pick() 只保留目标字段，避免请求不存在的列导致 400。 */
    listAll(pbUrl, options.token, "kits", ""),
    listAll(pbUrl, options.token, "mod_parts", partFilter, PART_FIELDS),
  ]);

  const data = {
    kits: kits.map((row) => pick(row, KIT_FIELDS)),
    mod_parts: modParts.map((row) => pick(row, PART_FIELDS)),
  };
  const snapshot = {
    schema: SCHEMA,
    capturedAt: new Date().toISOString(),
    source: {
      /* 已剥离凭据与查询串；token 永不写入 */
      pbUrl,
      tokenUsed: Boolean(options.token),
      partStatusFilter: options.parts,
    },
    counts: { kits: data.kits.length, mod_parts: data.mod_parts.length },
    sha256: digest(data),
    data,
  };

  const json = `${JSON.stringify(snapshot, null, 2)}\n`;
  if (options.out) {
    const target = resolve(process.cwd(), options.out);
    writeFileSync(target, json, "utf8");
    console.log(`快照已写入：${options.out}`);
    console.log(`sha256：${snapshot.sha256}`);
    console.log(`行数：kits ${snapshot.counts.kits} / mod_parts ${snapshot.counts.mod_parts}`);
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
    const exitCode = error instanceof SnapshotError ? error.exitCode : 3;
    console.error(`[partfit-pb-snapshot] ${error instanceof Error ? error.message : String(error)}`);
    process.exit(exitCode);
  }
}

main();
