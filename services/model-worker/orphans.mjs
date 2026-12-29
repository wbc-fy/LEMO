/**
 * 孤儿产物清理（P2 最后一批 · 最终整改：**只交付 dry-run 巡检**）。
 *
 * 背景：worker 的产物键带 `leaseToken` 做执行批次隔离
 * （`<base>.processed.<version>-<leaseToken>.glb`）。旧执行批次被回收后，
 * 它已经 PUT 成功的对象会留在桶里——不覆盖正式产物，但会长期占空间。
 *
 * 本阶段**明确只做只读巡检**：
 *   - 没有任何删除分支（生产 apply 已彻底关闭，不存在 env 解锁开关）；
 *   - 产出可复现的"可删/保留（原因）"清单，交给人工复核后再决定后续方案；
 *   - 安全证明完成前，不做破坏性动作。
 *
 * 快照契约（防止"不完整快照被当成空引用集"）：
 *   references 必须是 `{ complete: true, outputKeys, processedKeys, inflightTokens,
 *   totalItems: { jobs, parts } }`，且三组都是**分页读全**后的完整集合；
 *   缺 `complete` 或计数字段 → 直接抛错，不猜、不巡检。
 *
 * 对象 `lastModified` 缺失/非法 → 保留（unknown-age）；保留期非法 → RangeError。
 */

export const ORPHAN_RETENTION_DAYS = 7;

/** 产物键形态：<base>.processed.<version>[-<leaseToken>].glb */
export function parseArtifactKey(key) {
  const m = /^(.*)\.processed\.([A-Za-z0-9]+)(?:-([A-Za-z0-9]+))?\.glb$/.exec(String(key || ""));
  if (!m) return null;
  return { base: m[1], version: m[2], token: m[3] || "" };
}

export function assertRetentionMs(retentionMs) {
  if (typeof retentionMs !== "number" || !Number.isFinite(retentionMs) || retentionMs <= 0) {
    throw new RangeError("保留期必须为正的有限毫秒数，收到：" + String(retentionMs));
  }
  return retentionMs;
}

/** 快照必须"完整"：显式 complete + 三组集合 + 分页总数 */
export function assertCompleteSnapshot(references) {
  if (!references || references.complete !== true) {
    throw new Error("引用快照不完整（缺 complete:true）：拒绝巡检，避免把不完整快照当成空引用集");
  }
  for (const field of ["outputKeys", "processedKeys", "inflightTokens"]) {
    if (!(field in references)) {
      throw new Error(`引用快照不完整（缺 ${field}）：拒绝巡检`);
    }
  }
  const t = references.totalItems || {};
  if (typeof t.jobs !== "number" || typeof t.parts !== "number") {
    throw new Error("引用快照不完整（缺 totalItems.jobs/parts）：无法证明分页读全");
  }
  if (references.outputKeys.length > t.jobs || references.processedKeys.length > t.parts) {
    throw new Error("引用快照异常（引用数大于记录总数）：拒绝巡检");
  }
  return references;
}

function toMs(value) {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  const t = Date.parse(String(value));
  return Number.isFinite(t) ? t : null;
}

/**
 * @param {{
 *   entries: { key: string, lastModified?: string|number }[],
 *   references: { complete: boolean, outputKeys: string[], processedKeys: string[], inflightTokens: string[], totalItems: { jobs: number, parts: number } },
 *   now?: number,
 *   retentionMs?: number,
 * }} input
 */
export function planOrphanSweep({ entries = [], references, now = Date.now(), retentionMs = ORPHAN_RETENTION_DAYS * 86400000 } = {}) {
  assertCompleteSnapshot(references);
  const retention = assertRetentionMs(retentionMs);

  const outputKeys = new Set(references.outputKeys);
  const processedKeys = new Set(references.processedKeys);
  const inflight = new Set(references.inflightTokens);
  const deletable = [];
  const kept = [];

  for (const entry of entries) {
    const key = String(entry?.key || "");
    if (!key) continue;
    const parsed = parseArtifactKey(key);
    if (outputKeys.has(key) || processedKeys.has(key)) {
      kept.push({ key, reason: "referenced" });
      continue;
    }
    if (parsed && parsed.token && inflight.has(parsed.token)) {
      kept.push({ key, reason: "inflight" });
      continue;
    }
    if (!parsed) {
      kept.push({ key, reason: "unknown" });
      continue;
    }
    if (!parsed.token) {
      kept.push({ key, reason: "no-token" });
      continue;
    }
    const ts = toMs(entry.lastModified);
    if (ts === null) {
      kept.push({ key, reason: "unknown-age" });
      continue;
    }
    if (now - ts < retention) {
      kept.push({ key, reason: "fresh" });
      continue;
    }
    deletable.push(key);
  }
  return { deletable, kept, scanned: entries.length, dryRunOnly: true };
}

/** 汇总保留原因计数（巡检日志/告警用） */
export function summarizeKept(kept) {
  const out = {};
  for (const item of kept) out[item.reason] = (out[item.reason] || 0) + 1;
  return out;
}
