import { createHash } from "node:crypto";
import { lstatSync, realpathSync } from "node:fs";
import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { compareMedia } from "./media-plan.mjs";

function check(condition) {
  if (!condition) throw Error("图文快照不可用");
}
const hash = () => createHash("sha256");

// 仅读离线快照。不可用 immutable 直接读取活动库，否则可能遗漏尚在 WAL 的事务。
export function snapshot(file) {
  const path = resolve(file);
  const stat = lstatSync(path, { bigint: true });
  check(stat.isFile() && stat.size > 0 && stat.ino !== 0n);
  const real = realpathSync(path);
  for (const suffix of ["-wal", "-shm", "-journal"]) {
    check(!lstatSync(real + suffix, { throwIfNoEntry: false }));
  }
  return { path: real, identity: [stat.dev, stat.ino].join(":"), stamp: [stat.size, stat.mtimeNs, stat.ctimeNs].join(":") };
}

// entries 同时承载帖子、讨论和私信；通知由审核记录和已读位置派生。
// 旧快照可能尚未启用部分功能。只比较固定业务表，缺表与空表不能等同。
const communityTables = {
  members: "subject", entries: "id", reactions: "entry,actor,emoji",
  blocks: "actor,peer", reports: "id", decisions: "id",
  publication_reviews: "owner,id", publication_review_sources: "ticket",
  publication_grants: "ticket", publication_likes: "public_id,actor",
  publication_favorites: "sequence", publication_flags: "id",
  publication_notification_reads: "subject", publication_bucket: "destination", publication_cleanup: "key",
};

function communityInventory(db) {
  const digest = hash();
  const version = db.prepare("PRAGMA user_version").get().user_version;
  digest.update(JSON.stringify([version]));
  const exists = db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name=?");
  const columns = db.prepare("SELECT name,type,pk FROM pragma_table_info(?) ORDER BY cid");
  // 自增序号影响举报记录后续取号。即使删除过最后一行，也不能仅由当前最大 id 重建。
  if (exists.get("sqlite_sequence")) {
    for (const row of db.prepare("SELECT name,hex(seq) AS seq FROM sqlite_sequence ORDER BY name").iterate()) {
      digest.update(JSON.stringify(["sqlite_sequence", row]));
    }
  }
  let count = 0;
  for (const [table, order] of Object.entries(communityTables)) {
    if (!exists.get(table)) continue;
    const fields = columns.all(table);
    digest.update(JSON.stringify([table, fields]));
    // 逐行按主键比对，保留 NULL、空串、内嵌零字节和 64 位整数的区别。
    const projection = fields.map(({ name }) => {
      check(/^[a-zA-Z_][a-zA-Z_0-9]*$/.test(name));
      return `CASE WHEN "${name}" IS NOT NULL THEN hex("${name}") END AS "${name}"`;
    });
    const rows = db.prepare(`SELECT ${projection.join(",")} FROM ${table} ORDER BY ${order}`);
    for (const row of rows.iterate()) {
      digest.update(JSON.stringify(row));
      count++;
    }
  }
  return { count, digest: digest.digest("hex") };
}

// 单库恢复没有对照物，必须独立确认社区结构和授权关系。只接受已核对的业务表。
function checkCommunity(db) {
  check(db.prepare("PRAGMA user_version").get().user_version === 2);
  const tables = new Set(db.prepare("SELECT name FROM sqlite_schema WHERE type='table'").all().map(row => row.name));
  const required = ["members", "entries", "reactions", "blocks", "reports", "decisions",
    "publication_inbox", "publication_files", "publication_reviews", "publication_grants",
    "publication_review_sources", "publication_likes", "publication_notification_reads"];
  check(required.every(name => tables.has(name)));
  for (const name of tables) {
    check(required.includes(name) || Object.hasOwn(communityTables, name) || /^sqlite_(sequence|stat[14])$/.test(name));
  }
  check(!db.prepare(`SELECT 1 FROM publication_grants g
    LEFT JOIN publication_reviews r ON r.ticket=g.ticket
    LEFT JOIN publication_inbox p ON p.owner=g.owner AND p.id=g.id
    WHERE g.revoked=0 AND (r.ticket IS NULL OR p.id IS NULL OR r.state!='clear'
      OR r.owner!=g.owner OR r.id!=g.id OR r.fingerprint!=g.fingerprint
      OR p.fingerprint!=g.fingerprint OR p.status!='pending' OR r.updated!=p.updated
      OR r.nonce_hash!='' OR r.delivered!=p.images) LIMIT 1`).get());
  const storage = db.prepare("PRAGMA table_info(publication_files)").all().some(c => c.name === "remote_key");
  check(storage === tables.has("publication_bucket") && storage === tables.has("publication_cleanup"));
  if (storage) {
    const buckets = db.prepare("SELECT destination FROM publication_bucket LIMIT 2").all();
    check(buckets.length === 1 && !!buckets[0].destination);
    db.prepare("SELECT key,due,pending FROM publication_cleanup LIMIT 0");
  }
}

function inventory(path, strict = false) {
  const db = new DatabaseSync(pathToFileURL(path).href + "?immutable=1&mode=ro", { readOnly: true });
  try {
    db.exec("PRAGMA trusted_schema=OFF; PRAGMA query_only=ON");
    check(db.prepare("PRAGMA integrity_check(1)").get().integrity_check === "ok");
    check(!db.prepare("PRAGMA foreign_key_check").get());
    if (strict) checkCommunity(db);
    const rows = db.prepare("SELECT owner,id,updated,status,content,rights,images,cover,fingerprint " +
      "FROM publication_inbox ORDER BY owner,id");
    const storage = db.prepare("PRAGMA table_info(publication_files)").all().some(c => c.name === "remote_key");
    const parts = db.prepare("SELECT slot,mime,original" + (storage ? ",remote_key" : "") +
      " FROM publication_files WHERE owner=? AND id=? ORDER BY slot");
    const digest = hash();
    digest.update(JSON.stringify({ storage }));
    const media = [];
    let count = 0;
    for (const row of rows.iterate()) {
      const { owner, id, images, cover, status, content, rights, fingerprint } = row;
      check(status === "draft" ? !images && rights === null : status === "pending" && rights !== null);
      check(Number.isInteger(images) && images >= 0 && images <= 9);
      check(images ? Number.isInteger(cover) && cover >= 0 && cover < images : cover === null);
      // 按投稿时的顺序从原件重建指纹，避免两边同时损坏却因存储的指纹相同而放行。
      const submission = hash().update(JSON.stringify([JSON.parse(content), JSON.parse(rights), cover]));
      const key = hash().update(JSON.stringify([owner, id])).digest("hex");
      let next = 0;
      for (const { slot, mime, original, remote_key } of parts.iterate(owner, id)) {
        if (storage) digest.update(JSON.stringify([slot, remote_key]));
        check(slot === next++ && original.length > 0 && original.length <= 5 * 1024 ** 2);
        submission.update(JSON.stringify([mime, original.length])).update(original);
        media.push({ key: key + "/" + slot, bytes: original.length, sha256: hash().update(original).digest("hex") });
      }
      check(next === images && submission.digest("hex") === fingerprint);
      digest.update(JSON.stringify(row));
      count++;
    }
    check(db.prepare("SELECT count(*) n FROM publication_files").get().n === media.length);
    return { count, digest: digest.digest("hex"), media, community: communityInventory(db) };
  } finally { db.close(); }
}

export function inspectInternational(file) {
  try {
    const before = snapshot(file);
    const result = inventory(before.path, true);
    const after = snapshot(file);
    check(before.identity === after.identity && before.stamp === after.stamp);
    return { publications: result.count, attachments: result.media.length, communityRows: result.community.count };
  } catch {
    throw Error("国际社区快照不可用");
  }
}

function compareSnapshots(source, restored, requireMedia) {
  const a = snapshot(source), b = snapshot(restored);
  check(a.identity !== b.identity);
  const before = inventory(a.path), after = inventory(b.path);
  for (const file of [a, b]) {
    const latest = snapshot(file.path);
    check(latest.identity === file.identity && latest.stamp === file.stamp);
  }
  const files = compareMedia(before.media, after.media);
  const community = {
    ok: before.community.digest === after.community.digest,
    sourceCount: before.community.count, restoredCount: after.community.count,
  };
  return {
    ok: (files.ok || (!requireMedia && !files.sourceCount && !files.restoredCount)) &&
      before.digest === after.digest && community.ok,
    sourceCount: before.count, restoredCount: after.count, files, community,
  };
}

export function verifyRecovery(source, restored) {
  try {
    return compareSnapshots(source, restored, true);
  } catch {
    // 文件系统、SQLite 和 JSON 解析异常可能包含路径或正文片段。
    throw Error("图文快照不可用");
  }
}

// 社区双本对账允许双方均无图片。图文专项仍须至少一张成功匹配的图片。
export function verifyCommunityRecovery(source, restored) {
  try { return compareSnapshots(source, restored, false); }
  catch { throw Error("社区快照不可用"); }
}
