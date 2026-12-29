// 仅搬运已封装的国际社区快照。与 log-vault 共用清单封装、摘要和密钥角色，
// 不借用日志签名密钥、日志恢复标签、国内备份远端或生产数据目录。
// publish / fetch <私有工作目录> <可信清单摘要> <国际验签公钥> <专用配置> <桶> [仅 publish 必填的独立国际快照 SHA256] --confirm-private-locked-r2
// restore <私有工作目录> <可信清单摘要> <国际验签公钥> <离线私钥> <同一时点独立快照> --confirm-offline
// disaster <离线目录> <外部批次标识> <国际验签公钥> <离线私钥> <外部明文摘要> --confirm-offline
// 发送目录 <摘要>/ 只含 manifest.json、0.bin 及配对时的 1.bin。回读使用另一目录的 <摘要>/verified/。
// 上传摘要取自受信任的国际离线快照清点记录，禁止从待传包内抄取。传输机无需恢复私钥。
// 仅在独立桶已禁公网、限制写权限并锁定对象、该批费用已批准后确认传输。
import { spawnSync } from "node:child_process";
import { constants, createReadStream, createWriteStream } from "node:fs";
import { copyFile, link, lstat, mkdir, rmdir, mkdtemp, readFile, readdir, rename, rm } from "node:fs/promises";
import { createHash, createDecipheriv, createPrivateKey, createPublicKey, privateDecrypt, verify } from "node:crypto";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import { pathToFileURL } from "node:url";
import { createGunzip } from "node:zlib";
import { scope, privatePath } from "./international-backup-seal.mjs";
import { digest, regular, requireOk, validId } from "./log-vault.mjs";
import { authorityConfig, verifyPair } from "./international-backup-evidence.mjs";
import { inspectInternational, verifyCommunityRecovery } from "../lib/publication-recovery.mjs";

function batchNames(evidenceDigest) {
  if (evidenceDigest === undefined) return ["manifest.json", "0.bin"];
  requireOk(validId(evidenceDigest), "需要独立授权库摘要");
  return ["manifest.json", "0.bin", "1.bin"];
}
const sha = () => createHash("sha256");

function binary(value, size) {
  const bytes = Buffer.from(value, "base64");
  requireOk(bytes.length === size && bytes.toString("base64") === value, "封装字段无效");
  return bytes;
}

// 专用上游签名证明来源和加密操作。不能单凭后缀、文件头或摘要推断密文来源。
async function inspect(dir, id, verifier, evidenceDigest) {
  const names = batchNames(evidenceDigest);
  requireOk((await lstat(dir)).isDirectory() && (await readdir(dir)).length === names.length, "批次目录异常");
  const manifest = join(dir, names[0]);
  requireOk((await regular(manifest)).size <= 16384, "批次大小异常");
  const raw = await readFile(manifest);
  requireOk(sha().update(raw).digest("hex") === id, "清单摘要不符");
  const { body, signature } = JSON.parse(raw);
  const bytes = Buffer.from(body, "base64");
  requireOk(raw.equals(Buffer.from(JSON.stringify({ body: bytes.toString("base64"), signature }))) &&
    verify(null, bytes, verifier, binary(signature, 64)), "国际清单签名不符");
  const { version, audience, wrapped, keySet, files } = JSON.parse(bytes);
  const paired = names.length === 3;
  requireOk(version === (paired ? 2 : 1) && (paired ? validId(keySet) : keySet === undefined) &&
    audience === scope && Array.isArray(files) && files.length === names.length - 1, "非国际社区快照");
  const entries = [];
  for (const [i, file] of files.entries()) {
    const { name, size, iv, tag, digest: checksum, plaintext } = file;
    requireOk(name === (i ? "evidence.db" : "community.db") && Number.isSafeInteger(size) && size > 0 &&
      validId(plaintext) && validId(checksum) && (!i || plaintext === evidenceDigest), "国际快照清单异常");
    binary(iv, 12);
    binary(tag, 16);
    entries.push({ name, size, iv, tag, digest: checksum, plaintext });
  }
  requireOk(bytes.equals(Buffer.from(JSON.stringify({ version, audience, wrapped, keySet, files: entries }))),
    "非规范清单");
  const length = Buffer.from(wrapped, "base64").length;
  requireOk([384, 512].includes(length), "需要国际恢复密钥封装");
  binary(wrapped, length);
  for (const [i, entry] of entries.entries()) {
    const blob = join(dir, names[i + 1]);
    requireOk((await regular(blob)).size > 16, "密文大小异常");
    const header = await Array.fromAsync(createReadStream(blob, { end: 15 }));
    const prefix = Buffer.concat(header).toString("latin1");
    requireOk(!/^(SQLite format 3|PK\x03\x04|\x1f\x8b\x08\x00)/.test(prefix) &&
      await digest(blob) === entry.digest, "原库、明文压缩包或密文损坏");
  }
  return { entries, wrapped, keySet };
}

async function validate(options) {
  const { root, id, verifier } = options;
  requireOk(validId(id) && verifier?.type === "public" && verifier.asymmetricKeyType === "ed25519", "缺少国际可信锚点");
  await privatePath(root, true);
  return join(root, id);
}

// 专用配置只允许一个 Cloudflare R2 远端，拒绝别名、其它服务和自定义上传参数。
async function destination(config, bucket) {
  requireOk(/^lemo-intl-private-[a-z0-9][a-z0-9-]{0,43}[a-z0-9]$/.test(bucket), "需要国际专用私有桶");
  await privatePath(config);
  const lines = (await readFile(config, "utf8")).split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  requireOk(lines.shift() === "# private-bucket=" + bucket && lines.shift() === "[intl-backup]", "需要国际专用远端");
  const fields = new Map();
  for (const line of lines) {
    const pair = /^(type|provider|endpoint|access_key_id|secret_access_key|region)\s*=\s*(\S+)$/.exec(line);
    requireOk(pair && !fields.has(pair[1]), "专用配置无效");
    fields.set(pair[1], pair[2]);
  }
  requireOk(fields.get("type") === "s3" && fields.get("provider") === "Cloudflare" &&
    /^https:\/\/[a-f0-9]{32}(?:\.eu|\.fedramp)?\.r2\.cloudflarestorage\.com$/.test(fields.get("endpoint")) &&
    fields.has("access_key_id") && fields.has("secret_access_key") && (fields.get("region") ?? "auto") === "auto",
    "仅允许独立 R2 配置");
  return "intl-backup:" + bucket + "/international/community/v1/";
}

/** @param {(bin: string, args: string[], opts: import("node:child_process").SpawnSyncOptions & {input: string, windowsHide: true, env: NodeJS.ProcessEnv}) => { status: number | null, error?: Error }} [invoke] */
export async function transfer(options, invoke = spawnSync) {
  const { action, root, id, verifier, config, bucket, confirmed } = options;
  requireOk(confirmed === true && ["publish", "fetch"].includes(action), "传输未启用");
  const local = await validate(options);
  const publish = action === "publish";
  const names = batchNames(options.evidenceDigest);
  const stage = await mkdtemp(join(root, ".transfer-"));
  try {
    if (publish) {
      const { entries: [entry] } = await inspect(local, id, verifier, options.evidenceDigest);
      requireOk(validId(options.sourceDigest) && options.sourceDigest === entry.plaintext, "与独立国际快照不符");
      // 不让 rclone 读取可变的源目录，复制后重新核验本次独占的密文材料。
      for (const name of names) await copyFile(join(local, name), join(stage, name), constants.COPYFILE_EXCL);
      await inspect(stage, id, verifier, options.evidenceDigest);
    } else {
      requireOk(!(await readdir(root)).includes(id), "本地批次已存在");
    }
    const remote = await destination(config, bucket) + id;
    const run = (args, message) => {
      const result = invoke("rclone", [...args, "--config", config, "--s3-no-check-bucket",
        "--retries", "1", "--low-level-retries", "1", "--transfers", "1", "--checkers", "1",
        "--files-from-raw", "-"], {
        input: names.join("\n") + "\n", shell: false, windowsHide: true, timeout: 3600000,
        killSignal: "SIGKILL", stdio: ["pipe", "ignore", "ignore"], env: { PATH: "/usr/local/bin:/usr/bin:/bin" },
      });
      requireOk(!result.error && result.status === 0, message);
    };
    run(["copy", "--immutable", "--ignore-existing", ...(publish ? [stage, remote] : [remote, stage])], "传输失败");
    if (publish) run(["check", "--download", stage, remote], "远端回读失败");
    else {
      await inspect(stage, id, verifier, options.evidenceDigest);
      await mkdir(local, { mode: 0o700 });
      try { await rename(stage, join(local, "verified")); }
      catch (err) { await rmdir(local); throw err; }
    }
    return { id, action };
  } finally { await rm(stage, { recursive: true, force: true }); }
}

export function restore(options) {
  return recover(options, false);
}

// 仅原机不可用时显式选择。双本核验失败绝不自动降级。
export function disaster(options) {
  return recover(options, true);
}

async function recover(options, emergency) {
  const { root, id, verifier, source, recovery, offline } = options;
  requireOk(offline === true, "恢复未启用");
  const batch = await validate(options);
  const dir = join(batch, "verified");
  requireOk((await lstat(batch)).isDirectory(), "需要独立回读批次");
  const config = await authorityConfig(options.authority, options.evidenceDigest);
  const { entries, wrapped, keySet } = await inspect(dir, id, verifier, options.evidenceDigest);
  requireOk(keySet === config?.keySet, "授权公钥组不符");
  const [entry] = entries;
  requireOk(recovery?.type === "private" && recovery.asymmetricKeyType === "rsa" &&
    recovery.asymmetricKeyDetails.modulusLength >= 3072, "恢复密钥无效");
  if (emergency) {
    requireOk(source === undefined && validId(options.sourceDigest) && options.sourceDigest === entry.plaintext,
      "需要独立保管的国际快照摘要");
  } else {
    await regular(source);
    requireOk(await digest(source) === entry.plaintext, "独立快照摘要不符");
    if (config) {
      await regular(config.evidencePath);
      requireOk(await digest(config.evidencePath) === options.evidenceDigest, "独立授权快照摘要不符");
      verifyPair(source, config.evidencePath, config);
    }
  }
  const stage = await mkdtemp(join(root, ".restore-"));
  try {
    const key = privateDecrypt({ key: recovery, oaepHash: "sha256", oaepLabel: Buffer.from(scope) },
      Buffer.from(wrapped, "base64"));
    const target = join(stage, entry.name);
    try {
      for (const [i, entry] of entries.entries()) {
        const path = join(stage, entry.name);
        const decipher = createDecipheriv("aes-256-gcm", key, binary(entry.iv, 12), { authTagLength: 16 });
        decipher.setAAD(Buffer.from(entry.name));
        decipher.setAuthTag(binary(entry.tag, 16));
        await pipeline(createReadStream(join(dir, i + ".bin")), decipher, createGunzip(),
          async function* bounded(chunks) {
            let length = 0;
            for await (const chunk of chunks) {
              length += chunk.length;
              requireOk(length <= entry.size, "解压超出清单大小");
              yield chunk;
            }
          },
          createWriteStream(path, { flags: "wx", mode: 0o600 }));
        requireOk((await regular(path)).size === entry.size && await digest(path) === entry.plaintext, "还原摘要不符");
      }
    } finally { key.fill(0); }
    const counts = inspectInternational(target);
    const evidence = verifyPair(target, join(stage, "evidence.db"), config);
    if (!emergency) requireOk(verifyCommunityRecovery(source, target).ok, "社区恢复核验失败");
    const base = id + (emergency ? ".disaster" : ".verified");
    if (config) {
      // 两库同批校验，同一次目录改名交付。禁止出现只有一库的恢复结果。
      const dest = join(root, base);
      await mkdir(dest, { mode: 0o700 });
      try { await rename(stage, join(dest, "paired")); }
      catch (err) { await rmdir(dest); throw err; }
    } else {
      const file = base + ".db";
      const files = await readdir(root);
      requireOk(!["-wal", "-shm", "-journal"].some(s => files.includes(file + s)), "恢复目标存在旁文件");
      await link(target, join(root, file));
    }
    return { id, restored: true, sourceCompared: !emergency, ...counts, evidence,
      embeddedMediaChecked: counts.attachments > 0, remoteObjectsChecked: false };
  } finally { await rm(stage, { recursive: true, force: true }); }
}

async function main([action, root, id, publicPath, first, second, ...args]) {
  const flag = args.pop();
  const sourceDigest = action === "publish" ? args.shift() : undefined;
  const offline = ["restore", "disaster"].includes(action) && flag === "--confirm-offline";
  const confirmed = ["publish", "fetch"].includes(action) && flag === "--confirm-private-locked-r2";
  requireOk((offline && [0, 2].includes(args.length)) || (confirmed && args.length <= 1), "未明确启用");
  const [authority, evidenceDigest] = offline ? args : [undefined, ...args];
  const pem = await readFile(publicPath, "utf8");
  requireOk(pem.startsWith("-----BEGIN PUBLIC KEY-----"), "需要验签公钥");
  const verifier = createPublicKey(pem);
  if (!offline) return transfer({ root, id, verifier, action, config: first, bucket: second, confirmed, sourceDigest, evidenceDigest });
  await privatePath(first);
  const secret = await readFile(first);
  try {
    const options = { root, id, verifier, recovery: createPrivateKey(secret), offline, authority, evidenceDigest };
    if (action === "disaster") return await disaster({ ...options, sourceDigest: second });
    return await restore({ ...options, source: second });
  }
  finally { secret.fill(0); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).then(result => console.log(JSON.stringify(result))).catch(() => {
    console.error("国际快照操作失败，请核对离线材料、专用配置与授权。");
    process.exitCode = 1;
  });
}
