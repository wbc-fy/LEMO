// 归档和离线验签。这里没有网络或生产默认路径。密钥由调用者显式提供。
import { constants, createReadStream, createWriteStream } from "node:fs";
import { lstat, mkdir, mkdtemp, open, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { backup, DatabaseSync } from "node:sqlite";
import {
  createCipheriv, createDecipheriv, createHash, publicEncrypt, privateDecrypt,
  randomBytes, sign, verify, constants as crypto,
} from "node:crypto";
import { pipeline } from "node:stream/promises";
import { Writable } from "node:stream";
import { createGzip, createGunzip } from "node:zlib";

const sha = () => createHash("sha256");
const fileMode = { mode: 0o600, flag: "wx" };
const label = Buffer.from("LEMO-log-vault-v1");
const rotated = /^access-(main|api)-\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d\.\d{3}(?:Z|[+-]\d{4})?\.log(?:\.gz)?$/;
const required = ["auxiliary.db", "access-api.log", "access-main.log"];
export const validId = value => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
const validName = name => typeof name === "string" && (required.includes(name) || rotated.test(name));

export function requireOk(condition, message) {
  if (!condition) throw new Error(message);
}

export async function regular(file) {
  const st = await lstat(file);
  requireOk(st.isFile() && !st.isSymbolicLink() && st.nlink === 1, "拒绝链接或非普通文件");
  return st;
}

export async function digest(file) {
  const hash = sha();
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest("hex");
}

function envelope(key) {
  requireOk(key.asymmetricKeyType === "rsa" && key.asymmetricKeyDetails.modulusLength >= 3072, "恢复密钥类型不符");
  return { key, oaepHash: "sha256", oaepLabel: label, padding: crypto.RSA_PKCS1_OAEP_PADDING };
}

function inspectDatabase(file) {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    requireOk(db.prepare("PRAGMA integrity_check").get().integrity_check === "ok", "日志库完整性检查失败");
    requireOk(db.prepare("SELECT 1 FROM _logs LIMIT 1").get(), "日志库为空");
  } finally { db.close(); }
}

async function snapshot(source, target) {
  requireOk(basename(source) === "auxiliary.db", "只允许后端日志库");
  await regular(source);
  const db = new DatabaseSync(source, { readOnly: true });
  try { await backup(db, target, { rate: 256 }); }
  finally { db.close(); }
  inspectDatabase(target);
}

async function checkCompressed(file) {
  await pipeline(createReadStream(file), createGunzip(), new Writable({ write(chunk, enc, done) { done(); } }));
}

async function accessFiles(dir) {
  const names = (await readdir(dir)).filter(name => /^access-(main|api)[.-]/.test(name)).sort();
  requireOk(names.every(validName) && required.slice(1).every(n => names.includes(n)), "访问日志缺失或轮转文件格式异常");
  return names;
}

// 只读打开固定长度前缀。允许活动文件继续追加，拒绝轮转替换和截断。
export async function encryptFile(source, name, target, key) {
  const st = await regular(source);
  requireOk(st.size > 0, "不归档空日志");
  const fd = await open(source, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    const current = await fd.stat();
    requireOk(current.dev === st.dev && current.ino === st.ino, "采样时文件已替换");
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    cipher.setAAD(Buffer.from(name));
    const input = fd.createReadStream({ end: st.size - 1, autoClose: false });
    await pipeline(input, createGzip({ level: 2 }), cipher, createWriteStream(target, { flags: "wx", mode: 0o600 }));
    const after = await regular(source);
    requireOk(input.bytesRead === st.size && after.ino === st.ino && after.dev === st.dev && after.size >= st.size,
      "日志轮转或截断，请重新采样");
    return { name, size: st.size, iv: iv.toString("base64"), tag: cipher.getAuthTag().toString("base64"),
      digest: await digest(target) };
  } finally { await fd.close(); }
}

// 共享外层编码。日志和国际社区分别校验自己的正文、文件范围与密钥用途。
export async function writeSignedManifest(dir, body, signer) {
  const manifest = Buffer.from(JSON.stringify({ body: body.toString("base64"), signature: sign(null, body, signer).toString("base64") }));
  requireOk(manifest.length <= 8 * 1024 * 1024, "清单超限");
  await writeFile(join(dir, "manifest.json"), manifest, fileMode);
  return sha().update(manifest).digest("hex");
}

export async function seal({ auxiliary, caddy, work, previous, signer, recipient }) {
  requireOk(previous === "GENESIS" || validId(previous), "缺少可信前序锚点");
  requireOk(signer.asymmetricKeyType === "ed25519" && recipient.type === "public", "密钥角色错误");
  requireOk((await lstat(caddy)).isDirectory(), "访问日志目录无效");
  const secret = randomBytes(32);
  try {
    const wrapped = publicEncrypt(envelope(recipient), secret).toString("base64");
    await snapshot(auxiliary, join(work, "auxiliary.db"));
    const access = await accessFiles(caddy);
    const dir = join(work, "encrypted");
    await mkdir(dir, { mode: 0o700 });
    const files = [];
    for (const name of ["auxiliary.db", ...access]) {
      const source = join(name === "auxiliary.db" ? work : caddy, name);
      if (name.endsWith(".gz")) await checkCompressed(source);
      files.push(await encryptFile(source, name, join(dir, files.length + ".bin"), secret));
    }
    requireOk(JSON.stringify(access) === JSON.stringify(await accessFiles(caddy)), "归档期间发生轮转");
    const body = Buffer.from(JSON.stringify({ version: 1, previous, at: new Date().toISOString(), wrapped, files }));
    return await writeSignedManifest(dir, body, signer);
  } finally { secret.fill(0); }
}

export async function verifyBatch(dir, id, verifier) {
  requireOk(validId(id) && verifier.asymmetricKeyType === "ed25519" && verifier.type === "public", "缺少可信验签参数");
  requireOk((await lstat(dir)).isDirectory(), "批次目录无效");
  const file = join(dir, "manifest.json");
  requireOk((await regular(file)).size <= 8 * 1024 * 1024, "清单超限");
  const manifest = await readFile(file);
  requireOk(sha().update(manifest).digest("hex") === id, "清单不匹配");
  const { body, signature } = JSON.parse(manifest);
  const bytes = Buffer.from(body, "base64");
  requireOk(verify(null, bytes, verifier, Buffer.from(signature, "base64")), "签名不匹配");
  const data = JSON.parse(bytes);
  requireOk(data.version === 1 && (data.previous === "GENESIS" || validId(data.previous)), "版本或链错误");
  const names = data.files.map(f => f.name);
  requireOk(names.every(validName) && new Set(names).size === names.length && required.every(n => names.includes(n)),
    "日志清单范围异常");
  requireOk((await readdir(dir)).length === names.length + 1, "密文数量不符");
  for (const [i, entry] of data.files.entries()) {
    const target = join(dir, i + ".bin");
    await regular(target);
    requireOk(await digest(target) === entry.digest, "密文被修改");
  }
  return data;
}

// 只从外部保管的锚点向前遍历，不根据目录排序猜测最新批次。
export async function audit(root, head, verifier, stop = "GENESIS") {
  const seen = new Set();
  requireOk(validId(head) && head !== stop, "缺少待核验批次");
  while (head !== stop) {
    requireOk(validId(head) && !seen.has(head), "链断裂或回退");
    seen.add(head);
    head = (await verifyBatch(join(root, head), head, verifier)).previous;
  }
  return seen.size;
}

export async function restore({ root, id, verifier, recovery, parent }) {
  requireOk(validId(id), "缺少可信恢复锚点");
  const dir = join(root, id);
  const data = await verifyBatch(dir, id, verifier);
  const secret = privateDecrypt(envelope(recovery), Buffer.from(data.wrapped, "base64"));
  let tmp;
  try {
    tmp = await mkdtemp(join(parent, ".restore-"));
    for (const [i, f] of data.files.entries()) {
      const decipher = createDecipheriv("aes-256-gcm", secret, Buffer.from(f.iv, "base64"), { authTagLength: 16 });
      decipher.setAAD(Buffer.from(f.name));
      decipher.setAuthTag(Buffer.from(f.tag, "base64"));
      const target = join(tmp, f.name);
      await pipeline(createReadStream(join(dir, i + ".bin")), decipher, createGunzip(),
        createWriteStream(target, { flags: "wx", mode: 0o600 }));
      requireOk((await regular(target)).size === f.size, "还原长度不符");
      if (f.name.endsWith(".gz")) await checkCompressed(target);
    }
    inspectDatabase(join(tmp, "auxiliary.db"));
    // 只返回新建目录，不向运行库或已有路径写入任何文件。
    const dest = await mkdtemp(join(parent, "verified-"));
    try { await rename(tmp, join(dest, "logs")); }
    catch (err) { await rm(dest, { recursive: true, force: true }); throw err; }
    tmp = undefined;
    return join(dest, "logs");
  } finally {
    secret.fill(0);
    if (tmp) await rm(tmp, { recursive: true, force: true });
  }
}
