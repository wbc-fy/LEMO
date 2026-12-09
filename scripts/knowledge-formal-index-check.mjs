#!/usr/bin/env node
/**
 * P2-F2 前置闸门：正式索引/冻结 Hybrid v4 的可构建性检查（只读）。
 *
 * 检查：
 * 1. 20 篇正式语料授权字段（approved/license/scope）与逐字节 SHA-256；
 * 2. models/MANIFEST.json 与权重文件存在且 SHA-256 匹配；
 * 3. 冻结预期配置/引擎/索引版本是否由环境显式声明。
 *
 * 退出码：0 = 可继续构建；3 = BLOCKED（缺权重/清单）；1 = 校验失败。
 * 本脚本**不下载**任何模型、不修改授权哈希、不写索引。
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const authPath = path.join(root, "services/knowledge/corpus/authorizations.json");
const manifestPath = path.join(root, "services/knowledge/models/MANIFEST.json");
const allowedLicenses = new Set(["project", "licensed", "public-domain"]);
const requiredScope = "public-user-help";

function sha256(file) {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}

function sha256Text(text) {
  return createHash("sha256").update(Buffer.from(text, "utf8")).digest("hex");
}

const failures = [];
let lineEndingBlocked = 0;
const auth = JSON.parse(readFileSync(authPath, "utf8"));
if (!Array.isArray(auth.records) || auth.records.length !== 20) {
  failures.push(`授权清单记录数异常：${auth.records?.length ?? "?"}`);
}
for (const record of auth.records ?? []) {
  if (record.approved !== true) failures.push(`${record.source_id}: approved != true`);
  if (!allowedLicenses.has(record.license)) failures.push(`${record.source_id}: license=${record.license}`);
  if (record.scope !== requiredScope) failures.push(`${record.source_id}: scope=${record.scope}`);
  const file = path.join(root, record.source_id);
  if (!existsSync(file)) {
    failures.push(`${record.source_id}: 文件缺失`);
    continue;
  }
  const raw = sha256(file);
  if (raw === record.content_sha256) continue;
  /* 平台行尾诊断：授权哈希若等于 CRLF 归一化后的哈希，说明 Linux LF 检出与授权字节不一致。 */
  const text = readFileSync(file, "utf8");
  const crlf = text.replace(/\r\n/g, "\n").replace(/\n/g, "\r\n");
  if (sha256Text(crlf) === record.content_sha256) {
    lineEndingBlocked += 1;
  } else {
    failures.push(`${record.source_id}: SHA-256 不匹配（原授权字节/内容被改动）`);
  }
}
if (failures.length) {
  console.error("✗ 正式语料授权/字节校验失败：");
  for (const failure of failures) console.error(` - ${failure}`);
  process.exit(1);
}
if (lineEndingBlocked > 0) {
  console.error(
    `BLOCKED：${lineEndingBlocked}/20 篇语料的授权哈希是 CRLF 字节，当前检出为 LF；` +
      "无法按原授权字节构建正式索引。",
  );
  console.error("需要所有者授权选择其一：统一仓库行尾为 CRLF（不改内容/哈希）、或重新授权 LF 字节哈希。");
  console.error("不得擅自修改哈希、放宽校验或把模型文件提交仓库。");
  process.exit(3);
}
console.log(`✓ 20 篇正式语料授权字段与逐字节 SHA-256 通过`);

if (!existsSync(manifestPath)) {
  console.error("BLOCKED：缺少 services/knowledge/models/MANIFEST.json 与真实 ONNX 权重。");
  console.error("需要所有者授权提供与冻结 revision 一致的模型权重/许可，再在 Linux 构建正式索引；");
  console.error("不得下载未授权权重、修改授权哈希或把模型文件提交仓库。");
  process.exit(3);
}

const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
for (const key of ["name", "revision", "dim", "license", "files"]) {
  if (!(key in manifest)) failures.push(`MANIFEST 缺字段 ${key}`);
}
for (const [name, digest] of Object.entries(manifest.files ?? {})) {
  const file = path.join(root, "services/knowledge/models", name);
  if (!existsSync(file)) failures.push(`模型文件缺失：${name}`);
  else if (sha256(file) !== digest) failures.push(`模型文件哈希不匹配：${name}`);
}
if (failures.length) {
  console.error("✗ 模型清单校验失败：");
  for (const failure of failures) console.error(` - ${failure}`);
  process.exit(1);
}
console.log(
  `✓ 模型清单通过（${manifest.name}@${manifest.revision}, dim=${manifest.dim}, license=${manifest.license}）`,
);
const expected = {
  engine: process.env.LEMO_KNOWLEDGE_EXPECT_ENGINE || "hybrid",
  configSha256: process.env.LEMO_KNOWLEDGE_EXPECT_CONFIG_SHA256 || "",
  indexVersion: process.env.LEMO_KNOWLEDGE_EXPECT_INDEX_VERSION || "",
};
if (!expected.configSha256 || !expected.indexVersion) {
  console.error("BLOCKED：未显式设置冻结的 config SHA 与 index version；不能冒充正式索引。");
  process.exit(3);
}
console.log(`✓ 冻结预期：engine=${expected.engine} config=${expected.configSha256} index=${expected.indexVersion}`);
