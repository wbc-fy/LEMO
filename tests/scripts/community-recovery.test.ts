import { copyFileSync, readdirSync, statSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, it } from "vitest";
import { communityStore } from "../../international/archive/store.mjs";
import { publications } from "../../international/archive/publications.mjs";
import { inspectInternational, verifyRecovery } from "../../scripts/lib/publication-recovery.mjs";

function fixture(run: (source: string, copy: string) => void) {
  const dir = mkdtempSync(join(tmpdir(), "offline-private-"));
  const source = join(dir, "source.db"), copy = join(dir, "copy.db");
  try {
    communityStore(source).close();
    const db = new DatabaseSync(source);
    try {
      db.exec("INSERT INTO members VALUES ('privateAlice'),('privateBob')");
      publications(db)({ subject: "privateAlice", paused: false }, {
        metadata: {
          action: "submit", id: "intl_post_privateId", coverIndex: 0,
          post: { title: "privateTitle", excerpt: "privateText", board: "广场", tags: [] },
          rights: { version: 1, origin: "own", agree: true, source: "", grant: "view" },
        },
        files: [{ mime: "image/gif", bytes: Buffer.from("R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==", "base64") }],
      });
      // 基线尚无收藏表，集成后直接使用社区库创建的表。
      db.exec(`
        INSERT INTO publication_reviews SELECT owner,id,updated,fingerprint,'privateTicket','',1,'clear',1,'[]'
          FROM publication_inbox;
        INSERT INTO publication_grants SELECT ticket,owner,id,fingerprint,'privatePublic',1,0 FROM publication_reviews;
        CREATE TABLE IF NOT EXISTS publication_favorites (
          sequence INTEGER PRIMARY KEY, public_id TEXT NOT NULL REFERENCES publication_grants(public_id) ON DELETE CASCADE,
          actor TEXT NOT NULL REFERENCES members(subject), UNIQUE(public_id,actor)
        ) STRICT;
        CREATE TABLE IF NOT EXISTS publication_flags (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          public_id TEXT NOT NULL REFERENCES publication_grants(public_id) ON DELETE CASCADE,
          reporter TEXT NOT NULL REFERENCES members(subject),
          created INTEGER NOT NULL, body TEXT NOT NULL,
          resolved INTEGER NOT NULL DEFAULT 0 CHECK(resolved IN (0,1)), UNIQUE(public_id,reporter)
        ) STRICT;
        INSERT INTO publication_flags VALUES (1,'privatePublic','privateBob',1,'privateReason',0);
        INSERT INTO publication_favorites VALUES (1,'privatePublic','privateBob');
        INSERT INTO publication_likes VALUES ('privatePublic','privateBob');
        INSERT INTO entries(id,kind,author,created,body,target_kind,target_id,status)
          VALUES (1,'comment','privateBob',1,'privateReply','post','@privatePublic','published');
        INSERT INTO entries(id,kind,author,created,body,recipient,status)
          VALUES (2,'message','privateAlice',2,'privateMail','privateBob','published');
        INSERT INTO reactions VALUES (1,'privateAlice','like');
        INSERT INTO decisions VALUES (1,'privateAlice','publish','comment',1,3);
        INSERT INTO publication_notification_reads VALUES ('privateAlice',1);
      `);
    } finally { db.close(); }
    copyFileSync(source, copy);
    run(source, copy);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

function edit(path: string, sql: string) {
  const db = new DatabaseSync(path);
  try { db.exec(sql); } finally { db.close(); }
}

it("独立社区副本按业务主键核对，不改写文件或输出记录和摘要", () => fixture((source, copy) => {
  edit(copy, "UPDATE members SET rowid=-rowid; VACUUM");
  const state = () => [source, copy].map(path => [readFileSync(path), statSync(path).mtimeMs, readdirSync(join(path, ".."))]);
  const bytes = state();
  const report = verifyRecovery(source, copy);
  expect(report).toMatchObject({ ok: true, community: { ok: true, sourceCount: 12, restoredCount: 12 } });
  expect(JSON.stringify(report)).not.toMatch(/private|[a-f0-9]{64}/i);
  expect(state()).toEqual(bytes);
}));

it.each([
  ["讨论", "UPDATE entries SET body='privateOther' WHERE kind='comment'"],
  ["私信", "UPDATE entries SET body='privateFail' WHERE kind='message'"],
  ["私信已读", "UPDATE entries SET mail_read=1 WHERE kind='message'"],
  ["收藏", "DELETE FROM publication_favorites"],
  ["收藏顺序", "UPDATE publication_favorites SET sequence=7"],
  ["举报内容", "UPDATE publication_flags SET body='privateChanged'"],
  ["举报人", "UPDATE publication_flags SET reporter='privateAlice'"],
  ["举报处理", "UPDATE publication_flags SET resolved=1"],
  ["举报序号", "UPDATE sqlite_sequence SET seq=5 WHERE name='publication_flags'"],
  ["举报缺失", "DROP TABLE publication_flags"],
  ["点赞归属", "UPDATE publication_likes SET actor='privateAlice'"],
  ["展示授权", "UPDATE publication_grants SET revoked=1"],
  ["评论互动", "DELETE FROM reactions"],
  ["通知事件", "DELETE FROM decisions"],
  ["通知已读位置", "UPDATE publication_notification_reads SET through=2"],
  ["多余用户", "INSERT INTO members VALUES ('privateExtra')"],
  ["空表缺失", "DROP TABLE blocks"],
])("媒体仍一致时也拒绝%s差异", (_, sql) => fixture((source, copy) => {
  edit(copy, sql);
  const report = verifyRecovery(source, copy);
  expect(report).toMatchObject({ ok: false, files: { ok: true }, community: { ok: false } });
  expect(JSON.stringify(report)).not.toMatch(/private|[a-f0-9]{64}/i);
}));

it("两边都缺少后来引入的收藏表仍能核对，其余表仍受检查", () => fixture((source, copy) => {
  for (const path of [source, copy]) edit(path, "DROP TABLE publication_favorites; DROP TABLE publication_flags");
  expect(verifyRecovery(source, copy).ok).toBe(true);
  edit(copy, "UPDATE entries SET hidden_recipient=1 WHERE kind='message'");
  expect(verifyRecovery(source, copy).ok).toBe(false);
}));

it("拒绝外键破坏、残留日志和损坏快照，异常不回显路径或内容", () => fixture((source, copy) => {
  edit(copy, "PRAGMA foreign_keys=OFF; DELETE FROM members WHERE subject='privateBob'");
  expect(() => verifyRecovery(source, copy)).toThrow(/^图文快照不可用$/);
  copyFileSync(source, copy);
  writeFileSync(copy + "-wal", "privateLog");
  expect(() => verifyRecovery(source, copy)).toThrow(/^图文快照不可用$/);
  writeFileSync(source, "privateCorruption");
  rmSync(copy + "-wal");
  expect(() => verifyRecovery(source, copy)).toThrow(/^图文快照不可用$/);
}));

it("仅有一份归档时也核验生效中的展示授权与审核指纹", () => fixture((source, copy) => {
  expect(inspectInternational(source).attachments).toBe(1);
  edit(copy, "UPDATE publication_grants SET fingerprint='stale'");
  expect(() => inspectInternational(copy)).toThrow(/国际社区快照不可用/);
}));

it.each([
  "UPDATE publication_files SET remote_key='changed'",
  "UPDATE publication_bucket SET destination='changed'",
  "UPDATE publication_cleanup SET pending=NULL",
  "DELETE FROM publication_cleanup",
])("私有副本登记差异不能被相同的内嵌图片掩盖 %s", sql => fixture((source, copy) => {
  for (const path of [source, copy]) edit(path, `
    ALTER TABLE publication_files ADD COLUMN remote_key TEXT;
    CREATE TABLE publication_bucket (destination TEXT NOT NULL PRIMARY KEY) STRICT;
    CREATE TABLE publication_cleanup (key TEXT PRIMARY KEY, due INTEGER NOT NULL, pending TEXT) STRICT;
    INSERT INTO publication_bucket VALUES ('sample');
    INSERT INTO publication_cleanup VALUES ('unused',1,'reserved');
  `);
  expect(verifyRecovery(source, copy).ok).toBe(true);
  edit(copy, sql);
  expect(verifyRecovery(source, copy).ok).toBe(false);
}));
