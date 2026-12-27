import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import { startPocketBase } from "./instance.mjs";

test("全站用户搜索按公开资料匹配，认证和屏蔽即时生效", async t => {
  const { api, superuser: admin, logs } = await startPocketBase(t);
  const password = randomBytes(18).toString("hex");
  const create = (handle, name, extra = {}) => admin.create("users", {
    handle, name, password, passwordConfirm: password, verified: true, ...extra,
  });
  const search = async (keyword, client = api, opts = {}) => {
    const result = await client.request("POST", "/api/lemo/users/query", { keyword, ...opts });
    assert.equal(result.status, 200, JSON.stringify(result.body));
    return result.body;
  };
  const exact = await create("finder_exact", "拼装", { email: "finder@example.invalid", emailVisibility: true });
  const artist = await create("finder_artist", "拼装达人");
  const other = await create("finder_other", "热爱拼装");
  const banned = await create("finder_banned", "拼装暂停");
  await admin.update("users", banned.id, { isBanned: true, bannedUntil: "2099-01-01 00:00:00.000Z" });
  const grant = await admin.create("designer_grants", { owner: artist.id, code: "certified", issuer: "integration" });
  assert.deepEqual((await search(" ")).users, []);
  assert.deepEqual((await search("%")).users, []);
  assert.deepEqual((await search("finder@example.invalid")).users, []);
  const result = await search("拼装");
  assert.equal(result.totalItems, 3);
  assert.deepEqual(result.users.map(u => u.id), [exact.id, artist.id, other.id]);
  assert.equal(result.users[1].worksCount, 0);
  assert.equal(result.users[1].certified, true);
  assert.deepEqual(result.users[1].works, []);
  assert.equal(result.users[0].certified, false);
  for (const key of ["email", "emailVisibility", "phone", "isAdmin", "isBanned", "verified"]) {
    assert.equal(key in result.users[0].user, false, key);
  }
  assert.equal((await search("拼装", api, { page: 2, perPage: 1 })).users[0].id, artist.id);
  assert.equal((await search("FINDER_EXACT")).users[0].id, exact.id);
  await admin.update("designer_grants", grant.id, { ended: new Date().toISOString() });
  assert.equal((await search("达人")).users[0].certified, false);

  // 使用真实的 PB 文件字段，只统计已发布改件。同一作者最多显示三件。
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aS5sAAAAASUVORK5CYII=", "base64");
  for (let i = 0; i < 5; i++) {
    const form = new FormData();
    const fields = {
      legacyId: "search_part_" + i, authorId: artist.id, title: "测试作品" + i,
      category: "高达/机甲", license: "online", status: i === 4 ? "draft" : "published",
    };
    for (const [key, value] of Object.entries(fields)) form.set(key, value);
    form.append("effectPhotos", new Blob([png], { type: "image/png" }), "search.png");
    await admin.create("mod_parts", form);
  }
  const author = (await search("达人")).users[0];
  assert.equal(author.worksCount, 4);
  assert.equal((await search("拼装", api, { sort: "latest" })).users[0].id, artist.id);
  assert.equal((await search("拼装", api, { sort: "works" })).users[0].id, artist.id);
  assert.equal(author.works.length, 3, logs().split("\n").filter(line => line.includes("[users]")).join("\n"));
  for (const work of author.works) {
    assert.equal(work.authorId, artist.id);
    assert.equal(work.status, "published");
    assert.notEqual(work.title, "测试作品4");
    assert.equal("glbKey" in work, false);
  }

  const viewer = await api.signIn("users", "finder@example.invalid", password);
  await admin.create("user_blocks", { blockerId: exact.id, blockedId: artist.id });
  await admin.create("user_blocks", { blockerId: other.id, blockedId: exact.id });
  const visible = await search("拼装", viewer);
  assert.equal(visible.totalItems, 1);
  assert.deepEqual(visible.users.map(u => u.id), [exact.id]);
});
