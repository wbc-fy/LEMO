/**
 * B4 容量判定（新）：三轮同配置必须全部满足阈值，且完成数 ≥ 计划数 99%，
 * 丢弃比例独立展示；缺失指标/零操作不可标“稳定通过”。
 * 旧实现只看 p95/失败率，且把单轮通过当稳定通过。
 */
export function evaluateCapacity(runs, opts = {}) {
  const listP95 = opts.listP95 ?? 300;
  const likeP95 = opts.likeP95 ?? 500;
  const failRate = opts.failRate ?? 0.01;
  const completion = opts.completion ?? 0.99;
  const planned = opts.planned;
  const reasons = [];
  if (!runs.length) return { pass: false, reasons: ["no_runs"], worst: null };
  const rows = runs.map((r) => {
    const missing =
      !Number.isFinite(r.listP95) ||
      !Number.isFinite(r.likeP95) ||
      !Number.isFinite(r.failedRate) ||
      !Number.isFinite(r.opsTotal);
    const ops = Number(r.opsTotal ?? 0);
    const target = Number(r.planned ?? planned ?? 0);
    const completedRatio = target > 0 ? ops / target : null;
    const dropped = Number(r.droppedIterations ?? 0);
    const ok =
      !missing &&
      ops > 0 &&
      r.listP95 <= listP95 &&
      r.likeP95 <= likeP95 &&
      r.failedRate < failRate &&
      (completedRatio == null || completedRatio >= completion);
    if (missing) reasons.push(`missing_metrics@${r.rate}`);
    if (ops === 0) reasons.push(`zero_ops@${r.rate}`);
    if (target > 0 && completedRatio < completion) reasons.push(`completion_${(completedRatio * 100).toFixed(1)}%@${r.rate}`);
    if (r.listP95 > listP95) reasons.push(`list_p95@${r.rate}`);
    if (r.likeP95 > likeP95) reasons.push(`like_p95@${r.rate}`);
    if (r.failedRate >= failRate) reasons.push(`fail_rate@${r.rate}`);
    return { ...r, completedRatio, dropped, ok };
  });
  if (runs.length < 3) reasons.push(`rounds_${runs.length}_lt_3`);
  const pass = rows.every((r) => r.ok) && runs.length >= 3;
  const worst = rows.reduce(
    (a, b) => (b.listP95 > a.listP95 ? b : a),
    rows[0]
  );
  return { pass, reasons, rows, worst };
}

/** 旧判定：单轮通过即当该档通过，不看完成率/丢失/缺失。 */
export function evaluateCapacityOld(runs, opts = {}) {
  const listP95 = opts.listP95 ?? 300;
  const likeP95 = opts.likeP95 ?? 500;
  const failRate = opts.failRate ?? 0.01;
  const ok = runs.some(
    (r) => (r.listP95 ?? 1e9) <= listP95 && (r.likeP95 ?? 0) <= likeP95 && (r.failedRate ?? 1) < failRate
  );
  return { pass: ok };
}
