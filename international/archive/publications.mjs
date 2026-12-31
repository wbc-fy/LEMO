import { createHash } from "node:crypto";
import { publicationStorage } from "./publication-storage.mjs";
import { publicationPreview } from "./publication-preview.mjs";
import { requireValue } from "./protocol.mjs";

// 与公开讨论分表。原件只进私有待审区，不能由论坛的审核或列表接口直接公开。
const schema = "CREATE TABLE IF NOT EXISTS publication_inbox (" +
  "owner TEXT NOT NULL REFERENCES members(subject), id TEXT NOT NULL, updated INTEGER NOT NULL," +
  "status TEXT NOT NULL CHECK(status IN ('draft','pending')), content TEXT NOT NULL, rights TEXT," +
  "images INTEGER NOT NULL, cover INTEGER, fingerprint TEXT NOT NULL, PRIMARY KEY(owner,id)) STRICT;" +
  "CREATE TABLE IF NOT EXISTS publication_files (" +
  "owner TEXT NOT NULL, id TEXT NOT NULL, slot INTEGER NOT NULL, mime TEXT NOT NULL, original BLOB NOT NULL," +
  "PRIMARY KEY(owner,id,slot), FOREIGN KEY(owner,id) REFERENCES publication_inbox(owner,id) ON DELETE CASCADE) STRICT;";

function keys(value, fields) {
  requireValue(value && typeof value === "object" && !Array.isArray(value) &&
    Object.keys(value).every(k => fields.includes(k)));
}
function text(value, limit) {
  return typeof value === "string" && value.length <= limit && value.isWellFormed() &&
    !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(value);
}
function validatePost(post, submit) {
  keys(post, ["title", "excerpt", "board", "tags", "siteTags", "kitId", "cover"]);
  requireValue(text(post.title, 40) && text(post.excerpt, 1000) &&
    (post.title.trim() || (!submit && post.excerpt.trim())) && post.board === "广场");
  for (const tags of [post.tags, post.siteTags ?? []]) {
    requireValue(Array.isArray(tags) && tags.length <= 64 && tags.every(tag => text(tag, 100)));
  }
  if (post.kitId !== undefined) requireValue(text(post.kitId, 180));
  const c = post.cover;
  if (!c) return;
  keys(c, ["gradient", "noteArt", "emoji", "focus"]);
  requireValue(Array.isArray(c.gradient) && c.gradient.length === 2 &&
    c.gradient.every(color => typeof color === "string" && /^#[a-f0-9]{6}$/i.test(color)));
  if (c.noteArt !== undefined) requireValue(text(c.noteArt, 100) && /^[\w-]+$/.test(c.noteArt));
  if (c.emoji !== undefined) requireValue(text(c.emoji, 64));
  if (c.focus !== undefined) requireValue(Array.isArray(c.focus) && c.focus.length === 2 &&
    c.focus.every(n => Number.isFinite(n) && n >= 0 && n <= 100));
}
function validateRights(r) {
  keys(r, ["origin", "version", "agree", "grant", "source"]);
  requireValue(r.version === 1 && r.agree === true && r.grant === "view" &&
    ["own","photo","adapt","permission","open"].includes(r.origin) && text(r.source, 1000) &&
    (["own","photo"].includes(r.origin) || r.source.trim().length >= 5), 400, "请确认图文来源与授权");
}
// 收稿和后台复核使用相同的字段验证和原件顺序，分块处理以便复核时逐张读取。
export function submissionDigest(post, rights, cover, submit) {
  validatePost(post, submit);
  if (submit) validateRights(rights);
  const hash = createHash("sha256").update(JSON.stringify([post, rights, cover]));
  return {
    add(mime, bytes) { hash.update(JSON.stringify([mime, bytes.length])).update(bytes); },
    finish() { return hash.digest("hex"); },
  };
}

function present(row) {
  return { id: row.id, updated: row.updated, status: row.status, images: row.images,
    coverIndex: row.cover, post: JSON.parse(row.content) };
}

export function publications(db) {
  return openPublications(db).publication;
}

export function openPublications(db, remote, atomic = operation => operation()) {
  db.exec(schema);
  const media = publicationStorage(db, remote);
  const get = db.prepare("SELECT * FROM publication_inbox WHERE owner=? AND id=?");
  const file = db.prepare(media
    ? "INSERT INTO publication_files(owner,id,slot,mime,original,remote_key) VALUES(?,?,?,?,?,?)"
    : "INSERT INTO publication_files(owner,id,slot,mime,original) VALUES(?,?,?,?,?)");
  const preview = publicationPreview(db, media);
  const apply = ({ subject, paused }, { metadata, files }, recheck, request, attach) => {
    const { action, id, post, rights, coverIndex } = metadata;
    const submit = action === "submit";
    requireValue(!files.length || submit);
    if (action === "list") {
      keys(metadata, ["action"]);
      return { items: db.prepare("SELECT * FROM publication_inbox WHERE owner=? ORDER BY updated DESC,id")
        .all(subject).map(present) };
    }
    requireValue(typeof id === "string" && /^intl_(?:post|draft)_[A-Za-z0-9_-]{1,88}$/.test(id));
    if (action === "preview") {
      keys(metadata, ["action", "id", "slot", "updated"]);
      const { slot, updated } = metadata;
      requireValue(Number.isSafeInteger(updated) && updated > 0 &&
        Number.isInteger(slot) && slot >= 0 && slot < 9);
      return preview(subject, id, slot, updated, media && recheck, request);
    }
    const current = get.get(subject, id);
    if (action === "inspect" || action === "delete" || action === "dropDraft") {
      keys(metadata, ["action", "id"]);
      if (action === "inspect") {
        requireValue(current, 404, "稿件不存在");
        return present(current);
      }
      if (action === "dropDraft") requireValue(!current || current.status === "draft", 409, "稿件已提交");
      media?.cancel(subject, id);
      db.prepare("DELETE FROM publication_inbox WHERE owner=? AND id=?").run(subject, id);
      return { ok: true };
    }
    requireValue(action === "draft" || submit);
    requireValue(!paused, 403, "社区暂时停止投稿");
    keys(metadata, submit ? ["action","id","post","rights","coverIndex"] : ["action","id","post"]);
    const digest = submissionDigest(post, rights, coverIndex, submit);
    if (submit) {
      requireValue(files.length ? Number.isInteger(coverIndex) && coverIndex >= 0 &&
        coverIndex < files.length : coverIndex == null);
    }
    for (const { mime, bytes } of files) digest.add(mime, bytes);
    const fingerprint = digest.finish();
    if (current?.status === "pending") {
      requireValue(submit && current.fingerprint === fingerprint, 409, "已提交的内容不可覆盖，请核对我的稿件");
      return present(current);
    }
    // 首批暂存限制。达到限额时拒绝整单，不挤掉旧稿，也不回退其他服务。
    if (!current) requireValue(db.prepare("SELECT count(*) n FROM publication_inbox WHERE owner=?")
      .get(subject).n < 100, 429, "请先整理已有稿件");
    if (files.length) {
      const bytes = files.reduce((sum, f) => sum + f.bytes.length, 0);
      const used = db.prepare("SELECT coalesce(sum(length(original)),0) n FROM publication_files WHERE owner=?").get(subject);
      requireValue(used.n + bytes <= 256 * 1024 ** 2, 413, "投稿图片空间不足");
    }
    if (files.length && media && !attach) return media.stage(subject, id, files, fingerprint, current?.fingerprint, request);
    const objectKeys = attach?.(fingerprint, current?.fingerprint);
    db.prepare("INSERT INTO publication_inbox(owner,id,updated,status,content,rights,images,cover,fingerprint) " +
      "VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(owner,id) DO UPDATE SET updated=excluded.updated,status=excluded.status," +
      "content=excluded.content,rights=excluded.rights,images=excluded.images,cover=excluded.cover,fingerprint=excluded.fingerprint")
      .run(subject, id, Date.now(), submit ? "pending" : "draft", JSON.stringify(post),
        submit ? JSON.stringify(rights) : null, files.length, coverIndex ?? null, fingerprint);
    files.forEach(({ mime, bytes }, i) => {
      if (media) file.run(subject, id, i, mime, bytes, objectKeys[i]);
      else file.run(subject, id, i, mime, bytes);
    });
    return present(get.get(subject, id));
  };
  function publication(actor, input, recheck, request) {
    function write(checked, attach) {
      return atomic(() => {
        request?.ensure();
        const value = apply(checked, input, recheck, request, attach);
        if (input.metadata.action !== "preview") request?.ensure();
        return value;
      });
    }
    const result = write(actor);
    if (typeof result !== "function") return result;
    // 第一段事务只做输入检查和临时登记。传输时释放写锁，提交时重验身份、配额及草稿版本。
    return result(async attach => {
      const checked = await recheck();
      requireValue(checked?.subject === actor.subject, 401, "社区账号已切换");
      return write(checked, attach);
    });
  }
  return { publication, media };
}
