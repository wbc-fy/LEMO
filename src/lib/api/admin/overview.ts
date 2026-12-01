import { q, remoteBoot, rk } from "../core";
import { pb, sessionUserId } from "../../pocketbase";
import { fetchSelfFlags } from "../users";
import type { AdminStats, TrendPoint } from "./types";
import { fmtMD, fmtPB, requireRemote, utcMidnight } from "./shared";

/* ---------- 准入探针 ---------- */

/**
 * 服务端权威管理员判定（AdminLoader 门控）。自读用户记录 isAdmin：
 *   users viewRule="" 公开 → getOne 恒可读；isAdmin 非受保护字段 → 直返 DB 实时值。
 * - 未登录 → false（UI 先于本函数用 sessionUserId 门控 LoginPrompt，此处兜底）；
 * - 离线 → 抛错（面板显示「网络错误 + 重试」，不误判为「非管理员」）；
 * - getOne 网络失败 → 抛错（同上，交 UI ErrorBox）。
 */
export async function checkAdmin(): Promise<boolean> {
  if (!(await remoteBoot())) throw new Error("离线模式无法验证管理员身份，请检查网络后重试");
  const uid = sessionUserId();
  if (!uid) return false;
  // hidden 迁移后自读 users 不再带 isAdmin → 走 self-flags 通道（服务端实时真值）
  const flags = await fetchSelfFlags();
  if (!flags) throw new Error("管理员身份验证失败（网络或通道异常），请重试");
  return flags.isAdmin;
}

/* ---------- 概览面板 ---------- */

/**
 * 全站统计：4 路 getList(1,1,{filter}) 并行，只取 totalItems（users.getUserStats 范式）。
 * users/posts/comments listRule 公开、reports 经 isAdmin 放行全量 → 管理员可直调。
 * 单路失败（规则/网络）独立回落 0，不拖垮整组。
 */
export async function getAdminStats(): Promise<AdminStats> {
  await requireRemote();
  const count = (collection: string, filter: string): Promise<number> =>
    pb()
      .collection(collection)
      .getList(1, 1, { filter, requestKey: rk() })
      .then((r) => r.totalItems);
  if (!(await checkAdmin())) throw new Error("当前账号没有运营权限");
  const [users, posts, comments, pendingReports, pendingReview, resolvedToday] = await Promise.all([
    count("users", ""),
    // 只数线上可见的（迁移 1793132800）：概览的"帖子"是站点内容量，管理员移除一帖
    // 就该看到它掉下来。getPostTrend 刻意**不加**此过滤——那图量的是"当日新增发帖行为"，
    // 加了会让历史柱子随后续处置回缩，读图的人会以为数据丢了
    count("posts", "status='published'"),
    count("comments", ""),
    count("reports", `status=${q("pending")}`),
    count("posts", "status='pending'"),
    count("reports", `status!='pending' && resolvedAt>=${q(utcMidnight(0).toISOString())}`),
  ]);
  return { users, posts, comments, pendingReports, pendingReview, resolvedToday };
}

/**
 * 近 N 天新增帖子趋势（CSS 柱形图数据源）。N 路 count-only 并行，按 UTC 日界分桶：
 *   filter = `created>=当日起 && created<次日起`（空格形字面量，P15 实证）。
 * ⚠️ 全表扫（posts 无 created 索引）——十万行级前无碍，到量级加索引迁移（计划风险#6）。
 */
export async function getPostTrend(days = 14): Promise<TrendPoint[]> {
  await requireRemote();
  const buckets: { label: string; start: string; end: string }[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const s = utcMidnight(-i);
    buckets.push({ label: fmtMD(s), start: fmtPB(s), end: fmtPB(utcMidnight(-i + 1)) });
  }
  const counts = await Promise.all(
    buckets.map((b) =>
      pb()
        .collection("posts")
        .getList(1, 1, { filter: `created>=${q(b.start)} && created<${q(b.end)}`, requestKey: rk() })
        .then((r) => r.totalItems)
        .catch(() => 0)
    )
  );
  return buckets.map((b, i) => ({ day: b.label, count: counts[i] }));
}
