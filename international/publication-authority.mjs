import { KeyObject, verify } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { isSubject, requireValue } from "./protocol.mjs";

// 独立签发方提供资格、审核和展示许可。此模块只接收公钥，不签发或推断任何许可。
const positive = Object.freeze({ author: "eligible", review: "clear", publication: "allow" });
const common = ["kind","owner","sequence","issuedAt","expiresAt","decision"];
const bound = [...common,"id","ticket","fingerprint"];
const domain = "lemo.publication.evidence.v1";
const invalid = "授权证据无效";
const natural = value => Number.isSafeInteger(value) && value > 0;
const matches = (value, pattern) => typeof value === "string" && pattern.test(value);

function check(ok) {
  requireValue(ok, 400, invalid);
}

// 签名覆盖协议版本、来源用途、绑定字段、顺序、时限和决定。字段顺序不依赖调用方 JSON。
export function evidencePayload(record) {
  check(record && typeof record === "object" && typeof record.kind === "string" && Object.hasOwn(positive, record.kind));
  const fields = record.kind === "author" ? common : bound;
  check(Object.keys(record).length === fields.length && fields.every(key => Object.hasOwn(record,key)));
  check(isSubject(record.owner) && natural(record.sequence) && natural(record.issuedAt));
  if (record.kind !== "author") {
    check(matches(record.id, /^intl_(?:post|draft)_[A-Za-z0-9_-]{1,88}$/) &&
      matches(record.ticket, /^[a-f0-9]{48}$/) && matches(record.fingerprint, /^[a-f0-9]{64}$/));
  }
  if (record.decision === "revoke") check(record.expiresAt === null);
  else check(record.decision === positive[record.kind] && natural(record.expiresAt) && record.expiresAt > record.issuedAt);
  return Buffer.from(JSON.stringify([domain, ...fields.map(key => record[key])]));
}

function publicKeys(keys) {
  const entries = Object.keys(positive).map(kind => {
    const key = keys?.[kind];
    check(key instanceof KeyObject && key.type === "public" && key.asymmetricKeyType === "ed25519");
    return [kind,key];
  });
  check(new Set(entries.map(([,key]) => key.export({ format: "pem", type: "spki" }))).size === entries.length);
  return Object.fromEntries(entries);
}

function setup(db) {
  db.exec("PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=1000; BEGIN IMMEDIATE");
  try {
    // 不在社区库、账号库或其他既有数据库上创建表。
    const version = db.prepare("PRAGMA application_id").get().application_id;
    if (version === 0 && !db.prepare("SELECT 1 FROM sqlite_schema LIMIT 1").get()) {
      db.exec(`CREATE TABLE evidence (
        kind TEXT NOT NULL, target TEXT NOT NULL, record TEXT NOT NULL, signature BLOB NOT NULL,
        PRIMARY KEY(kind,target)
      ) STRICT;
      PRAGMA application_id=0x4c4d4556;`);
    } else check(version === 0x4c4d4556);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export function openPublicationAuthority(path, trustedKeys) {
  const keys = publicKeys(trustedKeys);
  const db = new DatabaseSync(path);
  let read, save;
  try {
    setup(db);
    read = db.prepare("SELECT record,signature FROM evidence WHERE kind=? AND target=?");
    save = db.prepare(`INSERT INTO evidence(kind,target,record,signature) VALUES(?,?,?,?)
      ON CONFLICT(kind,target) DO UPDATE SET record=excluded.record,signature=excluded.signature`);
  } catch (error) {
    db.close();
    throw error;
  }

  function verified(json, signature) {
    check(typeof json === "string" && json.length <= 2048 && signature instanceof Uint8Array && signature.length === 64);
    const record = JSON.parse(json);
    const payload = evidencePayload(record);
    check(verify(null,payload,keys[record.kind],signature));
    return record;
  }

  function existing(kind, target) {
    const row = read.get(kind,target);
    if (!row) return null;
    const value = verified(row.record,row.signature);
    check(value.kind === kind && (value.ticket ?? value.owner) === target);
    return value;
  }

  // 写入只交给后台导入方。每个来源单独排序，票据撤回后不可凭更新序号复活。
  function accept(record, signature, deadline = Number.MAX_SAFE_INTEGER) {
    const json = JSON.stringify(record);
    const value = verified(json, signature);
    const { kind, owner, ticket, sequence, issuedAt, expiresAt } = value;
    const target = ticket ?? owner;
    db.exec("BEGIN IMMEDIATE");
    try {
      const now = Date.now();
      check(natural(deadline) && now < deadline && issuedAt <= now && (expiresAt === null || now < expiresAt));
      const last = existing(kind,target);
      if (last) {
        check(last.owner === owner && last.id === value.id && last.fingerprint === value.fingerprint);
        if (sequence === last.sequence && evidencePayload(last).equals(evidencePayload(value))) {
          db.exec("COMMIT");
          return false;
        }
        check(sequence > last.sequence && issuedAt >= last.issuedAt);
        check(kind === "author" || last.decision !== "revoke" || value.decision === "revoke");
      }
      save.run(kind,target,json,signature);
      check(Date.now() < deadline && (expiresAt === null || Date.now() < expiresAt));
      db.exec("COMMIT");
      return true;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }

  function current(kind, target) {
    // 不缓存肯定结论。跨连接撤权、到期、密钥错误和存储不可用均不得沿用旧值。
    try {
      const value = existing(kind,target);
      const now = Date.now();
      return value?.decision === positive[kind] && value.issuedAt <= now && now < value.expiresAt ? value : null;
    } catch {
      return null;
    }
  }

  function proof(kind, binding) {
    const value = current(kind,binding?.ticket);
    if (!value || value.owner !== binding.owner || value.id !== binding.id || value.fingerprint !== binding.fingerprint)
      return null;
    const { owner,id,ticket,fingerprint } = value;
    return { owner,id,ticket,fingerprint };
  }

  const authority = Object.freeze({
    author(subject) {
      return current("author",subject) ? { subject, eligible:true, paused:false } : null;
    },
    review(binding) {
      const result = proof("review",binding);
      return result && { ...result, trusted:true };
    },
    publication(binding) {
      const result = proof("publication",binding);
      return result && { ...result, allowed:true };
    },
  });
  return { authority, accept, close: () => db.close() };
}
