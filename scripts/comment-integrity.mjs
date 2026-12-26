#!/usr/bin/env node
/**
 * 评论 / 互动关系只读对账。退出码：0 无异常，1 有异常，2 执行失败。
 * 连接可用 --url/--email/--password 或 LEMO_PB_URL /
 * LEMO_PB_ADMIN_EMAIL / LEMO_PB_ADMIN_PASSWORD。凭据优先用环境变量。
 */
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { analyzeSnapshot } from "./lib/comment-integrity-core.mjs";

async function run() {
  const { values } = parseArgs({
    options: {
      url: { type: "string" },
      email: { type: "string" },
      password: { type: "string" },
      snapshot: { type: "string" },
      json: { type: "boolean" },
    },
  });

  const url = values.snapshot !== undefined
    ? null
    : (values.url || process.env.LEMO_PB_URL || "http://127.0.0.1:8090").replace(/\/+$/, "");
  const snapshot = url === null ? loadSnapshot(values.snapshot) : await readPocketBase(url, values);
  const { issues, summary } = analyzeSnapshot(snapshot);

  if (values.json) {
    console.log(JSON.stringify({ url, summary, issues }, null, 2));
  } else {
    console.log("评论/互动关系只读对账：" + (url ?? values.snapshot));
    console.log("  评论 " + summary.comments + " · 帖子 " + summary.posts + " · 改件 " + summary.parts +
      " · 错误 " + summary.errors + " · 警告 " + summary.warnings);
    for (const issue of issues) console.log(formatIssue(issue));
  }
  return issues.length ? 1 : 0;
}

async function readPocketBase(url, values) {
  const endpoint = new URL(url);
  if (!["https:", "http:"].includes(endpoint.protocol) || endpoint.username || endpoint.password ||
      endpoint.search || endpoint.hash) throw new Error("PocketBase URL 无效");

  const identity = values.email || process.env.LEMO_PB_ADMIN_EMAIL;
  const password = values.password || process.env.LEMO_PB_ADMIN_PASSWORD;
  if (!identity || !password) throw new Error("缺少 PocketBase 超管凭据");

  async function api(path, init) {
    const response = await fetch(url + path, {
      ...init,
      redirect: "error",
      signal: AbortSignal.timeout(30000),
    });
    if (!response.ok) {
      throw new Error((init.method ?? "GET") + " " + path + " → " + response.status);
    }
    return response.json();
  }

  const auth = await api("/api/collections/_superusers/auth-with-password", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ identity, password }),
  });
  if (typeof auth.token !== "string" || !auth.token) throw new Error("PocketBase 未返回会话");

  async function list(collection, fields) {
    const rows = [];
    let page = 1;
    for (;;) {
      const query = new URLSearchParams({ page: String(page), perPage: "200", sort: "id", fields });
      const result = await api("/api/collections/" + collection + "/records?" + query, {
        headers: { Authorization: auth.token },
      });
      if (!Array.isArray(result.items) || !Number.isInteger(result.totalPages) || result.totalPages < 0) {
        throw new Error(collection + " 返回的分页数据无效");
      }
      rows.push(...result.items);
      if (page >= result.totalPages) return rows;
      page += 1;
    }
  }

  const [posts, parts, comments, likes, favorites, kits] = await Promise.all([
    list("posts", "id,legacyId,repliesCount"),
    list("mod_parts", "id,commentCount,likeCount,favoriteCount"),
    list("comments", "id,legacyId,postId,targetType,postRecord,partRecord,kitRecord"),
    list("mod_part_likes", "id,partId"),
    list("mod_part_favorites", "id,partId"),
    list("kits", "id"),
  ]);
  return { posts, parts, comments, likes, favorites, kits };
}

function loadSnapshot(path) {
  const snapshot = JSON.parse(readFileSync(path, "utf8").replace(/^\uFEFF/, ""));
  for (const key of ["posts", "parts", "comments", "likes", "favorites"]) {
    if (!Array.isArray(snapshot?.[key])) throw new Error("快照缺少数组：" + key);
  }
  return snapshot;
}

function formatIssue(issue) {
  const target = issue.collection && issue.id
    ? [issue.collection + "/" + issue.id, issue.field].filter(Boolean).join(".")
    : issue.commentId || issue.legacyId || "-";
  return "  [" + issue.severity + "] " + issue.code.padEnd(20) + " " + target + "  " + issue.message;
}

try {
  process.exitCode = await run();
} catch (error) {
  console.error("对账失败：" + (error instanceof Error ? error.message : String(error)));
  process.exitCode = 2;
}
