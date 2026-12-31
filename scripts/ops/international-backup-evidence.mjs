// 与图文运行配置同形。只读显式传入的离线文件，不调用会建表的运行时入口。
import { createHash, createPublicKey, verify } from "node:crypto";
import { readFile } from "node:fs/promises";
import { isAbsolute } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { evidencePayload } from "../../international/archive/publication-authority.mjs";
import { regular, requireOk, validId } from "./log-vault.mjs";
import { snapshot } from "../lib/publication-recovery.mjs";

const roles = ["author", "review", "publication", "receipt"];
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
function check(ok) {
  requireOk(ok, "独立授权库、签名或配对无效");
}

export async function authorityConfig(config, expected) {
  if (config === undefined) {
    check(expected === undefined && process.env.LEMO_PUBLICATION_CONFIG === undefined);
    return null;
  }
  check(validId(expected) && isAbsolute(config) && (await regular(config)).size <= 16384);
  const data = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(await readFile(config)));
  const { mode, evidencePath, keys } = data;
  check(Object.keys(data).length === 3 && ["read", "discussion"].includes(mode) && isAbsolute(evidencePath));
  check(Object.keys(keys).length === roles.length && new Set(Object.values(keys)).size === roles.length);
  const trusted = {};
  for (const role of roles) {
    const der = Buffer.from(keys[role], "base64");
    check(der.length === 44 && der.toString("base64") === keys[role]);
    const key = createPublicKey({ key: der, format: "der", type: "spki" });
    check(key.asymmetricKeyType === "ed25519" && key.export({ format: "der", type: "spki" }).equals(der));
    trusted[role] = key;
  }
  return { evidencePath, trusted, receipt: sha(Buffer.from(keys.receipt, "base64")),
    keySet: sha(JSON.stringify(roles.map(k => keys[k]))) };
}

function open(file) {
  return new DatabaseSync(pathToFileURL(file).href + "?immutable=1&mode=ro", { readOnly: true });
}

function inspect(community, proof, config) {
  proof.exec("PRAGMA trusted_schema=OFF; PRAGMA query_only=ON");
  check(proof.prepare("PRAGMA application_id").get().application_id === 0x4c4d4556);
  check(proof.prepare("PRAGMA integrity_check(1)").get().integrity_check === "ok");
  check(!proof.prepare("PRAGMA foreign_key_check").get());
  check(!proof.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name!='evidence' AND name NOT LIKE 'sqlite_%'").get());
  const binding = community.prepare("SELECT owner,id,fingerprint FROM publication_reviews WHERE ticket=?");
  let records = 0, revocations = 0;
  for (const row of proof.prepare("SELECT kind,target,record,signature FROM evidence").iterate()) {
    check(typeof row.record === "string" && row.record.length <= 2048 && row.signature?.length === 64);
    const record = JSON.parse(row.record);
    check(row.kind === record.kind && row.target === (record.ticket ?? record.owner));
    check(verify(null, evidencePayload(record), config.trusted[row.kind], row.signature));
    // 已撤稿的历史记录仍须保留，键还存在时必须同属一份稿件。
    if (record.ticket) {
      const current = binding.get(record.ticket);
      if (current) check(["owner", "id", "fingerprint"].every(k => current[k] === record[k]));
    }
    records++;
    if (record.decision === "revoke") revocations++;
  }
  const has = proof.prepare("SELECT 1 FROM evidence WHERE kind=? AND target=?");
  for (const row of community.prepare(`SELECT s.ticket,s.key_id,r.state FROM publication_review_sources s
    JOIN publication_reviews r USING(ticket)`).iterate()) {
    check(row.key_id === config.receipt);
    if (row.state === "clear") check(has.get("review", row.ticket));
  }
  for (const row of community.prepare(`SELECT g.owner,g.ticket,s.key_id FROM publication_grants g
    LEFT JOIN publication_review_sources s USING(ticket) WHERE g.revoked=0`).iterate()) {
    check(row.key_id === config.receipt && has.get("author", row.owner) &&
      has.get("review", row.ticket) && has.get("publication", row.ticket));
  }
  // 过期和撤权也属于需恢复的证据，不在恢复时签发或重新激活。
  return { records, revocations };
}

export function verifyPair(database, evidence, config) {
  const community = open(snapshot(database).path);
  try {
    community.exec("PRAGMA trusted_schema=OFF; PRAGMA query_only=ON");
    if (!config) {
      check(!community.prepare("SELECT 1 FROM publication_review_sources LIMIT 1").get());
      return null;
    }
    const before = snapshot(evidence);
    check(before.identity !== snapshot(database).identity);
    const proof = open(before.path);
    try {
      const result = inspect(community, proof, config);
      const after = snapshot(evidence);
      check(before.identity === after.identity && before.stamp === after.stamp);
      return result;
    } finally { proof.close(); }
  } finally { community.close(); }
}
