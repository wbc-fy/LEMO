#!/usr/bin/env node
/**
 * P4 身份映射审计（只读、离线）
 *
 * 目的：上线前把「站内 kits / build_models」与「P3 模型档案（models）」的身份归一
 * 一次性对账，输出匹配 / 未匹配 / 歧义三组，最多各 20 条样例。
 *
 * 硬约束：
 * - 只读命令行指定的本地 JSON；不连接任何后端、不访问网络、不写库、不写文件。
 * - 不内置任何“真实匹配数量”：所有统计都从当次快照现算。
 * - build_models 只做参考核对（modelId ↔ kits.legacyId），**不能当成套件身份**
 *   （2026-12-13 P4 适配隔离审计口径）。
 *
 * 用法见 --help。
 */

import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { relative, resolve } from "node:path";

const DEFAULT_SNAPSHOTS = [
  "docs/models/batch-1.json",
  "docs/models/batch-2.json",
  "docs/models/batch-3.json",
  "docs/models/batch-4.json",
];
const MAX_SAMPLES = 20;

const HELP = `P4 身份映射审计（只读、离线）

用法：
  node scripts/partfit-identity-audit.mjs [--snapshot <file>]... [--json]

参数：
  -s, --snapshot <file>  本地 JSON 快照；可重复。缺省依次尝试
                         docs/models/batch-1.json … batch-4.json。
      --json             输出机器可读 JSON（默认打印分组统计与样例）
  -h, --help             显示本帮助

快照形状：
  { "kits": [...], "build_models": [...], "models": [...] }
  - kits          站内 kits 集合导出（id/name/brand/grade/scale/legacyId；
                  P3 迁移后可能带 canonicalId/itemNo/aliases）
  - build_models  站内展示层 CMS 导出（modelId/name/...）；只做参考核对，不当套件身份
  - models        P3 模型档案数组（可选；canonicalId/itemNo/name/nameZh/nameEn/nameJa/aliases）
  也接受「只含 models 数组」的裸数组文件。

归一与匹配口径：
  - 两侧都按 canonicalId > itemNo/legacyId > 名称 > 别名 提取身份键；
  - 键归一化 = NFKC + 小写 + 去掉空白与标点符号；
  - 只做确定性精确匹配（不猜、不做拼音/模糊同义词），同分多候选一律记歧义；
  - 退出码：0 成功；2 参数/文件/JSON 错误。
`;

function fail(message) {
  console.error(`[partfit-identity-audit] ${message}`);
  process.exit(2);
}

function text(value) {
  return typeof value === "string" ? value.trim() : "";
}

function isRecord(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function parseArgs(argv) {
  const options = { snapshots: [], json: false, help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--help" || arg === "-h") {
      options.help = true;
    } else if (arg === "--json") {
      options.json = true;
    } else if (arg === "--snapshot" || arg === "-s") {
      const value = argv[index + 1];
      if (!value) fail(`${arg} 需要一个文件路径`);
      options.snapshots.push(value);
      index += 1;
    } else if (arg.startsWith("--snapshot=")) {
      const value = arg.slice("--snapshot=".length);
      if (!value) fail("--snapshot= 需要一个文件路径");
      options.snapshots.push(value);
    } else {
      fail(`未知参数：${arg}（用 --help 查看用法）`);
    }
  }
  return options;
}

function displayPath(absolutePath) {
  const rel = relative(process.cwd(), absolutePath);
  return rel && !rel.startsWith("..") ? rel : absolutePath;
}

function readSnapshot(path) {
  const absolute = resolve(process.cwd(), path);
  if (!existsSync(absolute)) fail(`快照不存在：${path}`);
  const raw = readFileSync(absolute, "utf8");
  let data;
  try {
    data = JSON.parse(raw);
  } catch (error) {
    fail(`快照不是合法 JSON：${path}（${error instanceof Error ? error.message : String(error)}）`);
  }
  return {
    path: displayPath(absolute),
    sha256_16: createHash("sha256").update(raw).digest("hex").slice(0, 16),
    data,
  };
}

function collectRows(snapshot, key) {
  const data = snapshot.data;
  if (Array.isArray(data)) return key === "models" ? data : [];
  if (!isRecord(data)) fail(`快照顶层必须是对象或数组：${snapshot.path}`);
  const value = data[key];
  if (value === undefined) return [];
  if (!Array.isArray(value)) fail(`快照 ${snapshot.path} 的 ${key} 必须是数组`);
  return value;
}

function loadSnapshots(paths) {
  const files = paths.map(readSnapshot);
  const merged = { kits: [], build_models: [], models: [] };
  const invalid = { kits: 0, build_models: 0, models: 0 };
  for (const file of files) {
    for (const key of ["kits", "build_models", "models"]) {
      for (const row of collectRows(file, key)) {
        if (isRecord(row)) merged[key].push(row);
        else invalid[key] += 1;
      }
    }
  }
  return { files, merged, invalid };
}

/* ---------- 归一 ---------- */

/** NFKC + 小写 + 去空白/标点/符号：中英日混排与全半角写法落到同一个比较面。 */
function norm(value) {
  return text(value)
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, "");
}

function listValues(value) {
  if (Array.isArray(value)) return value.filter((item) => typeof item === "string");
  if (typeof value === "string") return value.split(/[,，;；、\n]+/);
  return [];
}

/**
 * 身份键：canonicalId > itemNo > legacyId > 名称 > 别名。
 * 刻意不收 modelId：build_models 的 modelId 是展示层资源键，不能当套件身份。
 */
function identityKeys(row) {
  const keys = new Map();
  const add = (value, weight, field) => {
    for (const item of listValues(value)) {
      const key = norm(item);
      if (key.length < 2) continue;
      const previous = keys.get(key);
      if (!previous || weight > previous.weight) keys.set(key, { weight, field });
    }
  };
  add(row.canonicalId ?? row.canonical_id, 100, "canonicalId");
  add(row.itemNo ?? row.item_no ?? row.itemNumber ?? row.item_number, 80, "itemNo");
  add(row.legacyId ?? row.legacy_id, 70, "legacyId");
  add(row.name, 40, "name");
  add(row.nameZh ?? row.name_zh, 38, "name");
  add(row.nameEn ?? row.name_en, 36, "name");
  add(row.nameJa ?? row.name_ja, 34, "name");
  add(row.aliases ?? row.alias, 30, "alias");
  return [...keys.entries()].map(([key, meta]) => ({ key, ...meta }));
}

function basisOf(field) {
  if (field === "canonicalId") return "canonicalId";
  if (field === "itemNo" || field === "legacyId") return "itemNo";
  if (field === "alias") return "alias";
  return "name";
}

function kitLabel(row) {
  const name = text(row.name) || text(row.legacyId) || "(未命名机体)";
  return [name, text(row.grade), text(row.scale)].filter(Boolean).join(" · ").slice(0, 100);
}

function modelLabel(row) {
  return (
    text(row.canonicalId) ||
    text(row.itemNo) ||
    text(row.name) ||
    text(row.nameZh) ||
    text(row.modelId) ||
    "(未命名档案)"
  ).slice(0, 100);
}

/* ---------- 匹配 ---------- */

function buildModelIndex(models) {
  const rows = models.map((raw, index) => ({
    index,
    raw,
    label: modelLabel(raw),
    keys: identityKeys(raw),
  }));
  const byKey = new Map();
  for (const row of rows) {
    for (const key of row.keys) {
      const hits = byKey.get(key.key) ?? [];
      hits.push({ index: row.index, weight: key.weight });
      byKey.set(key.key, hits);
    }
  }
  return { rows, byKey };
}

function matchKit(kit, index) {
  const scores = new Map();
  for (const kitKey of identityKeys(kit)) {
    const hits = index.byKey.get(kitKey.key);
    if (!hits) continue;
    for (const hit of hits) {
      const score = kitKey.weight + hit.weight;
      const previous = scores.get(hit.index);
      if (!previous || score > previous.score) {
        scores.set(hit.index, { score, basis: basisOf(kitKey.field) });
      }
    }
  }
  if (scores.size === 0) return { kind: "unmatched", candidates: [] };
  const ranked = [...scores.entries()].sort(
    (a, b) =>
      b[1].score - a[1].score ||
      index.rows[a[0]].label.localeCompare(index.rows[b[0]].label, "zh-CN") ||
      index.rows[a[0]].index - index.rows[b[0]].index
  );
  const topScore = ranked[0][1].score;
  const top = ranked.filter(([, meta]) => meta.score === topScore);
  const candidates = top.map(([rowIndex, meta]) => ({
    label: index.rows[rowIndex].label,
    basis: meta.basis,
  }));
  if (top.length > 1) {
    return {
      kind: "ambiguous",
      candidates,
      modelIndexes: top.map(([rowIndex]) => rowIndex),
    };
  }
  return {
    kind: "matched",
    modelIndex: ranked[0][0],
    model: index.rows[ranked[0][0]].label,
    basis: ranked[0][1].basis,
    candidates,
  };
}

function duplicateIdentityKeys(rows, fields) {
  const byKey = new Map();
  for (const row of rows) {
    for (const key of identityKeys(row)) {
      if (!fields.includes(key.field)) continue;
      const list = byKey.get(key.key) ?? [];
      list.push(row);
      byKey.set(key.key, list);
    }
  }
  return [...byKey.entries()]
    .filter(([, list]) => list.length > 1)
    .map(([key, list]) => ({ key, count: list.length, labels: list.map(modelLabel).slice(0, 5) }));
}

function auditBuildModels(buildModels, kits) {
  const kitByLegacy = new Map();
  for (const kit of kits) {
    for (const key of identityKeys(kit)) {
      if (key.field !== "legacyId" && key.field !== "itemNo") continue;
      const list = kitByLegacy.get(key.key) ?? [];
      list.push(kit);
      kitByLegacy.set(key.key, list);
    }
  }
  const result = { matched: [], ambiguous: [], unmatched: [], total: buildModels.length };
  for (const build of buildModels) {
    const key = norm(build.modelId);
    const hits = key ? kitByLegacy.get(key) ?? [] : [];
    const label = `${text(build.modelId) || "(无 modelId)"} · ${text(build.name) || "(未命名)"}`;
    if (hits.length === 0) result.unmatched.push(label);
    else if (hits.length > 1) {
      result.ambiguous.push(`${label} → ${hits.map(kitLabel).join(" | ")}`);
    } else {
      result.matched.push(`${label} → ${kitLabel(hits[0])}`);
    }
  }
  return result;
}

function audit(merged) {
  const index = buildModelIndex(merged.models);
  const matched = [];
  const unmatchedKits = [];
  const ambiguous = [];
  const matchedModelIndexes = new Set();
  const ambiguousModelIndexes = new Set();

  for (const kit of merged.kits) {
    const outcome = matchKit(kit, index);
    const label = kitLabel(kit);
    const id = text(kit.id);
    if (outcome.kind === "matched") {
      matchedModelIndexes.add(outcome.modelIndex);
      matched.push({ kitId: id, kit: label, model: outcome.model, basis: outcome.basis });
    } else if (outcome.kind === "ambiguous") {
      for (const modelIndex of outcome.modelIndexes) ambiguousModelIndexes.add(modelIndex);
      ambiguous.push({
        reason: "机体命中多个同分档案",
        kitId: id,
        kit: label,
        candidates: outcome.candidates,
      });
    } else {
      unmatchedKits.push({ kitId: id, kit: label });
    }
  }

  const unmatchedModels = index.rows
    .filter((row) => !matchedModelIndexes.has(row.index) && !ambiguousModelIndexes.has(row.index))
    .map((row) => ({ model: row.label }));

  const modelDuplicates = duplicateIdentityKeys(merged.models, ["canonicalId", "itemNo"]);
  const kitDuplicates = duplicateIdentityKeys(merged.kits, ["canonicalId", "itemNo", "legacyId"]);
  for (const duplicate of modelDuplicates) {
    ambiguous.push({
      reason: `档案身份键重复（${duplicate.key}）`,
      candidates: duplicate.labels,
      count: duplicate.count,
    });
  }
  for (const duplicate of kitDuplicates) {
    ambiguous.push({
      reason: `站内机体身份键重复（${duplicate.key}）`,
      candidates: duplicate.labels,
      count: duplicate.count,
    });
  }

  const buildModels = auditBuildModels(merged.build_models, merged.kits);

  return {
    matched,
    unmatched: { kits: unmatchedKits, models: unmatchedModels },
    ambiguous,
    buildModels,
    duplicateKeys: { models: modelDuplicates.length, kits: kitDuplicates.length },
  };
}

/* ---------- 输出 ---------- */

function sample(list) {
  return list.slice(0, MAX_SAMPLES);
}

function printGroup(title, total, lines) {
  console.log(`\n[${title}] ${total}`);
  if (total === 0) {
    console.log("  （无）");
    return;
  }
  for (const line of sample(lines)) console.log(`  - ${line}`);
  if (lines.length > MAX_SAMPLES) console.log(`  … 另有 ${lines.length - MAX_SAMPLES} 条未列出`);
}

function printReport({ files, merged, invalid, result }) {
  console.log("P4 身份映射审计（只读、离线）");
  console.log(`快照文件 ${files.length} 个：`);
  for (const file of files) console.log(`  - ${file.path}  sha256:${file.sha256_16}`);
  console.log(
    `来源行数：kits ${merged.kits.length} / build_models ${merged.build_models.length} / models ${merged.models.length}`
  );
  if (merged.models.length === 0) {
    console.log(
      "⚠ 快照里没有 models 档案数组：所有 kits 都会记为未匹配；这不代表站内数据有问题，先补 P3 档案快照再对账。"
    );
  }
  if (merged.kits.length === 0) console.log("⚠ 快照里没有 kits：无法核对站内机体。");
  const invalidTotal = invalid.kits + invalid.build_models + invalid.models;
  if (invalidTotal > 0) {
    console.log(
      `⚠ 跳过了 ${invalidTotal} 条非对象行（kits ${invalid.kits} / build_models ${invalid.build_models} / models ${invalid.models}）`
    );
  }

  console.log("\n统计：");
  console.log(`  匹配：${result.matched.length}`);
  console.log(
    `  未匹配：${result.unmatched.kits.length + result.unmatched.models.length}` +
      `（kits ${result.unmatched.kits.length} / models ${result.unmatched.models.length}）`
  );
  console.log(`  歧义：${result.ambiguous.length}`);

  printGroup(
    "匹配",
    result.matched.length,
    result.matched.map((entry) => `kit ${entry.kitId} ${entry.kit}  ⇄  model ${entry.model}  （依据=${entry.basis}）`)
  );
  printGroup(
    "未匹配",
    result.unmatched.kits.length + result.unmatched.models.length,
    [
      ...result.unmatched.kits.map((entry) => `kit ${entry.kitId} ${entry.kit}  （档案中无匹配身份）`),
      ...result.unmatched.models.map((entry) => `model ${entry.model}  （没有站点机体指向它）`),
    ]
  );
  printGroup(
    "歧义",
    result.ambiguous.length,
    result.ambiguous.map((entry) => {
      if (entry.kit) {
        return `kit ${entry.kitId} ${entry.kit} → 候选：${entry.candidates.map((candidate) => candidate.label).join(" | ")}（依据=${entry.candidates[0]?.basis ?? "?"}）`;
      }
      return `${entry.reason} → ${(entry.candidates ?? []).join(" | ")}`;
    })
  );

  console.log("\nbuild_models 参考核对（展示层 modelId ↔ kits.legacyId，不当作套件身份）：");
  console.log(
    `  命中：${result.buildModels.matched.length} / 未命中：${result.buildModels.unmatched.length} / 歧义：${result.buildModels.ambiguous.length}`
  );
  for (const line of sample(result.buildModels.matched)) console.log(`  - 命中 ${line}`);
  for (const line of sample(result.buildModels.unmatched)) console.log(`  - 未命中 ${line}`);
  for (const line of sample(result.buildModels.ambiguous)) console.log(`  - 歧义 ${line}`);
  if (result.buildModels.total > MAX_SAMPLES * 3) {
    console.log("  （build_models 样例已截断）");
  }

  console.log("\n口径：只做确定性身份归一（canonicalId > itemNo/legacyId > 名称 > 别名），不猜、不模糊、不联网。");
  console.log("这些数字只代表本次快照，不代表生产真实匹配数量；上线前请按审计文档清单逐项复核。");
}

/* ---------- 入口 ---------- */

function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    console.log(HELP);
    return;
  }

  let paths = options.snapshots;
  if (paths.length === 0) {
    const existing = DEFAULT_SNAPSHOTS.filter((path) => existsSync(resolve(process.cwd(), path)));
    if (existing.length === 0) {
      fail(
        `默认快照不存在（${DEFAULT_SNAPSHOTS.join("、")}）。` +
          "P3 档案尚未合入本分支时，请用 --snapshot <本地 JSON> 指定快照；格式见 --help。"
      );
    }
    const missing = DEFAULT_SNAPSHOTS.filter((path) => !existing.includes(path));
    if (missing.length > 0) console.error(`[partfit-identity-audit] 缺省快照不存在，已跳过：${missing.join("、")}`);
    paths = existing;
  }

  const loaded = loadSnapshots(paths);
  const result = audit(loaded.merged);

  if (options.json) {
    console.log(
      JSON.stringify(
        {
          snapshots: loaded.files.map((file) => ({ path: file.path, sha256_16: file.sha256_16 })),
          counts: {
            kits: loaded.merged.kits.length,
            build_models: loaded.merged.build_models.length,
            models: loaded.merged.models.length,
          },
          invalidRows: loaded.invalid,
          groups: {
            matched: result.matched,
            unmatched: result.unmatched,
            ambiguous: result.ambiguous,
          },
          buildModels: {
            note: "参考核对：展示层 modelId ↔ kits.legacyId，不当作套件身份",
            matched: result.buildModels.matched,
            unmatched: result.buildModels.unmatched,
            ambiguous: result.buildModels.ambiguous,
          },
          duplicateIdentityKeys: result.duplicateKeys,
        },
        null,
        2
      )
    );
    return;
  }

  printReport({ files: loaded.files, merged: loaded.merged, invalid: loaded.invalid, result });
}

main();
