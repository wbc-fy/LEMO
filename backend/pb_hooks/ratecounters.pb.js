/// <reference path="../pb_data/types.d.ts" />
/**
 * R-12 复审：rate_counters 过期窗口清理（每日 cron）。
 *
 * 计数行只在「它所属的窗口」内被读到：windowStart 由服务端按当前时间向下取整计算，
 * 历史窗口永远不会复活，所以窗口结束后这些行只剩排障价值。保留 3 天（够复核
 * 「昨晚为什么被 429」），之后物理删除，控制表体积（热门帖每小时一行、
 * 每目标每天一行；不清理会随活跃度线性增长）。
 *
 * cron handler 无事件、无钩子链 → 不需要 e.next()；失败只记日志、次日重试，
 * 绝不影响主服务（counters.pb.js 的 post_views_cleanup 同款模板）。
 */
/* PB 容器时区为 UTC：43 19 UTC = 北京时间次日 03:43（夜间窗口）。 */
cronAdd("rate_counters_cleanup", "43 19 * * *", () => {
  try {
    const cutoff = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000)
      .toISOString().slice(0, 19).replace("T", " ");
    const result = $app.db()
      .newQuery("DELETE FROM rate_counters WHERE windowStart < {:cutoff}")
      .bind({ cutoff: cutoff })
      .execute();
    const removed = result.rowsAffected();
    if (removed > 0) {
      console.log("[ratecounters] 过期窗口清理 " + removed + " 行（windowStart < " + cutoff + "）");
    }
  } catch (err) {
    console.log("[ratecounters] 过期窗口清理任务异常: " + err);
  }
});
