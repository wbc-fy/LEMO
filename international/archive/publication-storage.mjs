import { createHash, randomBytes } from "node:crypto";
import { Failure, requireValue } from "./protocol.mjs";

const hash = bytes => createHash("sha256").update(bytes).digest("hex");
const unavailable = "原件存储暂时不可用，请稍后重试";

// SQLite 保留完整原件及审核指纹。只为启用后新收的图片登记私有副本。
// 上传前登记过期时间，整单通过后在收稿事务内转正。中断、撤稿后仍有清理依据。
export function checkStorage(db, remote) {
  const enabled = db.prepare("PRAGMA table_info(publication_files)").all().some(c => c.name === "remote_key");
  const bound = !!db.prepare("SELECT 1 FROM sqlite_schema WHERE name='publication_bucket'").get();
  if (enabled !== bound) throw Error("私有存储结构不完整");
  if (!remote) {
    if (enabled) throw Error("此社区需要原有私有存储配置");
    return false;
  }
  if (enabled) {
    const buckets = db.prepare("SELECT destination FROM publication_bucket LIMIT 2").all();
    if (buckets.length !== 1 || buckets[0].destination !== remote.destination) throw Error("私有存储目标不一致");
    db.prepare("SELECT key,due,pending FROM publication_cleanup LIMIT 0");
  }
  return enabled;
}

export function publicationStorage(db, remote) {
  const enabled = checkStorage(db, remote);
  if (!remote) return;
  if (!enabled) {
    db.exec(`ALTER TABLE publication_files ADD COLUMN remote_key TEXT;
      CREATE UNIQUE INDEX publication_remote_key ON publication_files(remote_key) WHERE remote_key IS NOT NULL;
      CREATE TABLE publication_bucket (destination TEXT NOT NULL PRIMARY KEY) STRICT;
      CREATE TABLE publication_cleanup (key TEXT PRIMARY KEY, due INTEGER NOT NULL, pending TEXT) STRICT;
      CREATE INDEX publication_cleanup_due ON publication_cleanup(due);
      CREATE INDEX publication_pending ON publication_cleanup(pending) WHERE pending IS NOT NULL;
      CREATE TRIGGER publication_require_object BEFORE INSERT ON publication_files WHEN NEW.remote_key IS NULL BEGIN
        SELECT RAISE(ABORT,'缺少私有原件副本');
      END;
      CREATE TRIGGER publication_object_remove AFTER DELETE ON publication_files WHEN OLD.remote_key IS NOT NULL BEGIN
        INSERT INTO publication_cleanup(key,due) VALUES(OLD.remote_key,0);
      END;`);
    db.prepare("INSERT INTO publication_bucket VALUES(?)").run(remote.destination);
  }
  // 每个待提交对象本身就是一次性凭据。撤稿时即使当前没有稿件，也必须作废所有在途凭据。
  const identity = (owner, id) => hash(JSON.stringify([owner, id]));
  const invalidate = db.prepare("UPDATE publication_cleanup SET pending=NULL WHERE pending=?");
  const reserve = db.prepare("INSERT INTO publication_cleanup VALUES(?,?,?)");
  const attach = db.prepare("DELETE FROM publication_cleanup WHERE key=? AND due=? AND pending=?");
  const discard = db.prepare("DELETE FROM publication_cleanup WHERE key=?");
  let busy = false, closed = false;
  async function clean() {
    if (busy || closed) return;
    busy = true;
    try {
      const rows = db.prepare("SELECT key FROM publication_cleanup WHERE due<=? AND NOT EXISTS " +
        "(SELECT 1 FROM publication_files WHERE remote_key=publication_cleanup.key) ORDER BY due LIMIT 20").all(Date.now());
      for (const { key } of rows) {
        if (closed) break;
        try {
          await remote.remove(key);
          if (!closed) discard.run(key);
        } catch {
          if (!closed) {
            db.prepare("UPDATE publication_cleanup SET due=? WHERE key=?").run(Date.now() + 300000, key);
          }
        }
      }
    } finally { busy = false; }
  }

  async function read(key, original, request) {
    try {
      request?.ensure();
      const bytes = await remote.get(key, { size: original.length, sha256: hash(original) }, request?.signal);
      request?.ensure();
      if (Buffer.from(original.buffer, original.byteOffset, original.byteLength).equals(bytes)) return bytes;
    } catch { /* 对外统一拒绝 */ }
    throw new Failure(503, unavailable);
  }

  function stage(owner, id, files, fingerprint, previous, request) {
    const pending = identity(owner, id);
    const deadline = Date.now() + 3600000;
    const jobs = files.map(({ bytes }) => {
      const key = "private/intl-photo/" + randomBytes(32).toString("hex");
      reserve.run(key, deadline, pending);
      return { key, bytes };
    });
    return async commit => {
      try {
        for (const { key, bytes } of jobs) {
          // 超时可能已经写入。重试仍须条件写，并逐字节验读，绝不覆盖。
          request?.ensure();
          try { await remote.put(key, bytes, request?.signal); }
          catch (error) {
            if (error.code === "EXISTS") {
              discard.run(key);
              throw error;
            }
            request?.ensure();
            try { await remote.put(key, bytes, request?.signal); }
            catch (retry) { if (retry.code !== "EXISTS") throw retry; }
          }
          await read(key, bytes, request);
        }
      } catch { throw new Failure(503, unavailable); }
      request?.ensure();
      return commit((current, before) => {
        requireValue(current === fingerprint && before === previous && Date.now() < deadline, 409, "稿件已变化");
        return jobs.map(({ key }) => {
          requireValue(attach.run(key, deadline, pending).changes === 1, 409, "稿件已变化");
          return key;
        });
      });
    };
  }

  let timer;
  return {
    stage, read, clean,
    cancel(owner, id) { invalidate.run(identity(owner, id)); },
    start() {
      timer = setInterval(() => clean().catch(() => {}), 60000);
      timer.unref();
    },
    close() { closed = true; clearInterval(timer); },
  };
}
