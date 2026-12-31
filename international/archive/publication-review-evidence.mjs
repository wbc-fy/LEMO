import { createHash, KeyObject, verify } from "node:crypto";
import { evidencePayload } from "./publication-authority.mjs";
import { requireValue } from "./protocol.mjs";

const hash = value => createHash("sha256").update(value).digest("hex");
const domain = "lemo.publication.review-receipt.v1";
const check = condition => requireValue(condition, 409, "无法确认可信审核回执");

function exact(value, fields) {
  check(value && typeof value === "object" && Object.keys(value).length === fields.length &&
    fields.every(key => Object.hasOwn(value,key)));
}

// 只定义签名输入，不签发结论。服务回执同时覆盖证据、领取凭据摘要、期限、文字与每张原件。
export function receiptPayload(report, record) {
  exact(report, ["source","decision","error","nonceHash","expires","items"]);
  check(Array.isArray(report.items) && report.items.length > 0 && report.items.length <= 10);
  const items = Array.from(report.items, item => {
    exact(item, ["digest","verdict"]);
    return [item.digest,item.verdict];
  });
  return Buffer.from(JSON.stringify([domain, report.source, report.decision, report.error,
    report.nonceHash, report.expires, items, evidencePayload(record).toString("utf8")]));
}

export function publicationReviewEvidence(db, options) {
  const { receiptKey, lookup, evidence } = options ?? {};
  if (options !== undefined) check(receiptKey instanceof KeyObject && receiptKey.type === "public" &&
    receiptKey.asymmetricKeyType === "ed25519" && typeof lookup === "function" &&
    typeof evidence?.accept === "function" && typeof evidence.authority?.review === "function");
  const keyId = receiptKey && hash(receiptKey.export({ format:"der",type:"spki" }));
  // 可信模式只接收在同一公钥配置下领取的任务。禁止为模拟任务或历史 clear 行补签。
  db.exec(`CREATE TABLE IF NOT EXISTS publication_review_sources (
    ticket TEXT PRIMARY KEY REFERENCES publication_reviews(ticket) ON DELETE CASCADE,
    key_id TEXT NOT NULL
  ) STRICT`);
  const mark = db.prepare("INSERT INTO publication_review_sources(ticket,key_id) VALUES(?,?)");
  const marked = db.prepare("SELECT key_id FROM publication_review_sources WHERE ticket=?");

  function confirm(row, ticket, nonce, snapshot) {
    // 仅查询已落地的外部回执，不向签发方发送浏览器载荷、原件或模拟结果。
    const envelope = structuredClone(lookup(ticket));
    exact(envelope, ["report","record","receiptSignature","evidenceSignature"]);
    const { report, record, receiptSignature, evidenceSignature } = envelope;
    check(receiptSignature instanceof Uint8Array && receiptSignature.length === 64 &&
      verify(null, receiptPayload(report,record), receiptKey, receiptSignature));
    const { owner, id, fingerprint, expires } = row;
    check(record.kind === "review" && record.decision === "clear" && record.owner === owner &&
      record.id === id && record.ticket === ticket && record.fingerprint === fingerprint);
    check(report.source === "service" && report.decision === "pass" && report.error === false &&
      report.nonceHash === hash(nonce) && report.expires === expires);
    const expected = [hash(snapshot.text), ...snapshot.parts];
    check(report.items.length === expected.length &&
      expected.every((digest,i) => report.items[i].digest === digest && report.items[i].verdict === "none"));
    const now = Date.now();
    check(record.issuedAt >= expires - 90000 && record.issuedAt <= now && now < expires && now < record.expiresAt);
    // 证据库独立用审核角色公钥验签，写锁等待期间同样受原始领取期限约束。
    evidence.accept(record, evidenceSignature, expires);
    const proof = evidence.authority.review({ owner,id,ticket,fingerprint });
    check(proof?.trusted === true && proof.owner === owner && proof.id === id &&
      proof.ticket === ticket && proof.fingerprint === fingerprint);
  }

  return {
    mark: ticket => keyId && mark.run(ticket,keyId),
    owns: ticket => marked.get(ticket)?.key_id === keyId,
    confirm: keyId ? confirm : undefined,
  };
}
