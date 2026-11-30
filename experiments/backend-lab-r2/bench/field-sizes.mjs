/**
 * 量化 PB 帖子/用户行各字段的 UTF-8 体积（用于字段投影取舍）。
 * 用法：node bench/field-sizes.mjs [--base http://127.0.0.1:18190] [--out file.json]
 */
import { writeFile } from "node:fs/promises";

const args = parseArgs(process.argv.slice(2));
const base = args.base ?? "http://127.0.0.1:18190";
const filter = 'status="published" && isAd=false';
const posts = await (await fetch(`${base}/api/collections/posts/records?${new URLSearchParams({ perPage: "20", filter, sort: "-pinned,-lastReplyTime" })}`)).json();
const ids = [...new Set(posts.items.map((x) => x.authorId).filter(Boolean))];
const users = await (await fetch(`${base}/api/collections/users/records?${new URLSearchParams({ perPage: "200", filter: `(${ids.map((i) => `id="${i}"`).join(" || ")})` })}`)).json();

function sizes(rows) {
  const total = new Map();
  for (const row of rows) {
    for (const [k, v] of Object.entries(row)) {
      const b = Buffer.byteLength(JSON.stringify({ [k]: v }), "utf8") - 2; // 去掉 {}
      total.set(k, (total.get(k) ?? 0) + Math.max(0, b));
    }
  }
  return [...total.entries()].sort((a, b) => b[1] - a[1]);
}

const out = {
  generatedAt: new Date().toISOString(),
  base,
  posts: { count: posts.items.length, bytes: Buffer.byteLength(JSON.stringify(posts.items)), fields: sizes(posts.items) },
  users: { count: users.items?.length ?? 0, bytes: Buffer.byteLength(JSON.stringify(users.items ?? [])), fields: sizes(users.items ?? []) },
};
console.log(JSON.stringify(out, null, 2));
if (args.out) await writeFile(args.out, JSON.stringify(out, null, 2));

function parseArgs(argv) {
  const res = {};
  for (let i = 0; i < argv.length; i++) if (argv[i].startsWith("--")) res[argv[i].slice(2)] = argv[i + 1] ?? true;
  return res;
}
