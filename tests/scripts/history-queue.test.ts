// @vitest-environment node
import sharp from "sharp";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { linkSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { afterEach, expect, it } from "vitest";
import { rehearseHistory } from "../../scripts/lib/history-queue.mjs";
import { submissionDigest } from "../../international/archive/publications.mjs";

const revision = "a".repeat(64);
const subject = "b".repeat(32);
const rights = { version: 1, origin: "own", grant: "view", agree: true, source: "" };
const grants = [{ record: "record1", rights }];
const photo = (background: string) => sharp({ create: { width: 8, height: 8, channels: 3, background } }).jpeg().toBuffer();
const first = await photo("#ff0000");
const second = await photo("#1100ff");
const digest = submissionDigest({ title: "合成", excerpt: "内容", board: "广场", tags: ["模型"],
  siteTags: ["乐模 型号/kit"], kitId: "kit", cover: { gradient: ["#112233", "#445566"] } }, rights, 1, true);
for (const bytes of [first, second]) digest.add("image/jpeg", bytes);
const receipt = { collection: "posts1", record: "record1", legacyId: "legacy1", owner: "owner1", subject,
  accepted: 100, revision, fingerprint: digest.finish(), expires: Date.now() + 3600000,
  allowed: true, revoked: false, eligible: true, paused: false };
const approve = () => receipt;
const roots: string[] = [];
afterEach(() => {
  while (roots.length) rmSync(roots.pop()!, { recursive: true, force: true });
});

function sample(extra = "") {
  const root = mkdtempSync(join(tmpdir(), "lemo-synthetic-"));
  roots.push(root);
  const folder = join(root, "storage", "posts1", "record1");
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "a.jpg"), first);
  writeFileSync(join(folder, "b.jpg"), second);
  const db = new DatabaseSync(join(root, "data.db"));
  try {
    db.exec(`
      CREATE TABLE _collections(id,name);
      INSERT INTO _collections VALUES('posts1','posts');
      CREATE TABLE users(id,handle);
      INSERT INTO users VALUES('owner1','ordinary');
      CREATE TABLE lemo_community_consent(owner,subject,revision,accepted,revoked);
      INSERT INTO lemo_community_consent VALUES('owner1','${subject}','${revision}',100,0);
      CREATE TABLE comments(legacyId,postId,postRecord,targetType,parentId,authorId);
      INSERT INTO comments VALUES('comment','missing','gone','post','','owner1');
      CREATE TABLE posts(id,legacyId,authorId,status,photo,covers,title,excerpt,board,tags,kitId,isAd);
      INSERT INTO posts VALUES('record1','legacy1','owner1','published',CAST('["a.jpg","b.jpg"]' AS BLOB),
        '[{"photo":"b.jpg","gradient":["#112233","#445566"]}]','合成','内容','广场','["乐模 型号/kit","模型","乐模 型号/kit"]','kit',0);
      INSERT INTO posts VALUES('record2','legacy2','owner1','published','','[]','无许可','','广场','[]','',0);
      ${extra}`);
  } finally { db.close(); }
  return root;
}

it("按独立许可绑定原图顺序、第二张封面和作者，重投不重复，孤评和未授权稿不搬运", async () => {
  const root = sample();
  const original = readFileSync(join(root, "data.db"));
  for (let i = 0; i < 2; i++) {
    expect(await rehearseHistory(root, revision, grants, approve)).toEqual({
      pending: 1, images: 2, authors: 1, skipped: { ads: 0, outside: 0, unlicensed: 1 }, orphanComments: 1,
    });
  }
  expect(readFileSync(join(root, "data.db"))).toEqual(original);
  expect(readdirSync(root).sort()).toEqual(["data.db", "storage"]);
});

it.each([
  "DELETE FROM lemo_community_consent",
  "UPDATE lemo_community_consent SET revoked=1",
  "UPDATE lemo_community_consent SET accepted=0",
  "UPDATE lemo_community_consent SET revision='old'",
  "INSERT INTO lemo_community_consent SELECT * FROM lemo_community_consent",
  "UPDATE lemo_community_consent SET subject='" + "c".repeat(32) + "'",
  "UPDATE posts SET legacyId='legacy1'",
  "UPDATE posts SET status='removed'",
  "UPDATE posts SET status='draft'",
  "UPDATE posts SET title='变更'",
  "UPDATE posts SET covers='[]'",
  "UPDATE posts SET photo='[\"../a.jpg\"]'",
])("原始记录或授权不符即拒绝 %s", async sql => {
  await expect(rehearseHistory(sample(sql), revision, grants, approve)).rejects.toThrow("已回滚");
});

it("缺许可、无权、过期、暂停、跨记录或重复映射均拒绝", async () => {
  const root = sample();
  for (const change of [{ revoked: true }, { expires: 0 }, { paused: true }, { allowed: false },
    { eligible: false }, { accepted: 101 }, { record: "record2" }, { owner: "owner2" }]) {
    await expect(rehearseHistory(root, revision, grants, () => ({ ...receipt, ...change }))).rejects.toThrow("已回滚");
  }
  await expect(rehearseHistory(root, revision, grants, () => null)).rejects.toThrow("已回滚");
  await expect(rehearseHistory(root, revision, [...grants, ...grants], approve)).rejects.toThrow("已回滚");
});

it("原件替换、硬链接、格式不符均不能入队", async () => {
  const root = sample();
  const photo = join(root, "storage", "posts1", "record1", "a.jpg");
  for (const bytes of [second, Buffer.from("bad")]) {
    writeFileSync(photo, bytes);
    await expect(rehearseHistory(root, revision, grants, approve)).rejects.toThrow("已回滚");
  }
  writeFileSync(photo, first);
  linkSync(photo, join(root, "alias"));
  await expect(rehearseHistory(root, revision, grants, approve)).rejects.toThrow("已回滚");
});

it("第一张图片预览解码后撤权销毁整批，下次演练从空库开始", async () => {
  const root = sample();
  let calls = 0;
  await expect(rehearseHistory(root, revision, grants, () =>
    ({ ...receipt, revoked: ++calls >= 4 }))).rejects.toThrow("已回滚");
  expect(calls).toBe(4);
  expect((await rehearseHistory(root, revision, grants, approve)).pending).toBe(1);
});

it("两位作者独立许可，最后一轮撤销任一许可则整批回滚", async () => {
  const secondSubject = "d".repeat(32);
  const root = sample(`
    INSERT INTO users VALUES('owner2','ordinary2');
    INSERT INTO lemo_community_consent VALUES('owner2','${secondSubject}','${revision}',105,0);
    UPDATE posts SET authorId='owner2' WHERE id='record2';`);
  const secondGrant = { ...receipt, subject: secondSubject, record: "record2", owner: "owner2",
    accepted: 105, legacyId: "legacy2", fingerprint: submissionDigest({
      title: "无许可", excerpt: "", board: "广场", tags: [],
    }, rights, null, true).finish() };
  const batch = [...grants, { record: "record2", rights }];
  const check = ({ record }: { record: string }) => record === "record1" ? receipt : secondGrant;
  expect(await rehearseHistory(root, revision, batch, check)).toEqual({
    pending: 2, images: 2, authors: 2, skipped: { ads: 0, outside: 0, unlicensed: 0 }, orphanComments: 1,
  });
  let calls = 0;
  await expect(rehearseHistory(root, revision, batch, (binding: { record: string }) => ({
    ...check(binding), revoked: ++calls === 14,
  }))).rejects.toThrow("已回滚");
  expect(calls).toBe(14);
});

it("同一作者多篇按稿件对账，广告、其他版块与未许可分别计数", async () => {
  const root = sample(`
    INSERT INTO posts VALUES('ad','ad','owner1','published','','[]','广告','','广场','[]','',1);
    INSERT INTO posts VALUES('out','out','owner1','published','','[]','其他','','其他','[]','',0);
    INSERT INTO posts VALUES('no','no','owner1','published','','[]','未选','','广场','[]','',0);`);
  const other = { ...receipt, record: "record2", legacyId: "legacy2", fingerprint: submissionDigest({
    title: "无许可", excerpt: "", board: "广场", tags: [],
  }, rights, null, true).finish() };
  const batch = [...grants, { record: "record2", rights }];
  const check = ({ record }: { record: string }) => record === "record1" ? receipt : other;
  expect(await rehearseHistory(root, revision, batch, check)).toEqual({
    pending: 2, images: 2, authors: 1, skipped: { ads: 1, outside: 1, unlicensed: 1 }, orphanComments: 1,
  });
});
