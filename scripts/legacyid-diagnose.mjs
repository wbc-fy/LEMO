#!/usr/bin/env node
/**
 * R-15 legacyId 只读诊断（不删除、不改写、不重排）。
 *
 * 用法：
 *   LEMO_PB_URL=http://127.0.0.1:8090 \
 *   LEMO_PB_ADMIN_EMAIL=admin@... LEMO_PB_ADMIN_PASSWORD=... \
 *   node scripts/legacyid-diagnose.mjs [--json]
 *
 * 退出码：0 无重复；1 有重复（需要人工决定如何保留旧链接/关联数据）；2 执行失败。
 * 生产只读；凭据只从环境变量读，不打印。
 */
import { parseArgs } from "node:util";
import { analyzeLegacyIds, checkPaginationComplete, formatLegacyReport } from "./lib/legacyid-core.mjs";

const COLLECTIONS = [
  "posts",
  "comments",
  "notifications",
  "orgs",
  "ad_slots",
  "owned_models",
  "virtual_collectibles",
  "collection_sets",
  "mod_parts",
];

async function main() {
  const { values } = parseArgs({ options: { json: { type: "boolean" } } });
  const url = (process.env.LEMO_PB_URL || "http://127.0.0.1:8090").replace(/\/+$/, "");
  const identity = process.env.LEMO_PB_ADMIN_EMAIL;
  const password = process.env.LEMO_PB_ADMIN_PASSWORD;
  if (!identity || !password) throw new Error("缺少 LEMO_PB_ADMIN_EMAIL / LEMO_PB_ADMIN_PASSWORD");

  const authRes = await fetch(url + "/api/collections/_superusers/auth-with-password", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ identity, password }),
    signal: AbortSignal.timeout(15000),
  });
  if (!authRes.ok) throw new Error("超管登录失败 status=" + authRes.status);
  const auth = await authRes.json();
  if (!auth?.token) throw new Error("超管登录未返回 token");
  const headers = { Authorization: "Bearer " + auth.token };

  const collections = {};
  for (const name of COLLECTIONS) {
    collections[name] = [];
    let expectedTotal = null;
    for (let page = 1; ; page += 1) {
      const q = new URLSearchParams({ page: String(page), perPage: "500", sort: "id", fields: "id,legacyId" });
      const res = await fetch(`${url}/api/collections/${name}/records?${q}`, {
        headers,
        signal: AbortSignal.timeout(30000),
      });
      if (!res.ok) throw new Error(`${name} 读取失败 status=${res.status}`);
      const body = await res.json();
      const items = Array.isArray(body?.items) ? body.items : [];
      const totalItems = Number(body?.totalItems);
      const totalPages = Number(body?.totalPages);
      if (!Number.isSafeInteger(totalItems) || !Number.isSafeInteger(totalPages) || totalPages < 0) {
        throw new Error(`${name} 分页元数据无效（items/totalItems/totalPages）`);
      }
      if (expectedTotal === null) expectedTotal = totalItems;
      else {
        const problem = checkPaginationComplete({ collection: name, rows: [], totalItems, firstTotalItems: expectedTotal });
        if (problem) throw new Error(problem);
      }
      collections[name].push(...items);
      if (page >= totalPages) break;
    }
    const problem = checkPaginationComplete({
      collection: name, rows: collections[name], totalItems: expectedTotal ?? -1, firstTotalItems: expectedTotal,
    });
    if (problem) throw new Error(problem);
  }

  const report = analyzeLegacyIds({ collections });
  /* 帖子重复组补关联计数：旧链接修复必须知道评论/通知/浏览/互动挂在哪一行。 */
  for (const group of report.groups) {
    if (group.collection !== "posts") continue;
    group.references = {};
    for (const [name, field] of [["comments", "postId"], ["notifications", "postId"], ["user_interactions", "postId"], ["post_views", "postId"]]) {
      const q = new URLSearchParams({
        page: "1",
        perPage: "1",
        fields: "id",
        filter: `${field} = "${group.legacyId.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`,
      });
      const res = await fetch(`${url}/api/collections/${name}/records?${q}`, {
        headers,
        signal: AbortSignal.timeout(15000),
      });
      if (!res.ok) { group.references[name] = null; continue; }
      const body = await res.json();
      group.references[name] = Number(body?.totalItems) || 0;
    }
  }

  if (values.json) console.log(JSON.stringify({ url, ...report }, null, 2));
  else console.log(formatLegacyReport(report));
  return report.groups.length ? 1 : 0;
}

main()
  .then((code) => { process.exitCode = code; })
  .catch((err) => {
    console.error("legacyId 诊断失败：" + (err?.message || err));
    process.exitCode = 2;
  });
