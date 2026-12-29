// 离线国际封装器。仅读已关闭的独立快照，不连接存储、不导出运行库。
import { createPrivateKey, createPublicKey, publicEncrypt, randomBytes } from "node:crypto";
import { lstat, mkdir, mkdtemp, readFile, rename, rm } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { pathToFileURL } from "node:url";
import { digest, encryptFile, regular, requireOk, validId, writeSignedManifest } from "./log-vault.mjs";
import { authorityConfig, verifyPair } from "./international-backup-evidence.mjs";
import { inspectInternational } from "../lib/publication-recovery.mjs";

export const scope = "LEMO-international-community-v1";

export async function privatePath(path, directory = false) {
  requireOk(isAbsolute(path), "需要绝对路径");
  const st = directory ? await lstat(path) : await regular(path);
  requireOk(st.isDirectory() === directory && (process.platform === "win32" || !(st.mode & 0o077)), "需要私有路径");
}

export async function sealInternational(options) {
  const { root, source, sourceDigest, signer, recipient, offline, authority, evidenceDigest } = options;
  requireOk(offline === true && validId(sourceDigest), "需要离线授权和可信快照摘要");
  requireOk(signer?.type === "private" && signer.asymmetricKeyType === "ed25519" &&
    recipient?.type === "public" && recipient.asymmetricKeyType === "rsa" &&
    [3072, 4096].includes(recipient.asymmetricKeyDetails.modulusLength), "密钥角色无效");
  await privatePath(root, true);
  const config = await authorityConfig(authority, evidenceDigest);
  const inputs = [{ path: source, name: "community.db", plaintext: sourceDigest }];
  if (config) inputs.push({ path: config.evidencePath, name: "evidence.db", plaintext: evidenceDigest });
  async function verifyInputs() {
    for (const input of inputs) {
      await regular(input.path);
      requireOk(await digest(input.path) === input.plaintext, "快照摘要不符");
    }
    inspectInternational(source);
    verifyPair(source, config?.evidencePath, config);
  }
  await verifyInputs();
  const work = await mkdtemp(join(root, ".seal-"));
  const key = randomBytes(32);
  try {
    const wrapped = publicEncrypt({ key: recipient, oaepHash: "sha256", oaepLabel: Buffer.from(scope) }, key);
    const files = [];
    for (const { path, name, plaintext } of inputs) {
      const before = await regular(path);
      const entry = await encryptFile(path, name, join(work, files.length + ".bin"), key);
      const after = await regular(path);
      requireOk(["dev", "ino", "ctimeMs", "mtimeMs", "size"].every(k => before[k] === after[k]), "封装期间快照发生变化");
      files.push({ ...entry, plaintext });
    }
    await verifyInputs();
    const body = Buffer.from(JSON.stringify({
      version: config ? 2 : 1, audience: scope, wrapped: wrapped.toString("base64"), keySet: config?.keySet, files,
    }));
    const id = await writeSignedManifest(work, body, signer);
    const batch = join(root, id);
    await mkdir(batch, { mode: 0o700 });
    for (const name of [...files.map((_, i) => i + ".bin"), "manifest.json"]) await rename(join(work, name), join(batch, name));
    return { id, sourceDigest, evidenceDigest };
  } finally {
    key.fill(0);
    await rm(work, { recursive: true, force: true });
  }
}

async function main([root, source, sourceDigest, privatePathName, publicPath, ...extra]) {
  const flag = extra.pop();
  const [authority, evidenceDigest] = extra;
  requireOk([0, 2].includes(extra.length) && flag === "--confirm-offline", "未启用");
  await privatePath(privatePathName);
  const pem = await readFile(publicPath, "utf8");
  requireOk(pem.startsWith("-----BEGIN PUBLIC KEY-----"), "需要恢复公钥");
  const secret = await readFile(privatePathName);
  try {
    return await sealInternational({ root, source, sourceDigest, signer: createPrivateKey(secret),
      recipient: createPublicKey(pem), authority, evidenceDigest, offline: true });
  } finally { secret.fill(0); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).then(result => console.log(JSON.stringify(result))).catch(() => {
    console.error("国际社区离线封装失败，请核对独立快照、摘要与密钥角色。");
    process.exitCode = 1;
  });
}
