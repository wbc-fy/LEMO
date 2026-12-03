#!/usr/bin/env node
/**
 * 评论 / 互动关系对账 CLI（2026-12-03 评论加固后的运维工具）。
 *
 * 用法：
 *   node scripts/comment-integrity.mjs                     # 只读体检（默认 dry-run）
 *   node scripts/comment-integrity.mjs --json              # 机器可读输出（CI/cron 用）
 *   node scripts/comment-integrity.mjs --fix               # 补关系列（安全项）
 *   node scripts/comment-integrity.mjs --fix --rekey-duplicates   # 另把重复 legacyId 重换
 *   node scripts/comment-integrity.mjs --fix --recount     # 另按关系表对账计数列
 *   node scripts/comment-integrity.mjs --snapshot snap.json        # 离线分析（不连库）
 *
 * 连接参数：--url（默认 http://127.0.0.1:8090）+ --email/--password，
 * 或环境变量 LEMO_PB_URL / LEMO_PB_ADMIN_EMAIL / LEMO_PB_ADMIN_PASSWORD。
 * 需要超管账号：读 comments 的全部行（含隐藏关系列）与关系表。
 *
 * 退出码：0 = 无问题或已全部修复；1 = 有未修复问题（dry-run 常态）；2 = 连接/鉴权/快照错误。
 *
 * 为什么要有它：迁移 1797500000 回填关系列时只认「legacyId 唯一命中」，
 * 歧义/孤儿/重复标识的历史行会被留空——留空即匿名不可见（readRule 要求关系非空）。
 * 另外计数列是触发器维护的派生值，一旦有人手工 PATCH 过就会持续漂移。
 */
import { readFileSync } from "node:fs";
import { analyzeSnapshot, selectFixes } from "./lib/comment-integrity-core.mjs";

const args = process.argv.slice(2);
const hasFlag = (name) => args.includes(name);
const getArg = (name) => {
  const index = args.indexOf(name);
  return index !== -1 && args[index + 1] ? args[index + 1] : "";
};

const URL_BASE = (getArg("--url") || process.env.LEMO_PB_URL || "http://127.0.0.1:8090").replace(/\/+$/, "");
const EMAIL = getArg("--email") || process.env.LEMO_PB_ADMIN_EMAIL || "";
const PASSWORD = getArg("--password") || process.env.LEMO_PB_ADMIN_PASSWORD || "";
const SNAPSHOT = getArg("--snapshot");
const JSON_OUT = hasFlag("--json");
const APPLY = hasFlag("--fix");
const REKEY = hasFlag("--rekey-duplicates");
const RECOUNT = hasFlag("--recount");

function fail(message) {
  console.error(`✗ ${message}`);
  process.exit(2);
}

async function api(path, init = {}) {
  const response = await fetch(`${URL_BASE}${path}`, init);
  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new Error(`${init.method ?? "GET"} ${path} → ${response.status} ${text.slice(0, 200)}`);
  }
  return response.status === 204 ? null : response.json();
}

async function authToken() {
  if (!EMAIL || !PASSWORD) {
    fail("缺少超管凭据：--email/--password 或 LEMO_PB_ADMIN_EMAIL/LEMO_PB_ADMIN_PASSWORD");
  }
  const body = JSON.stringify({ identity: EMAIL, password: PASSWORD });
  const result = await api("/api/collections/_superusers/auth-with-password", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
  });
  return result.token;
}

/** 全量拉取一个集合（perPage=200 分页）。 */
async function fetchAll(token, collection, fields, filter = "") {
  const rows = [];
  let page = 1;
  for (;;) {
    const query = new URLSearchParams({
      page: String(page),
      perPage: "200",
      fields,
      ...(filter ? { filter } : {}),
    });
    const payload = await api(`/api/collections/${collection}/records?${query}`, {
      headers: { Authorization: token },
    });
    rows.push(...(payload.items ?? []));
    if (page >= (payload.totalPages ?? 1)) break;
    page += 1;
  }
  return rows;
}

async function loadSnapshotFromPb() {
  const token = await authToken();
  const [posts, parts, comments, likes, favorites] = await Promise.all([
    fetchAll(token, "posts", "id,legacyId,repliesCount"),
    fetchAll(token, "mod_parts", "id,commentCount,likeCount,favoriteCount"),
    fetchAll(token, "comments", "id,legacyId,postId,targetType,postRecord,partRecord,created"),
    fetchAll(token, "mod_part_likes", "id,partId"),
    fetchAll(token, "mod_part_favorites", "id,partId"),
  ]);
  return { posts, parts, comments, likes, favorites };
}

function loadSnapshotFromFile(path) {
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8").replace(/^\uFEFF/, ""));
    return {
      posts: parsed.posts ?? [],
      parts: parsed.parts ?? [],
      comments: parsed.comments ?? [],
      likes: parsed.likes ?? [],
      favorites: parsed.favorites ?? [],
    };
  } catch (error) {
    fail(`读取快照失败：${error instanceof Error ? error.message : String(error)}`);
  }
}

function issueLine(issue) {
  const target =
    issue.collection && issue.id
      ? `${issue.collection}/${issue.id}${issue.field ? `.${issue.field}` : ""}`
      : issue.commentId
        ? `comment/${issue.commentId}`
        : issue.legacyId
          ? `legacyId/${issue.legacyId}`
          : "-";
  return `  [${issue.severity}] ${issue.code.padEnd(20)} ${target}  ${issue.message}`;
}

async function applyFixes(token, fixes) {
  let applied = 0;
  let failed = 0;
  for (const fix of fixes) {
    try {
      if (fix.type === "set-relation") {
        await api(`/api/collections/comments/records/${fix.commentId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json", Authorization: token },
          body: JSON.stringify({ [fix.field]: fix.value }),
        });
      } else if (fix.type === "rekey") {
        await api(`/api/collections/comments/records/${fix.commentId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json", Authorization: token },
          body: JSON.stringify({ legacyId: fix.legacyId }),
        });
      } else if (fix.type === "set-count") {
        await api(`/api/collections/${fix.collection}/records/${fix.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json", Authorization: token },
          body: JSON.stringify({ [fix.field]: fix.value }),
        });
      }
      applied += 1;
    } catch (error) {
      failed += 1;
      console.error(`  ✗ 修复失败 ${fix.type} ${fix.commentId ?? fix.id}：${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return { applied, failed };
}

const snapshot = SNAPSHOT ? loadSnapshotFromFile(SNAPSHOT) : await loadSnapshotFromPb().catch((error) => {
  fail(`读取 PocketBase 失败（${URL_BASE}）：${error instanceof Error ? error.message : String(error)}`);
});

const { issues, fixes, summary } = analyzeSnapshot(snapshot);
const executable = selectFixes(fixes, { allowRekey: REKEY, allowCounts: RECOUNT });
const skipped = fixes.length - executable.length;

let applied = 0;
let failed = 0;
if (APPLY && executable.length) {
  const token = SNAPSHOT ? null : await authToken();
  if (!token) fail("--fix 需要连库，不能配合 --snapshot 使用");
  const result = await applyFixes(token, executable);
  applied = result.applied;
  failed = result.failed;
}

if (JSON_OUT) {
  console.log(JSON.stringify({ url: SNAPSHOT ? null : URL_BASE, summary, issues, executableFixes: executable, skippedFixes: skipped, applied, failed }, null, 2));
} else {
  console.log(`评论/互动关系对账：${SNAPSHOT ? `快照 ${SNAPSHOT}` : URL_BASE}`);
  console.log(`  评论 ${summary.comments} · 帖子 ${summary.posts} · 改件 ${summary.parts} · 错误 ${summary.errors} · 警告 ${summary.warnings} · 可修复 ${summary.fixes}`);
  if (issues.length) {
    console.log("\n问题：");
    for (const issue of issues) console.log(issueLine(issue));
  } else {
    console.log("\n✓ 未发现问题");
  }
  if (skipped) {
    console.log(`\n提示：另有 ${skipped} 项需显式开关（--rekey-duplicates / --recount）才会执行。`);
  }
  if (APPLY) {
    console.log(`\n修复：成功 ${applied} 项${failed ? `，失败 ${failed} 项` : ""}。`);
  } else if (executable.length) {
    console.log(`\n这是 dry-run；加 --fix 执行上面的 ${executable.length} 项安全修复。`);
  }
}

const remaining = APPLY && failed === 0 ? 0 : (issues.length ? 1 : 0);
/* 用 exitCode 而不是 process.exit：Windows 上带未关闭的 undici 句柄硬退出会触发 libuv 断言 */
process.exitCode = remaining;
