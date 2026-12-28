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
function snapshot(file) {
  const path = resolve(file);
  const stat = lstatSync(path, { bigint: true });
  check(stat.isFile() && stat.size > 0 && stat.ino !== 0n);
  const real = realpathSync(path);
  for (const suffix of ["-wal", "-shm", "-journal"]) {
    check(!lstatSync(real + suffix, { throwIfNoEntry: false }));
  }
  return { path: real, identity: [stat.dev, stat.ino].join(":"), stamp: [stat.size, stat.mtimeNs, stat.ctimeNs].join(":") };
}

function inventory(path) {
  const db = new DatabaseSync(pathToFileURL(path).href + "?immutable=1&mode=ro", { readOnly: true });
  try {
    db.exec("PRAGMA trusted_schema=OFF; PRAGMA query_only=ON");
    check(db.prepare("PRAGMA integrity_check(1)").get().integrity_check === "ok");
    check(!db.prepare("PRAGMA foreign_key_check").get());
    const rows = db.prepare("SELECT owner,id,updated,status,content,rights,images,cover,fingerprint " +
      "FROM publication_inbox ORDER BY owner,id");
    const parts = db.prepare("SELECT slot,mime,original FROM publication_files WHERE owner=? AND id=? ORDER BY slot");
    const digest = hash();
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
      for (const { slot, mime, original } of parts.iterate(owner, id)) {
        check(slot === next++ && original.length > 0 && original.length <= 5 * 1024 ** 2);
        submission.update(JSON.stringify([mime, original.length])).update(original);
        media.push({ key: key + "/" + slot, bytes: original.length, sha256: hash().update(original).digest("hex") });
      }
      check(next === images && submission.digest("hex") === fingerprint);
      digest.update(JSON.stringify(row));
      count++;
    }
    check(db.prepare("SELECT count(*) n FROM publication_files").get().n === media.length);
    return { count, digest: digest.digest("hex"), media };
  } finally { db.close(); }
}

export function verifyRecovery(source, restored) {
  const a = snapshot(source), b = snapshot(restored);
  check(a.identity !== b.identity);
  const before = inventory(a.path), after = inventory(b.path);
  for (const file of [a, b]) {
    const latest = snapshot(file.path);
    check(latest.identity === file.identity && latest.stamp === file.stamp);
  }
  const files = compareMedia(before.media, after.media);
  return { ok: files.ok && before.digest === after.digest, sourceCount: before.count, restoredCount: after.count, files };
}
