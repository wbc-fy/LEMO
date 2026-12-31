import { randomBytes } from "node:crypto";
import { isSubject, requireValue } from "./protocol.mjs";
import { submissionDigest } from "./publications.mjs";
import { publicationPreview } from "./publication-preview.mjs";

const denied = "未取得图文展示授权";
const active = actor => isSubject(actor?.subject) && actor.eligible === true && actor.paused === false;
const text = (value, limit) => typeof value === "string" && value.length > 0 && value.length <= limit &&
  value === value.trim() && value.isWellFormed() && !/[\u0000-\u001f\u007f]/u.test(value);

function exact(value, keys) {
  requireValue(value && typeof value === "object" && !Array.isArray(value) &&
    Object.keys(value).length === keys.length && keys.every(k => Object.hasOwn(value, k)));
}

function list(values, limit) {
  requireValue(Array.isArray(values) && values.length > 0 && values.length <= limit);
  for (let i = 0; i < values.length; i++) requireValue(Object.hasOwn(values, i));
  return values;
}

function pagination({ page, perPage }) {
  requireValue(Number.isInteger(page) && page > 0 && page <= 1000000 &&
    Number.isInteger(perPage) && perPage > 0 && perPage <= 50);
}

// 调用方负责拆词和同义词。只按已授权展示字段匹配，不搜索作者、来源或其他私有字段。
function matcher(query) {
  const { kind } = query ?? {};
  pagination(query ?? {});
  if (kind === "kit") {
    exact(query, ["kind", "page", "perPage", "kitIds", "tutorial"]);
    const { tutorial, kitIds } = query;
    requireValue((tutorial === null || typeof tutorial === "boolean") &&
      list(kitIds, 100).every(id => text(id, 180)));
    const ids = new Set(kitIds);
    return item => ids.has(item.kitId) && (tutorial === null || item.tags.includes("教程") === tutorial) ? 0 : -1;
  }
  exact(query, ["kind", "page", "perPage", "keyword", "groups"]);
  requireValue(kind === "search" && text(query.keyword, 128));
  const keyword = query.keyword.toLowerCase();
  let terms = 0;
  const groups = list(query.groups, 16).map(group => list(group, 64).map(word => {
    requireValue(++terms <= 64 && text(word, 128));
    return word.toLowerCase();
  }));
  const matches = fields => groups.every(group => group.some(word => fields.some(field => field.includes(word))));
  return item => {
    const title = item.title.toLowerCase();
    if (!matches([title, item.excerpt.toLowerCase(), ...item.tags.map(tag => tag.toLowerCase())])) return -1;
    if (title === keyword) return 0;
    if (title.startsWith(keyword)) return 1;
    return matches([title]) ? 2 : 3;
  };
}

export function validAuthority(authority) {
  return typeof authority?.author === "function" && typeof authority.review === "function" &&
    typeof authority.publication === "function" && authority.review !== authority.publication;
}

function checkAuthority(authority) {
  requireValue(validAuthority(authority), 403, denied);
}

function project(row) {
  const { title, excerpt, tags, kitId } = JSON.parse(row.content);
  return { id: row.publicId, status: "published", title, excerpt, tags,
    kitId: kitId ?? null, publishedAt: row.publishedAt };
}

// 两份证据来自进程内独立的可信来源。不能从查询参数或 clear 状态构造。
function permitted(row, authority) {
  const { owner, id, ticket, fingerprint } = row;
  const binding = Object.freeze({ owner, id, ticket, fingerprint });
  const bound = proof => proof?.owner === owner && proof.id === id && proof.ticket === ticket &&
    proof.fingerprint === fingerprint;
  const author = authority.author(owner);
  if (!active(author) || author.subject !== owner) return false;
  const review = authority.review(binding);
  if (!bound(review) || review.trusted !== true) return false;
  const grant = authority.publication(binding);
  return grant !== review && bound(grant) && grant.allowed === true;
}

const cleared = `FROM publication_inbox p JOIN publication_reviews r USING(owner,id)
  WHERE p.status='pending' AND r.state='clear' AND r.nonce_hash='' AND r.delivered=p.images
  AND r.updated=p.updated AND r.fingerprint=p.fingerprint`;

export function publicationVisibility(db, media) {
  db.exec(`CREATE TABLE IF NOT EXISTS publication_grants (
    ticket TEXT PRIMARY KEY REFERENCES publication_reviews(ticket) ON DELETE CASCADE,
    owner TEXT NOT NULL, id TEXT NOT NULL, fingerprint TEXT NOT NULL,
    public_id TEXT NOT NULL UNIQUE, published_at INTEGER NOT NULL,
    revoked INTEGER NOT NULL DEFAULT 0 CHECK(revoked IN (0,1)),
    UNIQUE(owner,id)
  ) STRICT;
  CREATE TABLE IF NOT EXISTS publication_favorites (
    sequence INTEGER PRIMARY KEY,
    public_id TEXT NOT NULL REFERENCES publication_grants(public_id) ON DELETE CASCADE,
    actor TEXT NOT NULL REFERENCES members(subject),
    UNIQUE(public_id,actor)
  ) STRICT;
  CREATE INDEX IF NOT EXISTS publication_favorites_actor ON publication_favorites(actor,sequence);`);
  // 授权时完整复算一次。后续任何稿件或原件变化立即作废授权，分页无需读取图片。
  for (const table of ["publication_files", "publication_inbox", "publication_reviews"]) {
    for (const op of ["INSERT","UPDATE","DELETE"]) {
      const affected = op === "INSERT" ? ["NEW"] : op === "DELETE" ? ["OLD"] : ["OLD","NEW"];
      db.exec(`CREATE TRIGGER IF NOT EXISTS invalidate_${table}_${op} AFTER ${op} ON ${table}
        BEGIN UPDATE publication_grants SET revoked=1 WHERE ${affected.map(key =>
          "(owner=" + key + ".owner AND id=" + key + ".id)").join(" OR ")}; END;`);
    }
  }

  const member = db.prepare("SELECT 1 FROM members WHERE subject=?");
  const current = db.prepare("SELECT p.*,r.ticket " + cleared + " AND p.owner=? AND p.id=? AND r.ticket=?");
  const originals = db.prepare("SELECT slot,mime,original FROM publication_files WHERE owner=? AND id=? ORDER BY slot");
  const selection = `SELECT p.owner,p.id,p.fingerprint,p.content,p.ticket,p.images,p.cover,p.updated,
    g.public_id AS publicId,g.published_at AS publishedAt
    FROM publication_grants g JOIN (SELECT p.owner,p.id,p.fingerprint,p.content,r.ticket,p.images,p.cover,p.updated
      ${cleared}) p USING(owner,id,ticket,fingerprint)
    WHERE g.revoked=0 AND NOT EXISTS (SELECT 1 FROM blocks
      WHERE (actor=? AND peer=p.owner) OR (actor=p.owner AND peer=?))`;
  const visible = db.prepare(selection);
  const saved = db.prepare(`SELECT v.* FROM publication_favorites f
    JOIN (${selection}) v ON v.publicId=f.public_id WHERE f.actor=? ORDER BY f.sequence DESC`);
  const single = db.prepare(selection + " AND g.public_id=?");
  const preview = publicationPreview(db, media);

  function authorize(actor, request, authority) {
    requireValue(active(actor) && member.get(actor.subject), 403, denied);
    checkAuthority(authority);
    exact(request, ["id","ticket"]);
    const { id, ticket } = request;
    requireValue(text(id, 100) && text(ticket, 48));
    const row = current.get(actor.subject, id, ticket);
    requireValue(row && permitted(row, authority), 403, denied);
    const digest = submissionDigest(JSON.parse(row.content), JSON.parse(row.rights), row.cover, true);
    let count = 0;
    for (const { slot, mime, original } of originals.iterate(row.owner, id)) {
      requireValue(slot === count++ && original.length > 0 && original.length <= 5 * 1024 ** 2, 409, denied);
      digest.add(mime, original);
    }
    requireValue(count === row.images && digest.finish() === row.fingerprint, 409, denied);
    const publicId = "pub_" + randomBytes(16).toString("hex");
    const created = db.prepare(`INSERT INTO publication_grants(ticket,owner,id,fingerprint,public_id,published_at)
      VALUES(?,?,?,?,?,?) ON CONFLICT(ticket) DO NOTHING`)
      .run(ticket, row.owner, id, row.fingerprint, publicId, Date.now());
    requireValue(created.changes === 1, 409, denied);
    return { id: publicId };
  }

  function revoke(actor, request) {
    requireValue(isSubject(actor?.subject) && actor.eligible === true, 403, denied);
    exact(request, ["id","ticket"]);
    requireValue(text(request.id,100) && text(request.ticket,48));
    db.prepare("UPDATE publication_grants SET revoked=1 WHERE owner=? AND id=? AND ticket=?")
      .run(actor.subject, request.id, request.ticket);
  }

  function reader(actor, authority) {
    requireValue(active(actor) && member.get(actor.subject), 403, denied);
    checkAuthority(authority);
  }

  function lookup(actor, id, authority) {
    reader(actor, authority);
    requireValue(typeof id === "string" && /^pub_[0-9a-f]{32}$/.test(id));
    const row = single.get(actor.subject, actor.subject, id);
    requireValue(row && permitted(row, authority), 404, "图文不可见");
    return row;
  }

  function detail(actor, id, authority, reports = false) {
    const row = lookup(actor, id, authority);
    return { item: project(row), images: row.images, coverIndex: row.cover, canReport: reports === true && actor.subject !== row.owner };
  }

  async function image(actor, id, slot, authority, recheck, request) {
    requireValue(Number.isInteger(slot) && slot >= 0 && slot < 9 && typeof recheck === "function");
    const row = lookup(actor, id, authority);
    requireValue(slot < row.images, 404, "图文不可见");
    const { jpeg } = await preview(row.owner, row.id, slot, row.updated, undefined, request);
    const checked = await recheck();
    requireValue(checked?.subject === actor.subject, 401, "社区账号已切换");
    const after = lookup(checked, id, authority);
    requireValue(row.ticket === after.ticket && row.fingerprint === after.fingerprint &&
      row.updated === after.updated && slot < after.images, 404, "图文不可见");
    return { id, slot, jpeg };
  }

  function query(actor, request, authority) {
    reader(actor, authority);
    const match = matcher(request);
    const { page, perPage } = request;
    const rows = [];
    for (const row of visible.iterate(actor.subject, actor.subject)) {
      if (!permitted(row, authority)) continue;
      const item = project(row);
      const rank = match(item);
      if (rank >= 0) rows.push({ rank, item });
    }
    rows.sort((a,b) => a.rank - b.rank || b.item.publishedAt - a.item.publishedAt ||
      (a.item.id < b.item.id ? -1 : a.item.id > b.item.id ? 1 : 0));
    const start = (page - 1) * perPage;
    return { items: rows.slice(start, start + perPage).map(row => row.item), totalItems: rows.length, page, perPage };
  }

  function favorites(actor, request, authority) {
    reader(actor, authority);
    exact(request, ["page","perPage"]);
    pagination(request);
    const { page, perPage } = request;
    const start = (page - 1) * perPage;
    const items = [];
    let totalItems = 0;
    // 按最近收藏排序。先逐条核对实时授权再计数，撤权项不留下空位，也不暴露数量。
    for (const row of saved.iterate(actor.subject, actor.subject, actor.subject)) {
      if (!permitted(row, authority)) continue;
      if (totalItems >= start && items.length < perPage) items.push(project(row));
      totalItems++;
    }
    return { items, page, perPage, totalItems, totalPages:Math.ceil(totalItems / perPage) };
  }

  return { authorize, revoke, query, detail, image, favorites };
}
