import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, it } from "vitest";
import { communityStore } from "../../international/archive/store.mjs";
import { publications } from "../../international/archive/publications.mjs";
import { evidencePayload, openPublicationAuthority } from "../../international/archive/publication-authority.mjs";
import { sealInternational } from "../../scripts/ops/international-backup-seal.mjs";
import { disaster, restore, transfer } from "../../scripts/ops/international-backup.mjs";

const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const digest = (path: string) => sha(readFileSync(path));
const signer = generateKeyPairSync("ed25519");
const recovery = generateKeyPairSync("rsa", { modulusLength: 3072 });
const roles = ["author", "review", "publication", "receipt"];
const keys = Object.fromEntries(roles.map(k => [k, generateKeyPairSync("ed25519")]));
const trusted = Object.fromEntries(roles.map(k => [k, keys[k].publicKey]));
const configKeys = Object.fromEntries(roles.map(k => [k, trusted[k].export({ format: "der", type: "spki" }).toString("base64")]));

function setup(dir: string, mismatch = false) {
  const source = join(dir, "community.db"), evidencePath = join(dir, "authority.db");
  const authority = join(dir, "offline.json"), config = join(dir, "rclone.conf");
  const root = join(dir, "send"), target = join(dir, "receive");
  for (const path of [root, target]) mkdirSync(path, { mode: 0o700 });
  const owner = "a".repeat(32), id = "intl_post_test", ticket = "b".repeat(48);
  const configuration = { mode: "read", evidencePath, keys: configKeys };
  writeFileSync(authority, JSON.stringify(configuration));
  communityStore(source).close();
  const db = new DatabaseSync(source);
  let fingerprint;
  try {
    db.prepare("INSERT INTO members VALUES (?)").run(owner);
    publications(db)({ subject: owner, paused: false }, {
      metadata: {
        action: "submit", id, coverIndex: 0,
        post: { title: "合成", excerpt: "仅测试", board: "广场", tags: [] },
        rights: { version: 1, origin: "own", agree: true, source: "", grant: "view" },
      },
      files: [{ mime: "image/gif", bytes: Buffer.from("R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==", "base64") }],
    });
    fingerprint = String(db.prepare("SELECT fingerprint FROM publication_inbox").get()!.fingerprint);
    db.prepare("INSERT INTO publication_reviews SELECT owner,id,updated,fingerprint,?,'',1,'clear',1,'[]' FROM publication_inbox").run(ticket);
    db.prepare("INSERT INTO publication_review_sources VALUES(?,?)").run(ticket, sha(Buffer.from(configKeys.receipt, "base64")));
    db.exec("INSERT INTO publication_grants SELECT ticket,owner,id,fingerprint,'pub_sample',1,0 FROM publication_reviews");
  } finally { db.close(); }
  const binding = { owner, id, ticket, fingerprint };
  const proof = openPublicationAuthority(evidencePath, trusted);
  try {
    for (const [kind, decision] of [["author", "eligible"], ["review", "clear"], ["publication", "allow"], ["publication", "revoke"]]) {
      const revoke = decision === "revoke";
      const record = {
        kind, decision, sequence: revoke ? 2 : 1, issuedAt: Date.now(), expiresAt: revoke ? null : Date.now() + 600000,
        ...(kind === "author" ? { owner } : { ...binding, fingerprint: mismatch ? "0".repeat(64) : fingerprint }),
      };
      proof.accept(record, sign(null, evidencePayload(record), keys[kind].privateKey));
    }
  } finally { proof.close(); }
  const bucket = "lemo-intl-private-paired";
  writeFileSync(config, [
    "# private-bucket=" + bucket, "[intl-backup]", "type = s3", "provider = Cloudflare",
    "endpoint = https://" + "a".repeat(32) + ".r2.cloudflarestorage.com", "access_key_id = test", "secret_access_key = test",
  ].join("\n"), { mode: 0o600 });
  const options = { source, root, signer: signer.privateKey, recipient: recovery.publicKey, authority, offline: true,
    sourceDigest: digest(source), evidenceDigest: digest(evidencePath) };
  return { options, configuration, config, bucket, target, binding, evidencePath };
}

async function fixture(run: (f: ReturnType<typeof setup>) => Promise<void>, mismatch = false) {
  const dir = mkdtempSync(join(tmpdir(), "pair-"));
  try { await run(setup(dir, mismatch)); }
  finally { rmSync(dir, { recursive: true, force: true }); }
}

async function roundTrip(f: ReturnType<typeof setup>) {
  const { id } = await sealInternational(f.options);
  const { source, root, authority, sourceDigest, evidenceDigest } = f.options;
  const remote = new Map<string, Buffer>();
  function invoke(_bin: string, args: string[], opts: { input: string }) {
    expect(opts.input).toBe("manifest.json\n0.bin\n1.bin\n");
    const [from, to] = args.slice(args[0] === "copy" ? 3 : 2);
    for (const name of opts.input.trim().split("\n")) {
      if (from.startsWith("intl-backup:")) writeFileSync(join(to, name), remote.get(name)!);
      else if (args[0] === "check") expect(readFileSync(join(from, name)).equals(remote.get(name)!)).toBe(true);
      else remote.set(name, readFileSync(join(from, name)));
    }
    return { status: 0 };
  }
  const publish = { id, root, verifier: signer.publicKey, action: "publish", config: f.config, bucket: f.bucket,
    sourceDigest, evidenceDigest, confirmed: true };
  await expect(transfer({ ...publish, evidenceDigest: undefined }, invoke)).rejects.toThrow();
  expect(remote.size).toBe(0);
  await transfer(publish, invoke);
  await transfer({ ...publish, action: "fetch", root: f.target }, invoke);
  const common = { root: f.target, id, offline: true, verifier: signer.publicKey, recovery: recovery.privateKey,
    authority, evidenceDigest };
  return { normal: { ...common, source }, emergency: { ...common, sourceDigest } };
}

it("配对恢复保留撤权，不凭旧展示许可复活，灾难恢复无需原机两库", () => fixture(async f => {
  const { normal, emergency } = await roundTrip(f);
  await expect(restore(normal)).resolves.toMatchObject({ sourceCompared: true, evidence: { records: 3, revocations: 1 } });
  expect(digest(f.options.source)).toBe(f.options.sourceDigest);
  expect(digest(f.evidencePath)).toBe(f.options.evidenceDigest);
  rmSync(f.options.source);
  rmSync(f.evidencePath);
  rmSync(f.options.root, { recursive: true });
  await expect(disaster(emergency)).resolves.toMatchObject({ sourceCompared: false, evidence: { revocations: 1 } });
  for (const suffix of [".verified", ".disaster"]) {
    const dir = join(f.target, normal.id + suffix, "paired");
    expect(digest(join(dir, "community.db"))).toBe(emergency.sourceDigest);
    const path = join(dir, "evidence.db");
    expect(digest(path)).toBe(emergency.evidenceDigest);
    const proof = openPublicationAuthority(path, trusted);
    try {
      expect(proof.authority.review(f.binding)).toMatchObject({ trusted: true });
      expect(proof.authority.publication(f.binding)).toBeNull();
    } finally { proof.close(); }
  }
}));

it("独立签名有效但与票据指纹不一致时禁止封装", () => fixture(async f => {
  await expect(sealInternational(f.options)).rejects.toThrow();
  expect(readdirSync(f.options.root)).toEqual([]);
}, true));

it("禁止遗漏证据库、同库、损坏签名或未合入日志", () => fixture(async f => {
  await expect(sealInternational({ ...f.options, authority: undefined, evidenceDigest: undefined })).rejects.toThrow();
  writeFileSync(f.options.authority, JSON.stringify({ ...f.configuration, evidencePath: f.options.source }));
  await expect(sealInternational({ ...f.options, evidenceDigest: f.options.sourceDigest })).rejects.toThrow();
  writeFileSync(f.options.authority, JSON.stringify(f.configuration));
  writeFileSync(f.evidencePath + "-wal", "pending");
  await expect(sealInternational(f.options)).rejects.toThrow();
  rmSync(f.evidencePath + "-wal");
  const db = new DatabaseSync(f.evidencePath);
  try { db.exec("UPDATE evidence SET signature=zeroblob(64)"); } finally { db.close(); }
  await expect(sealInternational({ ...f.options, evidenceDigest: digest(f.evidencePath) })).rejects.toThrow();
  expect(readdirSync(f.options.root)).toEqual([]);
}));

it("公钥组、外部摘要、密文任一错配，两个库均不发布", () => fixture(async f => {
  const { emergency } = await roundTrip(f);
  await expect(disaster({ ...emergency, evidenceDigest: "f".repeat(64) })).rejects.toThrow();
  const keys = { ...configKeys, author: configKeys.review, review: configKeys.author };
  writeFileSync(f.options.authority, JSON.stringify({ ...f.configuration, keys }));
  await expect(disaster(emergency)).rejects.toThrow();
  writeFileSync(f.options.authority, JSON.stringify(f.configuration));
  writeFileSync(join(f.target, emergency.id, "verified", "1.bin"), "corrupt");
  await expect(disaster(emergency)).rejects.toThrow();
  expect(readdirSync(f.target)).toEqual([emergency.id]);
}));
