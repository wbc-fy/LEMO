import { createHash, randomBytes } from "node:crypto";
import { Failure, isSubject, requireValue } from "./protocol.mjs";
import { submissionDigest } from "./publications.mjs";
import { publicationReviewEvidence } from "./publication-review-evidence.mjs";

const invalid = "审核任务已失效";
const bytesLimit = 5 * 1024 ** 2;
const hash = bytes => createHash("sha256").update(bytes).digest("hex");
const actions = {
  claim: ["action"],
  image: ["action", "ticket", "nonce", "index"],
  finish: ["action", "ticket", "nonce", "results", "error"],
};

// 没有审核记录的 pending 稿即为待领取项，兼容收稿阶段的旧库。
// 删除稿件级联销毁票据。即使同一毫秒原样重投，也不会复用前一次审核。
export function publicationReview(db, evidenceOptions) {
  db.exec(`CREATE TABLE IF NOT EXISTS publication_reviews (
    owner TEXT NOT NULL, id TEXT NOT NULL, updated INTEGER NOT NULL, fingerprint TEXT NOT NULL,
    ticket TEXT NOT NULL UNIQUE, nonce_hash TEXT NOT NULL, expires INTEGER NOT NULL,
    state TEXT NOT NULL CHECK(state IN ('claimed','clear','risk','error','expired')),
    delivered INTEGER NOT NULL DEFAULT 0, parts TEXT NOT NULL,
    PRIMARY KEY(owner,id),
    FOREIGN KEY(owner,id) REFERENCES publication_inbox(owner,id) ON DELETE CASCADE
  ) STRICT`);
  const service = publicationReviewEvidence(db, evidenceOptions);
  const next = db.prepare(`SELECT p.* FROM publication_inbox p
    WHERE p.owner=? AND p.status='pending' AND NOT EXISTS
      (SELECT 1 FROM publication_reviews r WHERE r.owner=p.owner AND r.id=p.id)
    ORDER BY p.updated,p.id LIMIT 1`);
  const files = db.prepare(`SELECT slot,mime,CASE WHEN length(original)<=? THEN original END AS bytes
    FROM publication_files WHERE owner=? AND id=? ORDER BY slot`);
  const lease = db.prepare(`SELECT p.*,r.delivered,r.parts,r.expires FROM publication_reviews r
    JOIN publication_inbox p USING(owner,id) WHERE r.owner=? AND r.ticket=? AND r.nonce_hash=?
    AND r.state='claimed' AND r.expires>? AND r.expires<=? AND p.status='pending'
    AND p.updated=r.updated AND p.fingerprint=r.fingerprint`);

  function snapshot(row) {
    const { owner, id, images, cover } = row;
    requireValue(images >= 0 && images <= 9 &&
      (images ? Number.isInteger(cover) && cover >= 0 && cover < images : cover === null), 409, invalid);
    const post = JSON.parse(row.content);
    const rights = JSON.parse(row.rights);
    const digest = submissionDigest(post, rights, cover, true);
    const parts = [];
    for (const { slot, mime, bytes } of files.iterate(bytesLimit, owner, id)) {
      requireValue(slot === parts.length && slot < images && bytes?.length, 409, invalid);
      digest.add(mime, bytes);
      parts.push(hash(bytes));
    }
    requireValue(parts.length === images && digest.finish() === row.fingerprint, 409, invalid);
    const text = [post.title, post.excerpt, post.board, ...post.tags, ...(post.siteTags ?? []),
      post.kitId, post.cover?.emoji, post.cover?.noteArt, rights.source].filter(Boolean).join("\n");
    return { text, parts };
  }

  function claim(owner, now) {
    db.prepare("UPDATE publication_reviews SET state='expired',nonce_hash='' WHERE owner=? AND state='claimed' AND expires<=?")
      .run(owner, now);
    const row = next.get(owner);
    if (!row) return null;
    const ticket = randomBytes(24).toString("hex");
    const nonce = randomBytes(24).toString("hex");
    const expires = now + 90000;
    let payload;
    try {
      payload = snapshot(row);
    } catch (e) {
      // 损坏的单稿留待人工核对，不阻塞该账号后续稿件。
      if (!(e instanceof Failure || e instanceof SyntaxError)) throw e;
    }
    db.prepare(`INSERT INTO publication_reviews
      (owner,id,updated,fingerprint,ticket,nonce_hash,expires,state,parts) VALUES(?,?,?,?,?,?,?,?,?)`)
      .run(owner, row.id, row.updated, row.fingerprint, ticket, payload ? hash(nonce) : "",
        expires, payload ? "claimed" : "error", JSON.stringify(payload?.parts ?? []));
    // 先提交坏稿的 error 记录，再由事务外通知调用方继续。一次领取最多检查一份原稿。
    if (!payload) return Object.assign(new Failure(409, "稿件需核查，请继续领取"), { code: "REVIEW_NEXT" });
    service.mark(ticket);
    return { ticket, nonce, expires, text: payload.text, images: row.images };
  }

  // actor 由内部调用方在每一步重新核验，与审核任务载荷分开。没有开关或资格结论时拒绝处理。
  return (actor, request) => {
    requireValue(isSubject(actor?.subject) && actor.eligible === true && actor.paused === false, 403, invalid);
    const owner = actor.subject;
    const action = request?.action;
    requireValue(typeof action === "string" && Object.hasOwn(actions, action) &&
      Object.keys(request).every(key => actions[action].includes(key)));
    const now = Date.now();
    if (action === "claim") return claim(owner, now);
    const { ticket, nonce, index, results, error } = request;
    requireValue([ticket, nonce].every(x => typeof x === "string" && /^[a-f0-9]{48}$/.test(x)), 409, invalid);
    const row = lease.get(owner, ticket, hash(nonce), now, now + 90000);
    requireValue(row && service.owns(ticket), 409, invalid);
    const parts = JSON.parse(row.parts);
    requireValue(parts.length === row.images, 409, invalid);
    if (action === "image") {
      requireValue(index === row.delivered && index < row.images, 409, invalid);
      const file = db.prepare("SELECT original FROM publication_files WHERE owner=? AND id=? AND slot=? AND length(original)<=?")
        .get(owner, row.id, index, bytesLimit);
      requireValue(file && hash(file.original) === parts[index] && Date.now() < row.expires, 409, invalid);
      db.prepare("UPDATE publication_reviews SET delivered=delivered+1 WHERE ticket=?").run(ticket);
      return Buffer.from(file.original);
    }

    // 只接受明确完整的逐项结论。数组空洞、漏读图片、短路或多余回执都不能通过。
    const complete = error === false && row.delivered === row.images &&
      Array.isArray(results) && results.length === 1 + row.images &&
      Array.from(results).every(value => value === "none");
    let state = error === true ? "error" : "risk";
    if (complete) {
      const current = snapshot(row);
      try {
        service.confirm?.(row, ticket, nonce, current);
        state = "clear";
      } catch {
        // 可信模式下缺件、拒签、过期或存储错误均消耗本次票据，保留私有稿供核查。
        state = "error";
      }
    }
    const done = db.prepare(`UPDATE publication_reviews SET state=?,nonce_hash=''
      WHERE ticket=? AND state='claimed' AND expires>?`).run(state, ticket, Date.now());
    requireValue(done.changes === 1, 409, invalid);
    return { state };
  };
}
