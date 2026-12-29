#!/usr/bin/env node
// 只盘点解压后的离线 PB 快照。不导出记录，也不作发布或授权决定。
import { existsSync, lstatSync, realpathSync, openSync, closeSync, readSync } from "node:fs";
import { createHash } from "node:crypto";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { commentKind } from "./lib/comment-integrity-core.mjs";

function component(value) {
  return typeof value === "string" && /^[a-zA-Z0-9_][a-zA-Z0-9_.-]*$/.test(value) &&
    !value.endsWith(".") && !/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(value);
}

export function checkImage(root, collection, id, file, digest) {
  if (![collection, id, file].every(component)) return "unsafePath";
  let path = root;
  for (const part of ["storage", collection, id, file]) {
    path = join(path, part);
    const stat = lstatSync(path, { throwIfNoEntry: false });
    if (!stat) return "missingImage";
    if (stat.isSymbolicLink()) return "unsafePath";
    if (path !== join(root, "storage", collection, id, file)) {
      if (!stat.isDirectory()) return "unsafePath";
    } else if (!stat.isFile() || !stat.size) return "invalidImageFile";
    else if (digest && stat.nlink > 1) return "linkedImage";
  }
  if (digest) {
    const hash = createHash("sha256");
    const fd = openSync(path, "r");
    try {
      const buf = Buffer.allocUnsafe(65536);
      let n;
      while ((n = readSync(fd, buf)) > 0) hash.update(buf.subarray(0, n));
    } finally { closeSync(fd); }
    digest.update(JSON.stringify([id, file, hash.digest("hex")]));
  }
}

export function array(text, single = false) {
  if (text == null || text === "") return [];
  if (single && !text.trimStart().startsWith("[")) return [text];
  try {
    const data = JSON.parse(text);
    if (data === null) return [];
    if (Array.isArray(data)) return data;
  } catch { /* 畸形数据只计数，不打印原文。 */ }
  return null;
}

function audit(db, root, revision, compare) {
  db.exec("PRAGMA query_only=ON; PRAGMA trusted_schema=OFF; BEGIN");
  if (db.prepare("PRAGMA integrity_check").get().integrity_check !== "ok") throw Error();
  const tables = new Set(db.prepare("SELECT name FROM sqlite_schema WHERE type='table'").all().map(t => t.name));
  for (const name of ["posts", "comments", "users", "_collections"]) if (!tables.has(name)) throw Error();
  const { id: collection } = db.prepare("SELECT id FROM _collections WHERE name='posts'").get();
  if (!component(collection)) throw Error();
  const issues = {};
  const flag = code => { issues[code] = (issues[code] ?? 0) + 1; };
  const status = { draft: 0, pending: 0, published: 0, removed: 0, unknown: 0 };
  const posts = new Map();
  const authors = new Set();
  // 仅作为复核线索。旧站批量演示帖与初始迁移的样例都不允许自动删除或跨库归并。
  const sampleHints = { castPair: 0, initialKey: 0 };
  const cast = db.prepare("SELECT 1 FROM users WHERE id=? AND handle GLOB 'castseed[0-9][0-9]'");
  let images = 0;
  const media = compare && createHash("sha256");
  for (const row of db.prepare("SELECT id,legacyId,authorId,status,CAST(photo AS TEXT) photo,CAST(covers AS TEXT) covers FROM posts ORDER BY id").iterate()) {
    if (Object.hasOwn(status, row.status) && row.status !== "unknown") status[row.status]++;
    else { status.unknown++; flag("unknownStatus"); }
    if (!row.legacyId?.trim()) flag("missingPostKey");
    if (posts.has(row.legacyId)) flag("duplicatePostKey");
    posts.set(row.legacyId, posts.has(row.legacyId) ? null : row.id);
    authors.add(row.authorId);
    if (/^seedcast-\d{3}$/.test(row.legacyId) && cast.get(row.authorId)) sampleHints.castPair++;
    if (/^(?:p(?:[1-9]|10)|ad[12])$/.test(row.legacyId)) sampleHints.initialKey++;
    const files = array(row.photo, true);
    if (!files) { flag("invalidPhotoList"); continue; }
    if (files.length > 9 || new Set(files).size !== files.length) flag("invalidPhotoList");
    for (const file of files) {
      images++;
      const problem = checkImage(root, collection, row.id, file, media);
      if (problem) flag(problem);
    }
    const covers = array(row.covers);
    if (!covers) flag("invalidCovers");
    else if (covers[0]?.photo && !files.includes(covers[0].photo)) flag("staleCover");
  }

  const comments = new Map();
  let count = 0;
  // 目标筛选前检查全表编号，楼层仍然只在当前帖内解析。
  const rows = db.prepare("SELECT legacyId,postId,postRecord,targetType,parentId,authorId," +
    "count(*) OVER (PARTITION BY legacyId) AS keyCount FROM comments");
  for (const c of rows.iterate()) {
    if (commentKind(c) !== "post") continue;
    count++;
    authors.add(c.authorId);
    if (!posts.has(c.postId)) flag("missingPost");
    else if (!posts.get(c.postId)) flag("ambiguousPost");
    else if (posts.get(c.postId) !== c.postRecord) flag("wrongPostReference");
    if (!comments.has(c.postId)) comments.set(c.postId, new Map());
    const thread = comments.get(c.postId);
    if (!c.legacyId?.trim() || c.keyCount !== 1) flag("invalidCommentKey");
    thread.set(c.legacyId, thread.has(c.legacyId) ? null : c);
  }
  for (const thread of comments.values()) for (const c of thread.values()) {
    if (!c?.parentId) continue;
    const parent = thread.get(c.parentId);
    if (!parent || parent.parentId) flag("invalidParent");
  }

  const user = db.prepare("SELECT 1 FROM users WHERE id=?");
  const consent = tables.has("lemo_community_consent") && db.prepare(
    "SELECT subject,revision,revoked,accepted FROM lemo_community_consent WHERE owner=?");
  const mappings = { missingUser: 0, unmapped: 0, invalid: 0, revoked: 0, unverified: 0, outdated: 0, matching: 0 };
  if (consent) {
    for (const key of ["owner","subject"]) {
      if (db.prepare("SELECT 1 FROM lemo_community_consent GROUP BY " + key + " HAVING count(*)>1 LIMIT 1").get())
        flag("ambiguousMapping");
    }
    if (db.prepare("SELECT 1 FROM lemo_community_consent c LEFT JOIN users u ON u.id=c.owner WHERE u.id IS NULL LIMIT 1").get())
      flag("orphanMapping");
  }
  for (const id of authors) {
    if (!id || !user.get(id)) { mappings.missingUser++; continue; }
    const c = consent && consent.get(id);
    if (!c) mappings.unmapped++;
    else if (c.revoked !== 0) mappings.revoked++;
    else if (!/^[a-zA-Z0-9]{32}$/.test(c.subject) || !(c.accepted > 0)) mappings.invalid++;
    else if (!revision) mappings.unverified++;
    else if (c.revision !== revision) mappings.outdated++;
    else mappings.matching++;
  }
  if (authors.size !== mappings.matching) flag("authorReviewRequired");
  const report = { status, sampleHints, images, postComments: count, authors: authors.size, consentTable: !!consent, mappings, issues };
  if (!compare) return { report };
  // 只用于同一版本的恢复演练。指纹不落盘、不输出，避免给报告附带用户数据。
  function fingerprint(sql) {
    const hash = createHash("sha256");
    const query = db.prepare(sql);
    query.setReadBigInts(true);
    for (const row of query.iterate()) {
      hash.update(JSON.stringify(row, (_, v) => typeof v === "bigint" ? { integer: String(v) } : v));
    }
    return hash.digest("hex");
  }
  return { report, hashes: {
    posts: fingerprint("SELECT * FROM posts ORDER BY id"),
    comments: fingerprint("SELECT * FROM comments WHERE coalesce(targetType,'') IN ('','post') ORDER BY postId,legacyId"),
    images: media.digest("hex"),
    mappings: consent ? fingerprint("SELECT owner,subject,revision,accepted,revoked FROM lemo_community_consent ORDER BY owner") : null,
  } };
}

function inspect(root, revision, compare) {
  return withSnapshot(root, revision, compare, (_, result) => result);
}

// 同一只读事务内复用盘点结果，回调结束即关闭快照。
export function withSnapshot(root, revision, compare, consume) {
  const file = join(root, "data.db");
  if (!lstatSync(file).isFile() || ["-wal", "-shm", "-journal"].some(s => existsSync(file + s))) throw Error();
  const db = new DatabaseSync(file, { readOnly: true });
  let result;
  try { result = consume(db, audit(db, root, revision, compare)); }
  finally { if (!(result instanceof Promise)) db.close(); }
  return result instanceof Promise ? result.finally(() => db.close()) : result;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try {
    const { values } = parseArgs({ options: { snapshot: { type: "string" }, restored: { type: "string" }, revision: { type: "string" } } });
    if (!values.snapshot || values.restored === "" || (values.revision !== undefined && !/^[a-f0-9]{64}$/.test(values.revision))) throw Error();
    const root = realpathSync(resolve(values.snapshot));
    const { report, hashes } = inspect(root, values.revision, !!values.restored);
    if (values.restored) {
      const copy = realpathSync(resolve(values.restored));
      const a = lstatSync(join(root, "data.db"), { bigint: true });
      const b = lstatSync(join(copy, "data.db"), { bigint: true });
      if (a.dev === b.dev && a.ino === b.ino) throw Error();
      const restored = inspect(copy, values.revision, true);
      report.restored = restored.report;
      report.changed = Object.keys(hashes).filter(k => hashes[k] !== restored.hashes[k]);
    }
    console.log(JSON.stringify(report));
    process.exitCode = Object.keys(report.issues).length || report.changed?.length ||
      Object.keys(report.restored?.issues ?? {}).length ? 1 : 0;
  } catch {
    console.error("无法盘点。请核对离线副本 --snapshot、独立恢复件 --restored 和可选的 --revision。");
    process.exitCode = 2;
  }
}
