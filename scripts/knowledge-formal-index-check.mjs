#!/usr/bin/env node
/**
 * P2-F / R2：正式索引前置检查（只读、fail-closed）。
 *
 * 核对顺序：
 * 1. 20 篇正式语料授权字段 + **原授权字节** SHA-256（跨平台：路径由仓库根解析）；
 * 2. 模型目录（显式 `--model-dir` / `LEMO_MODEL_DIR` / 默认 `E:\LEMO-models` / 仓库 `services/knowledge/models`）；
 * 3. 直接以 Python `knowledge.frozen` 为冻结身份真相源：name/commit/revision/dim/license/
 *    必需文件/每个文件的 SHA-256；
 * 4. 模型清单 MANIFEST.json 只作辅助：其自声明哈希必须与 frozen 一致，**不能**代替 frozen；
 * 5. Hybrid v4 配置指纹、正式 index_version（若有 `--index`，同时校验库内文档/切片/向量数与版本）。
 *
 * 退出码：0 通过；1 校验失败（内容/哈希/身份错误）；3 BLOCKED（缺文件、缺授权、环境不具备）。
 * 不下载模型、不修改授权哈希、不写索引。
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const defaultRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
/** `--root` 只用于隔离自测（复制仓库骨架后验证 fail-closed）；不改变冻结身份来源。 */
const root = path.resolve(arg("--root") ?? defaultRoot);
const failures = [];
const blocked = [];
const notes = [];

function sha256(file) {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}

function arg(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

const authPath = path.join(root, "services/knowledge/corpus/authorizations.json");
const allowedLicenses = new Set(["project", "licensed", "public-domain"]);
const requiredScope = "public-user-help";
const expectedDocCount = 20;

/* ---------------- 1. 语料授权与字节 ---------------- */
const auth = JSON.parse(readFileSync(authPath, "utf8"));
if (!Array.isArray(auth.records) || auth.records.length !== expectedDocCount) {
  failures.push(`授权清单记录数异常：${auth.records?.length ?? "?"}（期望 ${expectedDocCount}）`);
}
let lineEndingBlocked = 0;
for (const record of auth.records ?? []) {
  if (record.approved !== true) failures.push(`${record.source_id}: approved != true`);
  if (!allowedLicenses.has(record.license)) failures.push(`${record.source_id}: license=${record.license}`);
  if (record.scope !== requiredScope) failures.push(`${record.source_id}: scope=${record.scope}`);
  if (!/^[a-f0-9]{64}$/.test(String(record.content_sha256))) failures.push(`${record.source_id}: 授权哈希格式错误`);
  const file = path.join(root, record.source_id);
  if (!existsSync(file)) {
    failures.push(`${record.source_id}: 文件缺失`);
    continue;
  }
  if (sha256(file) === record.content_sha256) continue;
  const text = readFileSync(file, "utf8");
  const crlf = text.replace(/\r\n/g, "\n").replace(/\n/g, "\r\n");
  if (createHash("sha256").update(Buffer.from(crlf, "utf8")).digest("hex") === record.content_sha256) {
    lineEndingBlocked += 1;
  } else {
    failures.push(`${record.source_id}: SHA-256 不匹配（内容或授权字节被改动）`);
  }
}
if (lineEndingBlocked > 0) {
  blocked.push(
    `${lineEndingBlocked}/${expectedDocCount} 篇语料当前检出为 LF，而授权哈希基于 CRLF；` +
      "需要 .gitattributes 固定 docs/help/*.md 为 CRLF（方案 A）或所有者重新授权 LF 哈希",
  );
}
if (failures.length === 0 && lineEndingBlocked === 0) {
  console.log(`✓ 20 篇正式语料授权字段与原始授权字节 SHA-256 通过`);
}

/* ---------------- 2. Python 冻结身份 ---------------- */
const python = process.env.LEMO_PYTHON || (process.platform === "win32" ? "python" : "python3");
const probe = spawnSync(
  python,
  [
    "-c",
    [
      "import json, sys",
      "sys.path.insert(0, 'services/knowledge')",
      "from knowledge import frozen, config",
      "print(json.dumps({",
      "  'model': frozen.DEFAULT_MODEL,",
      "  'params': frozen.FROZEN_PARAMS,",
      "  'engine': frozen.FROZEN_PARAMS['engine_default'],",
      "  'config_version': frozen.RETRIEVAL_CONFIG_VERSION,",
      "  'config_fingerprint': frozen.config_fingerprint(),",
      "  'index_format': config.FORMAT_VERSION,",
      "}, ensure_ascii=False))",
    ].join("\n"),
  ],
  { cwd: root, encoding: "utf8", timeout: 60_000 },
);
if (probe.status !== 0) {
  blocked.push(`无法读取 Python 冻结身份（${python}）：${(probe.stderr || probe.stdout || "").trim().slice(0, 400)}`);
}
let frozen = null;
let expected = null;
if (probe.status === 0) {
  try {
    frozen = JSON.parse(probe.stdout.trim().split("\n").at(-1));
  } catch {
    blocked.push("Python 冻结身份输出不是合法 JSON");
  }
}
const ts = readFileSync(path.join(root, "src/lib/knowledge/config.ts"), "utf8");
const tsFrozen = {
  configSha256: /FROZEN_CONFIG_SHA256\s*=\s*"([a-f0-9]{64})"/.exec(ts)?.[1] ?? "",
  indexVersion: /FROZEN_INDEX_VERSION\s*=\s*"([^"]+)"/.exec(ts)?.[1] ?? "",
  engine: /FROZEN_ENGINE\s*=\s*"([^"]+)"/.exec(ts)?.[1] ?? "",
};
if (frozen) {
  const model = frozen.model;
  if (model.name !== "bge-small-zh-v1.5") failures.push(`冻结模型 name=${model.name}`);
  if (model.dim !== 512) failures.push(`冻结模型 dim=${model.dim}（期望 512）`);
  if (model.license !== "MIT") failures.push(`冻结模型 license=${model.license}（期望 MIT）`);
  if (!/^[a-f0-9]{40}$/.test(String(model.commit))) failures.push(`冻结模型 commit 格式错误：${model.commit}`);
  if (frozen.engine !== "hybrid") failures.push(`冻结 engine=${frozen.engine}（期望 hybrid）`);
  if (frozen.config_version !== "v4") failures.push(`冻结配置版本=${frozen.config_version}（期望 v4）`);
  if (frozen.index_format !== "2") failures.push(`冻结索引 format=${frozen.index_format}（期望 2）`);
  expected = {
    modelRevision: model.revision,
    files: model.files_sha256 ?? {},
    configSha256: frozen.config_fingerprint?.retrieval_config_sha256 ?? "",
    indexVersion: tsFrozen.indexVersion,
  };
  if (Object.keys(expected.files).length === 0) failures.push("frozen.DEFAULT_MODEL.files_sha256 为空");
  if (tsFrozen.configSha256 !== expected.configSha256) {
    failures.push(`Hybrid v4 配置指纹不一致：TS=${tsFrozen.configSha256} Python=${expected.configSha256}`);
  }
  if (tsFrozen.engine !== frozen.engine) failures.push(`TS/Python engine 不一致：${tsFrozen.engine} vs ${frozen.engine}`);
  /* R4：冻结验收参数（不接受更宽松配置冒充验收）。 */
  const acceptance = {
    engine_default: "hybrid",
    top_k_default: 5,
    retrieval_timeout_ms: 800,
    embed_workers: 1,
    embed_queue: 2,
  };
  for (const [key, value] of Object.entries(acceptance)) {
    if (frozen.params?.[key] !== value) {
      failures.push(`冻结验收参数 ${key}=${frozen.params?.[key]}（期望 ${value}）`);
    }
  }
  const tsKnowledge = readFileSync(path.join(root, "src/lib/knowledge/config.ts"), "utf8");
  if (!/DEFAULT_TIMEOUT_MS\s*=\s*1500/.test(tsKnowledge)) failures.push("知识回合总预算不是 1500ms");
  if (!/DEFAULT_TOP_K\s*=\s*5/.test(tsKnowledge)) failures.push("知识 TopK 不是 5");
  if (!expected.indexVersion) failures.push("src/lib/knowledge/config.ts 缺少 FROZEN_INDEX_VERSION");
  else if (!expected.indexVersion.startsWith(`idx2.${expected.modelRevision}.`)) {
    failures.push(`冻结 index_version 与模型 revision 不一致：${expected.indexVersion}`);
  }
}

/* ---------------- 3. 模型目录与冻结文件 ---------------- */
const candidates = [
  arg("--model-dir"),
  process.env.LEMO_MODEL_DIR,
  process.platform === "win32" ? "E:\\LEMO-models" : "/opt/LEMO-models",
  path.join(root, "services/knowledge/models"),
].filter(Boolean);
const modelDir = candidates.find((dir) => existsSync(path.join(dir, "bge-small-zh-v1.5"))) ?? null;
if (!modelDir) {
  blocked.push(`未找到模型目录（候选：${candidates.join(", ")}）；可用 --model-dir 或 LEMO_MODEL_DIR 指定`);
} else {
  const dir = path.join(modelDir, "bge-small-zh-v1.5");
  notes.push(`模型目录：${dir}`);
  if (expected) {
    for (const [file, digest] of Object.entries(expected.files)) {
      const target = path.join(dir, file);
      if (!existsSync(target)) {
        blocked.push(`冻结模型文件缺失：${file}`);
        continue;
      }
      if (sha256(target) !== digest) failures.push(`冻结模型文件哈希不匹配：${file}`);
    }
    const manifestFile = path.join(dir, "MANIFEST.json");
    if (!existsSync(manifestFile)) {
      blocked.push("缺少 MANIFEST.json（仅辅助校验，但构建流程要求）");
    } else {
      const manifest = JSON.parse(readFileSync(manifestFile, "utf8"));
      if (manifest.name !== frozen.model.name) failures.push(`MANIFEST name=${manifest.name}`);
      if (manifest.revision !== frozen.model.commit) {
        failures.push(`MANIFEST revision=${manifest.revision}（冻结 commit=${frozen.model.commit}）`);
      }
      if (manifest.dim !== 512) failures.push(`MANIFEST dim=${manifest.dim}`);
      if (manifest.license !== "MIT") failures.push(`MANIFEST license=${manifest.license}`);
      for (const [file, digest] of Object.entries(expected.files)) {
        if (manifest.files?.[file] !== digest) {
          failures.push(`MANIFEST 自声明哈希与 frozen 不一致：${file}（不能只信清单）`);
        }
      }
    }
    if (failures.length === 0) console.log(`✓ 冻结模型身份与文件 SHA-256 通过（${modelDir}）`);
  }
}

/* ---------------- 4. 可选：已构建索引校验 ---------------- */
const indexFile = arg("--index");
if (indexFile) {
  const script = [
    "import json, sqlite3, sys",
    "sys.path.insert(0, 'services/knowledge')",
    "from knowledge import version",
    "conn = sqlite3.connect(sys.argv[1])",
    "meta = dict(conn.execute('SELECT key, value FROM meta').fetchall())",
    "docs = conn.execute(\"SELECT COUNT(*) FROM docs WHERE active = 1 AND authorization_status = 'approved'\").fetchone()[0]",
    "chunks = conn.execute('SELECT COUNT(*) FROM chunks').fetchone()[0]",
    "vectors = conn.execute('SELECT COUNT(*) FROM chunk_vectors').fetchone()[0]",
    "print(json.dumps({",
    "  'meta': meta,",
    "  'docs': docs, 'chunks': chunks, 'vectors': vectors,",
    "  'computed_index_version': version.compute_index_version(conn, meta.get('model', '')),",
    "}, ensure_ascii=False))",
  ].join("\n");
  const result = spawnSync(python, ["-c", script, path.resolve(indexFile)], {
    cwd: root,
    encoding: "utf8",
    timeout: 120_000,
  });
  if (result.status !== 0) {
    failures.push(`索引校验失败：${(result.stderr || result.stdout || "").trim().slice(0, 400)}`);
  } else {
    const info = JSON.parse(result.stdout.trim().split("\n").at(-1));
    if (info.meta?.mode !== "formal") failures.push(`索引 mode=${info.meta?.mode}（期望 formal）`);
    if (info.meta?.auth_health !== "ok") failures.push(`auth_health=${info.meta?.auth_health}（期望 ok）`);
    if (info.docs !== 20) failures.push(`索引文档数=${info.docs}（期望 20）`);
    if (info.chunks !== 59) failures.push(`索引切片数=${info.chunks}（期望 59）`);
    if (info.vectors !== 59) failures.push(`索引向量数=${info.vectors}（期望 59）`);
    if (info.meta?.index_version !== info.computed_index_version) {
      failures.push("库内 index_version 与重算值不一致");
    }
    if (expected && info.meta?.index_version !== expected.indexVersion) {
      failures.push(`正式 index_version 不一致：${info.meta?.index_version} != ${expected.indexVersion}`);
    }
    if (failures.length === 0) {
      console.log(
        `✓ 正式索引：docs=${info.docs} chunks=${info.chunks} vectors=${info.vectors} ` +
          `mode=${info.meta?.mode} auth_health=${info.meta?.auth_health} index=${info.meta?.index_version}`,
      );
    }
  }
}

/* ---------------- 结果 ---------------- */
for (const note of notes) console.log(`· ${note}`);
if (failures.length > 0) {
  console.error("✗ 正式索引前置检查失败：");
  for (const failure of failures) console.error(` - ${failure}`);
  process.exit(1);
}
if (blocked.length > 0) {
  console.error("BLOCKED：");
  for (const item of blocked) console.error(` - ${item}`);
  process.exit(3);
}
console.log("✓ 正式索引前置检查通过");
