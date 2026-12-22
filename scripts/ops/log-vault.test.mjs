import test from "node:test";
import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { cp, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile, appendFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { gzipSync, gunzipSync } from "node:zlib";
import { audit, restore, verifyBatch } from "./log-vault.mjs";
import { deliver, preflight, runBackup } from "./log-vault-job.mjs";

const { privateKey: signer, publicKey: verifier } = generateKeyPairSync("ed25519");
const { privateKey: recovery, publicKey: recipient } = generateKeyPairSync("rsa", { modulusLength: 3072 });
const rotated = "access-main-2026-12-21T16-40-48.913.log.gz";
const marker = "synthetic-LEMO-only";
const line = JSON.stringify({ status: 200, test: marker }) + "\n";

async function fixture(t) {
  const temp = await mkdtemp(join(tmpdir(), "lemo-vault-"));
  const [state, caddy, root, parent] = ["state", "caddy", "remote", "restore"].map(n => join(temp, n));
  for (const dir of [state, caddy, root, parent]) await mkdir(dir, { mode: 0o700 });
  const auxiliary = join(temp, "auxiliary.db");
  const db = new DatabaseSync(auxiliary);
  t.after(async () => { db.close(); await rm(temp, { recursive: true, force: true }); });
  db.exec("PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0; CREATE TABLE _logs(data TEXT)");
  db.prepare("INSERT INTO _logs VALUES (?)").run(marker);
  for (const name of ["access-main.log", "access-api.log"]) await writeFile(join(caddy, name), line);
  await writeFile(join(caddy, rotated), gzipSync(line));
  await writeFile(join(caddy, "unrelated.txt"), marker);
  await writeFile(join(temp, "data.db"), marker);
  await writeFile(join(state, "HEAD"), "GENESIS");
  const send = async ({ id, dir }) => {
    await cp(dir, join(root, id), { recursive: true, force: false, errorOnExist: true });
    await verifyBatch(join(root, id), id, verifier);
  };
  return { state, caddy, auxiliary, root, parent, db, send, signer, verifier, recipient, recovery };
}

test("两批归档、WAL 快照、独立锚点、恢复及历史缺口", async t => {
  const f = await fixture(t);
  const first = await runBackup(f, f.send);
  f.db.prepare("INSERT INTO _logs VALUES (?)").run("second");
  await appendFile(join(f.caddy, "access-main.log"), line);
  const id = await runBackup(f, f.send);
  assert.equal(await audit(f.root, id, verifier), 2);
  assert.equal(await audit(f.root, id, verifier, first), 1);
  await assert.rejects(audit(f.root, first, verifier, id), /链断裂/);
  assert.equal((await readFile(join(f.state, "HEAD"), "utf8")).trim(), id);
  const files = await readdir(join(f.root, id));
  assert.deepEqual(files.sort(), ["0.bin", "1.bin", "2.bin", "3.bin", "manifest.json"]);
  for (const name of files) assert.equal((await readFile(join(f.root, id, name))).includes(marker), false);
  const dest = await restore({ ...f, id });
  assert.equal(await readFile(join(dest, "access-main.log"), "utf8"), line + line);
  assert.equal(await readFile(join(dest, "access-api.log"), "utf8"), line);
  assert.equal(gunzipSync(await readFile(join(dest, rotated))).toString(), line);
  const db = new DatabaseSync(join(dest, "auxiliary.db"), { readOnly: true });
  try { assert.deepEqual(db.prepare("SELECT data FROM _logs ORDER BY rowid").all().map(r => r.data), [marker, "second"]); }
  finally { db.close(); }
  await rename(join(f.root, first), join(f.root, "missing"));
  await assert.rejects(audit(f.root, id, verifier));
  await rm(join(f.root, id), { recursive: true });
  await rename(join(f.root, "missing"), join(f.root, id));
  await assert.rejects(audit(f.root, id, verifier), /清单不匹配/);
});

test("伪造清单、替换验签公钥、改写密文、缺件均拒绝，不产出可恢复目录", async t => {
  const f = await fixture(t);
  const id = await runBackup(f, f.send);
  const dir = join(f.root, id);
  const other = generateKeyPairSync("ed25519");
  await assert.rejects(restore({ ...f, id, verifier: other.publicKey }), /签名/);
  const forged = JSON.parse(await readFile(join(dir, "manifest.json")));
  forged.signature = Buffer.alloc(64).toString("base64");
  const raw = JSON.stringify(forged);
  const fake = createHash("sha256").update(raw).digest("hex");
  await mkdir(join(f.root, fake));
  await writeFile(join(f.root, fake, "manifest.json"), raw);
  await assert.rejects(audit(f.root, fake, verifier), /签名/);
  const file = join(dir, "0.bin");
  const bytes = await readFile(file);
  bytes[0] ^= 1;
  await writeFile(file, bytes);
  await assert.rejects(restore({ ...f, id }), /密文/);
  await rm(file);
  await assert.rejects(restore({ ...f, id }), /数量/);
  assert.deepEqual(await readdir(f.parent), []);
});

test("恢复中途认证失败或私钥错误，清理所有临时明文", async t => {
  const f = await fixture(t);
  const id = await runBackup(f, f.send);
  const wrong = generateKeyPairSync("rsa", { modulusLength: 3072 }).privateKey;
  await assert.rejects(restore({ ...f, id, recovery: wrong }));
  const dir = join(f.root, id);
  const envelope = JSON.parse(await readFile(join(dir, "manifest.json")));
  const metadata = JSON.parse(Buffer.from(envelope.body, "base64"));
  metadata.files.at(-1).tag = Buffer.alloc(16).toString("base64");
  const body = Buffer.from(JSON.stringify(metadata));
  const raw = JSON.stringify({ body: body.toString("base64"), signature: sign(null, body, signer).toString("base64") });
  const changed = createHash("sha256").update(raw).digest("hex");
  await writeFile(join(dir, "manifest.json"), raw);
  await rename(dir, join(f.root, changed));
  await assert.rejects(restore({ ...f, id: changed }), /authenticate/i);
  assert.deepEqual(await readdir(f.parent), []);
});

test("回读失败留待重传，未确认不得推进锚点，拒绝并发及待传目录夹带文件", async t => {
  const f = await fixture(t);
  let expected;
  await assert.rejects(runBackup(f, async batch => {
    expected = batch.id;
    await assert.rejects(runBackup(f, f.send), /EEXIST/);
    throw new Error("remote check failed");
  }), /remote check failed/);
  assert.equal(await readFile(join(f.state, "HEAD"), "utf8"), "GENESIS");
  const extra = join(f.state, "pending", expected, "unwanted");
  await writeFile(extra, marker);
  await assert.rejects(runBackup(f, f.send), /数量/);
  await rm(extra);
  assert.equal(await runBackup(f, f.send), expected);
  assert.deepEqual(await readdir(f.state), ["HEAD"]);
});

test("损坏的轮转包、业务库路径及目录重叠均阻止归档", async t => {
  const f = await fixture(t);
  await assert.rejects(preflight({ ...f, base: f.state }), /隔离/);
  await assert.rejects(runBackup({ ...f, auxiliary: join(f.state, "data.db") }, f.send), /只允许/);
  await writeFile(join(f.caddy, rotated), "not-gzip");
  await assert.rejects(runBackup(f, f.send));
  assert.deepEqual(await readdir(f.state), ["HEAD"]);
  assert.deepEqual(await readdir(f.root), []);
});

test("缺失日志或锚点均不得误报成功", async t => {
  const f = await fixture(t);
  await rm(join(f.caddy, "access-main.log"));
  await assert.rejects(runBackup(f, f.send), /缺失/);
  assert.deepEqual(await readdir(f.state), ["HEAD"]);
  await rm(join(f.state, "HEAD"));
  await assert.rejects(runBackup(f, f.send));
  assert.deepEqual(await readdir(f.root), []);
});

test("传输只走独立远端与密文白名单，非零退出拒绝确认，全程模拟子进程", async () => {
  const args = { config: join(tmpdir(), "mock.conf"), dir: tmpdir(), id: "a".repeat(64), count: 2, remote: "lemo-vault:fixture/offsite" };
  const calls = [];
  const invoke = (bin, argv, options) => {
    assert.equal(bin, "rclone");
    assert.equal(options.shell, false);
    assert.equal(options.windowsHide, true);
    assert.deepEqual(Object.keys(options.env), ["PATH"]);
    assert.equal(options.input, "manifest.json\n0.bin\n1.bin\n");
    calls.push(argv);
    return { status: argv[0] === "copy" ? 0 : 1 };
  };
  await assert.rejects(deliver({ ...args, remote: "oss:business/db" }, invoke), /独立/);
  await assert.rejects(deliver(args, invoke), /回读失败/);
  assert.equal(calls.length, 2);
  assert.ok(calls[0].includes("--immutable") && calls[0].includes("--ignore-existing"));
  assert.deepEqual(calls[1].slice(0, 2), ["check", "--download"]);
});
