import { evaluateCapacity } from "../../experiments/backend-lab-r2/bench/lib/capacity.mjs";

export function options(args) {
  const values = new Map();
  for (let i = 0; i < args.length; i++) {
    const key = args[i];
    if (values.has(key) || !["--posts", "--operations", "--concurrency", "--feed", "--parity-only"].includes(key))
      throw Error("参数错误");
    values.set(key, key === "--parity-only" ? true : args[++i]);
  }
  function count(value, min, max) {
    if (!/^[1-9]\d*$/.test(value) || Number(value) < min || Number(value) > max) throw Error("数量越界");
    return Number(value);
  }
  const posts = count(values.has("--posts") ? values.get("--posts") : "240", 60, 2000);
  const operations = count(values.has("--operations") ? values.get("--operations") : "200", 100, 500);
  const levels = (values.has("--concurrency") ? values.get("--concurrency") : "1,8,24")
    .split(",").map(n => count(n, 1, 64));
  const parityOnly = values.has("--parity-only");
  if (levels.length > 5 || levels.some((n, i) => i && n <= levels[i - 1]) || operations % 5 ||
      (parityOnly && (values.has("--operations") || values.has("--concurrency")))) throw Error("档位错误");
  const feed = values.has("--feed") ? values.get("--feed") : "plaza";
  if (!["plaza", "forum"].includes(feed) || (parityOnly && values.has("--feed"))) throw Error("频道错误");
  return { posts, operations, levels, parityOnly, feed };
}

// 匹配分片边界上的锁告警。统计的是日志信号，不能从中推算 SQL 锁等待时间。
export function lockMonitor() {
  let tail = "", count = 0;
  return {
    capture(chunk) {
      const input = tail + chunk;
      for (const match of input.matchAll(/SQLITE_BUSY|SQLITE_LOCKED|database (?:table )?is locked/gi)) {
        if (match.index + match[0].length > tail.length) count++;
      }
      tail = input.slice(-32);
    },
    count: () => count,
  };
}

/** 用静止快照生成期望页。压测期间只改点赞数，不影响两种时间排序。 */
export function feedCheck(rows, perPage, feed) {
  const asc = (a, b) => a === b ? 0 : a < b ? -1 : 1;
  const plaza = feed === "plaza";
  const visible = rows.filter(row => row.status === "published" && (!row.isAd || (plaza && row.featured)))
    .sort((a, b) => (plaza ? asc(b.time, a.time) :
      Number(b.pinned) - Number(a.pinned) || asc(b.lastReplyTime, a.lastReplyTime)) || asc(a.id, b.id));
  const totalPages = Math.ceil(visible.length / perPage);
  return {
    totalPages,
    matches(data, page) {
      const offset = (page - 1) * perPage;
      return data?.page === page && data.totalItems === visible.length && data.totalPages === totalPages &&
        Array.isArray(data.items) && data.items.length === Math.min(perPage, visible.length - offset) &&
        data.items.every((item, i) => item?.status === "published" && item.isAd === visible[offset + i].isAd &&
          (!plaza || item.featured === visible[offset + i].featured) &&
          item.id === visible[offset + i].id && item.legacyId === visible[offset + i].legacyId);
    },
  };
}

function distribution(times) {
  if (!times.length) return null;
  times.sort((a, b) => a - b);
  const pct = p => times[Math.ceil(times.length * p / 100) - 1];
  return { count: times.length, p50Ms: pct(50), p95Ms: pct(95), p99Ms: pct(99) };
}

/** 闭环定并发。失败单列，不让快速失败压低成功请求的分位数。 */
export async function load({ concurrency, operations, read, write }) {
  const reads = [], writes = [];
  const errors = { http4xx: 0, http429: 0, http5xx: 0, invalid: 0, timeout: 0, transport: 0 };
  let next = 0, readIndex = 0;
  async function worker() {
    while (next < operations) {
      const index = next++;
      const like = write && index % 5 === 4;
      const start = performance.now();
      try {
        // 分开编号，避免每五次写入一次时恰好跳过每个第五页。
        const ok = like ? await write(Math.floor(index / 5)) : await read(readIndex++);
        if (ok !== true) errors.invalid++;
        else (like ? writes : reads).push(performance.now() - start);
      } catch (err) {
        if (err?.status === 429) errors.http429++;
        else if (err?.status >= 500) errors.http5xx++;
        else if (err?.status >= 400) errors.http4xx++;
        else if (err?.name === "SyntaxError") errors.invalid++;
        else if (err?.name === "TimeoutError") errors.timeout++;
        else errors.transport++;
      }
    }
  }
  const start = performance.now();
  await Promise.all(Array.from({ length: concurrency }, worker));
  const elapsedMs = performance.now() - start;
  const success = reads.length + writes.length;
  return {
    planned: operations, success, failed: operations - success, errors,
    elapsedMs, successPerSecond: success * 1000 / elapsedMs,
    read: distribution(reads), write: distribution(writes),
  };
}

export const thresholds = { listP95: 300, likeP95: 500, failRate: 0.01, completion: 0.99 };

/** 沿用备选后端实验的三轮门槛，额外核对纯读对照、写入一致性和锁告警。 */
export function verdict(rounds, planned, concurrency) {
  const runs = rounds.map(({ mixed }, i) => ({
    rate: i + 1, planned, opsTotal: mixed.success, failedRate: mixed.failed / planned,
    listP95: mixed.read?.p95Ms, likeP95: mixed.write?.p95Ms,
  }));
  const { reasons } = evaluateCapacity(runs, thresholds);
  rounds.forEach(({ baseline, mixed, integrity, lockSignals }, i) => {
    if (![baseline, mixed].every(r => r.planned === planned && r.success + r.failed === planned &&
        (r.read?.count ?? 0) + (r.write?.count ?? 0) === r.success)) reasons.push(`incomplete@${i + 1}`);
    if (!(baseline.read?.p95Ms <= thresholds.listP95 && baseline.failed / planned < thresholds.failRate))
      reasons.push(`baseline@${i + 1}`);
    if (!integrity || baseline.errors.invalid || mixed.errors.invalid) reasons.push(`integrity@${i + 1}`);
    if (lockSignals !== 0) reasons.push(`locks@${i + 1}`);
  });
  return { concurrency, pass: reasons.length === 0, reasons, rounds };
}
