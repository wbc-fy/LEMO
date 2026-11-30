/**
 * 页面验收夹具：创建/删除一个带 2 张图 + 自定义头像的最新帖，用于检查封面/头像渲染。
 * 用法：node bench/page-fixture.mjs --create | --delete
 */
import { readFileSync } from "node:fs";

const args = process.argv.slice(2);
const mode = args[0];
const base = "http://127.0.0.1:18190";
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Z0Z8AAAAASUVORK5CYII=",
  "base64"
);
const auth = await fetch(`${base}/api/collections/_superusers/auth-with-password`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ identity: "lab@lemo.local", password: "labadmin12345" }),
});
const H = { authorization: (await auth.json()).token };

async function findPost() {
  const q = await fetch(`${base}/api/collections/posts/records?${new URLSearchParams({ filter: 'legacyId="p92000000000001"', perPage: "1" })}`, { headers: H });
  return q.ok ? (await q.json()).items?.[0] : null;
}
async function findUser() {
  const q = await fetch(`${base}/api/collections/users/records?${new URLSearchParams({ filter: 'handle="pageavatar"', perPage: "1" })}`, { headers: H });
  return q.ok ? (await q.json()).items?.[0] : null;
}

if (mode === "--delete") {
  const post = await findPost();
  if (post) await fetch(`${base}/api/collections/posts/records/${post.id}`, { method: "DELETE", headers: H });
  const user = await findUser();
  if (user) await fetch(`${base}/api/collections/users/records/${user.id}`, { method: "DELETE", headers: H });
  console.log("deleted");
  process.exit(0);
}

let user = await findUser();
if (!user) {
  const r = await fetch(`${base}/api/collections/users/records`, {
    method: "POST",
    headers: { ...H, "content-type": "application/json" },
    body: JSON.stringify({
      handle: "pageavatar", email: "pageavatar@lab.local", password: "labpass12345",
      passwordConfirm: "labpass12345", verified: true, name: "页面验收作者",
    }),
  });
  if (!r.ok) throw new Error(`user ${r.status}`);
  user = await r.json();
}
const av = new FormData();
av.append("avatar", new Blob([png], { type: "image/png" }), "avatar.png");
await fetch(`${base}/api/collections/users/records/${user.id}`, { method: "PATCH", headers: H, body: av });

let post = await findPost();
if (!post) {
  const fd = new FormData();
  const fields = {
    legacyId: "p92000000000001", board: "作品展示", kind: "gallery",
    title: "页面验收-多图与头像", authorId: user.id, authorName: "快照名", authorAvatar: "",
    time: "2026-11-29T12:00:00.000Z", lastReplyTime: "2026-11-29T12:00:00.000Z",
    status: "published", isAd: false, featured: false, excerpt: "页面验收多图",
    covers: JSON.stringify([{ emoji: "📷", gradient: ["#123", "#456"] }]),
    tags: JSON.stringify(["机甲"]),
  };
  for (const [k, v] of Object.entries(fields)) fd.append(k, String(v));
  fd.append("photo", new Blob([png], { type: "image/png" }), "a.png");
  fd.append("photo", new Blob([png], { type: "image/png" }), "b.png");
  const r = await fetch(`${base}/api/collections/posts/records`, { method: "POST", headers: H, body: fd });
  if (!r.ok) throw new Error(`post ${r.status} ${await r.text()}`);
  post = await r.json();
}
await fetch(`${base}/api/collections/posts/records/${post.id}`, {
  method: "PATCH", headers: { ...H, "content-type": "application/json" },
  body: JSON.stringify({ authorAvatar: { emoji: "📷", gradient: ["#111", "#333"] } }),
});
console.log(JSON.stringify({ postId: post.id, userId: user.id, legacyId: post.legacyId }));


