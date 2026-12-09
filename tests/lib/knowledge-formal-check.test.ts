import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

/**
 * R2：正式索引前置检查的 fail-closed 自测。
 * 在临时仓库骨架里运行真实脚本：空 files/错误 revision/错误哈希/错误预期都必须非 0。
 */
const repo = resolve(".");
const script = join(repo, "scripts/knowledge-formal-index-check.mjs");
const python = process.env.LEMO_PYTHON || (process.platform === "win32" ? "python" : "python3");
const models = process.env.LEMO_MODEL_DIR || (process.platform === "win32" ? "E:\\LEMO-models" : "/opt/LEMO-models");
const cleanups: string[] = [];
const MANIFEST = {
  name: "bge-small-zh-v1.5",
  revision: "7999e1d3359715c523056ef9478215996d62a620",
  dim: 512,
  license: "MIT",
  files: {
    "model.onnx": "54aabef568089a9ec6aa3256ae9a284c24b449df906d5fb3e3a6bdfd07ba2101",
    "tokenizer.json": "8844e2158f1473ec45388fd3187068c04dad2c3735c6eee28056a55f9aab24b2",
  },
};

afterEach(() => {
  for (const dir of cleanups.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function skeleton(): string {
  const dir = mkdtempSync(join(tmpdir(), "lemo-formal-check-"));
  cleanups.push(dir);
  cpSync(join(repo, "services/knowledge/knowledge"), join(dir, "services/knowledge/knowledge"), { recursive: true });
  cpSync(join(repo, "services/knowledge/corpus"), join(dir, "services/knowledge/corpus"), { recursive: true });
  cpSync(join(repo, "docs/help"), join(dir, "docs/help"), { recursive: true });
  mkdirSync(join(dir, "src/lib/knowledge"), { recursive: true });
  cpSync(join(repo, "src/lib/knowledge/config.ts"), join(dir, "src/lib/knowledge/config.ts"));
  return dir;
}

function run(root: string, args: string[] = []) {
  return spawnSync(process.execPath, [script, "--root", root, ...args], {
    cwd: repo,
    encoding: "utf8",
    timeout: 120_000,
    env: { ...process.env, LEMO_PYTHON: python },
  });
}

function modelFixture(root: string, patch: Record<string, unknown> = {}, files: Record<string, string> = {}): string {
  /* 只放清单与占位文件，不复制 95MB 真权重：任何缺文件/错哈希都必须非 0。 */
  const target = join(root, "bge-small-zh-v1.5");
  mkdirSync(target, { recursive: true });
  const manifest = MANIFEST;
  writeFileSync(join(target, "MANIFEST.json"), JSON.stringify({ ...manifest, ...patch }, null, 2));
  for (const [name, content] of Object.entries(files)) writeFileSync(join(target, name), content);
  return root;
}

describe("R2 正式索引前置检查 fail-closed", () => {
  it("原始仓库检查通过或明确 BLOCKED（不静默通过）", () => {
    const result = run(skeleton(), ["--model-dir", models]);
    if (result.status === 3) {
      expect(result.stderr).toMatch(/BLOCKED/);
    } else if (result.status !== 0) {
      expect(result.stderr).toMatch(/BLOCKED|失败/);
    } else {
      expect(result.stdout).toContain("正式索引前置检查通过");
    }
  }, 60_000);

  it("空 files / 错误 revision / 错误哈希 / 缺失文件均不通过", () => {
    const empty = modelFixture(skeleton(), { files: {} });
    expect(run(empty, ["--model-dir", empty]).status).not.toBe(0);

    const wrongRevision = modelFixture(skeleton(), { revision: "0".repeat(40) });
    expect(run(wrongRevision, ["--model-dir", wrongRevision]).status).not.toBe(0);

    const wrongHash = modelFixture(
      skeleton(),
      {},
      { "model.onnx": "not-the-frozen-weights", "tokenizer.json": "not-the-frozen-tokenizer" },
    );
    const hashResult = run(wrongHash, ["--model-dir", wrongHash]);
    expect(hashResult.status).not.toBe(0);
    expect(hashResult.stderr).toMatch(/哈希不匹配/);

    const missing = modelFixture(skeleton());
    const missingResult = run(missing, ["--model-dir", missing]);
    expect(missingResult.status).not.toBe(0);
    expect(missingResult.stderr).toMatch(/BLOCKED/);
  }, 120_000);

  it("错误冻结预期（config 指纹漂移）不通过", () => {
    const dir = skeleton();
    const configPath = join(dir, "src/lib/knowledge/config.ts");
    const source = readFileSync(configPath, "utf8");
    writeFileSync(
      configPath,
      source.replace(/FROZEN_CONFIG_SHA256\s*=\s*"[a-f0-9]{64}"/, `FROZEN_CONFIG_SHA256 = "${"0".repeat(64)}"`),
    );
    const result = run(dir, ["--model-dir", models]);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("配置指纹不一致");
  });

  it("索引数量/版本不符不通过", () => {
    const dir = skeleton();
    const db = join(dir, "fake.db");
    spawnSync(
      python,
      [
        "-c",
        [
          "import sqlite3, sys",
          "c = sqlite3.connect(sys.argv[1])",
          "c.execute('CREATE TABLE meta(key TEXT PRIMARY KEY, value TEXT)')",
          "c.execute('CREATE TABLE docs(doc_id TEXT, active INT, authorization_status TEXT)')",
          "c.execute('CREATE TABLE chunks(chunk_id TEXT, doc_id TEXT, content_hash TEXT)')",
          "c.execute('CREATE TABLE chunk_vectors(chunk_id TEXT)')",
          `c.execute("INSERT INTO meta VALUES('mode','formal'),('auth_health','ok'),('index_version','idx2.wrong')")`,
          `c.execute("INSERT INTO docs VALUES('d1',1,'approved')")`,
          "c.commit()",
        ].join("\n"),
        db,
      ],
      { encoding: "utf8" },
    );
    const result = run(dir, ["--model-dir", models, "--index", db]);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(/索引文档数|index_version/);
  });
});
