/// <reference path="../pb_data/types.d.ts" />
/**
 * R-12 复审：业务限流的独立原子计数（共享模块，由各 Request 钩子 require）。
 *
 * 口径
 *   1. **计数只落 rate_counters**（迁移 1798800000），不再数业务记录——用户/管理员
 *      删除评论、私信、关注、举报后额度不归零（旧实现「删了再发」可无限绕过的根因）。
 *   2. 判定 = **单条原子 SQL**（红线 11① / LESSONS §八.47）：
 *        INSERT INTO rate_counters (...) VALUES (...)
 *        ON CONFLICT(bucket, windowStart) DO UPDATE SET count = count + 1
 *        WHERE count < {:limit}
 *      `rowsAffected()` = 1 放行、0 = 超额、SQL 异常 = 失败关闭（调用方转 503）。
 *      SQLite 写语句串行化，所以 N 并发下恰好 limit 条拿到 rowsAffected=1，
 *      不存在「先 get 再 save」的丢更新。
 *   3. 固定窗口：windowStart = 服务端按窗口长度向下取整的定长 UTC 串，
 *      **不接受客户端输入**；跨窗口自然从 0 重新计数。
 *   4. 阈值/窗口只在服务端由 env 决定：
 *        LEMO_LIMIT_*              各桶上限（空/非法 = 代码默认值）
 *        LEMO_LIMIT_WINDOW_SCALE   把窗口长度等比缩小 N 倍（仅测试/演示用，最小 1 秒；
 *                                  生产不设 = 1。deploy-checks 会拒绝生产设置它）
 *   5. 本文件不由 PB 自动加载（只加载 `*.pb.js`），仅作为 CommonJS 模块被 require；
 *      handler 铁律③「自包含内联」的官方豁免通道 = 与 _mediaquota.js 同款共享模块。
 *
 * 并发/事务：批量桶在同一 `runInTransaction` 内消费——任何一桶超额就整体抛 429，
 * 已自增的行随事务回滚（不会出现「账号桶被扣了但目标桶拒绝」的错账）。
 * 注意：request 钩子里 e.app 往往已是请求事务，runInTransaction 可安全嵌套
 * （LESSONS §八.47），不会另开连接等自己的写锁。
 */

const ATOMIC_CONSUME_SQL =
  "INSERT INTO rate_counters (id, bucket, windowStart, count, created, updated) " +
  "VALUES ({:id}, {:b}, {:w}, 1, {:now}, {:now}) " +
  "ON CONFLICT(bucket, windowStart) DO UPDATE SET count = count + 1, updated = {:now} " +
  "WHERE count < {:limit}";

/* 非阻塞记账（举报目标桶）：只累加，不设上限条件，永远不会因超额失败 */
const BUMP_SQL =
  "INSERT INTO rate_counters (id, bucket, windowStart, count, created, updated) " +
  "VALUES ({:id}, {:b}, {:w}, 1, {:now}, {:now}) " +
  "ON CONFLICT(bucket, windowStart) DO UPDATE SET count = count + 1, updated = {:now}";

/** 读取正整数 env，非法/缺失回落默认值。 */
function numberEnv(key, fallback) {
  const raw = Number($os.getenv(key) || "");
  return Number.isSafeInteger(raw) && raw > 0 ? raw : fallback;
}

/** 固定窗口长度（秒）：只有显式设置 LEMO_LIMIT_WINDOW_SCALE 才等比缩小（测试用）。 */
function windowSeconds(baseSeconds) {
  const base = Number(baseSeconds) > 0 ? Math.floor(Number(baseSeconds)) : 60;
  const scale = numberEnv("LEMO_LIMIT_WINDOW_SCALE", 1);
  if (scale <= 1) return base;
  return Math.max(1, Math.floor(base / scale));
}

/** 窗口起点：按窗口长度向下取整到固定边界，输出定长 UTC "YYYY-MM-DD HH:MM:SS"。 */
function windowStart(nowMs, seconds) {
  const span = seconds * 1000;
  const floored = Math.floor(nowMs / span) * span;
  return new Date(floored).toISOString().slice(0, 19).replace("T", " ");
}

/** PB 时间戳形状（UTC 定长秒），只用于 created/updated 写入。 */
function timestamp(nowMs) {
  return new Date(nowMs).toISOString().slice(0, 19).replace("T", " ");
}

/**
 * 批量消耗额度（阻塞式）。
 * @param e  Request 钩子事件（只要 e.app）
 * @param entries [{ bucket, windowSeconds, limitEnv, fallback, message }]
 * 任一桶超额 → throw ApiError(429, message)；SQL 异常原样上抛（调用方转 503）。
 */
function enforce(e, entries) {
  const nowMs = Date.now();
  const now = timestamp(nowMs);
  e.app.runInTransaction((tx) => {
    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      const seconds = windowSeconds(entry.windowSeconds);
      const result = tx.db().newQuery(ATOMIC_CONSUME_SQL).bind({
        id: $security.randomString(15),
        b: entry.bucket,
        w: windowStart(nowMs, seconds),
        now: now,
        limit: numberEnv(entry.limitEnv, entry.fallback),
      }).execute();
      if (result.rowsAffected() === 0) {
        throw new ApiError(429, entry.message);
      }
    }
  });
}

/**
 * 非阻塞记账（只累加、从不拒绝）：用于「目标级只统计不同举报人」的观测桶。
 * @param entries [{ bucket, windowSeconds, thresholdEnv, fallbackThreshold }]
 * 达到观测阈值时打一条日志（供运营优先处置热门目标），不影响请求结果。
 */
function record(e, entries) {
  const nowMs = Date.now();
  const now = timestamp(nowMs);
  e.app.runInTransaction((tx) => {
    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      const seconds = windowSeconds(entry.windowSeconds);
      const ws = windowStart(nowMs, seconds);
      tx.db().newQuery(BUMP_SQL).bind({
        id: $security.randomString(15),
        b: entry.bucket,
        w: ws,
        now: now,
      }).execute();
      let count = 0;
      try {
        const rows = tx.findRecordsByFilter(
          "rate_counters", "bucket={:b} && windowStart={:w}", "", 1, 0,
          { b: entry.bucket, w: ws }
        );
        if (rows.length > 0) count = rows[0].getInt("count");
      } catch (err) {
        count = 0; // 回读失败只影响观测日志，不影响举报主流程
      }
      const threshold = numberEnv(entry.thresholdEnv, entry.fallbackThreshold);
      if (count > 0 && count === threshold) {
        console.log("[ratecounters] 目标计数达到观测阈值 " + entry.bucket + " = " + count);
      }
    }
  });
}

module.exports = { enforce, record, windowSeconds, windowStart, timestamp, numberEnv };
