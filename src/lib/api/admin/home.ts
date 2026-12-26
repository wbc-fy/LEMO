"use client";

/**
 * 运营后台台账指标（指南 35）：三个数字里**每一个都来自真实查询**，
 * 拿不到就显示「—」而不是 0（0 是"确实没有"，未知不能冒充已知）。
 *
 * - 待处理：待处理举报数（count-only）
 * - 待核实：待审组织认领数（count-only）
 * - 今日完成：今天（UTC 日界，与趋势图同口径）已处置的举报数（count-only）
 */
import { pb } from "../../pocketbase";
import { requireRemote, utcMidnight } from "./shared";

export interface AdminHomeMetrics {
  /** 待处理举报 */
  pending: number;
  tickets?: number;
  overdue: number;
  rejected: number;
  /** 待核实（待审组织认领） */
  verify: number;
  /** 今日完成（今天已处置举报） */
  doneToday: number;
}

/** UTC 当日 0 点（复用 shared.utcMidnight，与趋势图同一日界口径） */
export function utcDayStart(): string {
  return utcMidnight(0).toISOString().slice(0, 19).replace("T", " ");
}

/** count-only：只取总数，不拉记录（perPage=1 只为满足 PB 分页参数） */
export function waitingSince() {
  return new Date(Date.now() - 86400000).toISOString().replace("T", " ");
}

async function countOf(collection: string, filter?: string): Promise<number> {
  const res = await pb()
    .collection(collection)
    .getList(1, 1, { filter, skipTotal: false, requestKey: `admin-home-${collection}-${filter ?? "all"}` });
  return res.totalItems;
}

export async function getAdminHomeMetrics(): Promise<AdminHomeMetrics> {
  await requireRemote();
  const [pending, verify, doneToday, overdue, rejected, tickets] = await Promise.all([
    countOf("reports", 'status="pending"'),
    countOf("org_claims", 'status="pending"'),
    countOf("reports", `status="resolved" && resolvedAt>="${utcDayStart()}"`),
    countOf("reports", 'status="pending" && created<="' + waitingSince() + '"'),
    countOf("reports", 'status="rejected" && resolvedAt>="' + utcDayStart() + '"'),
    pb().send<{ pending:number }>("/api/lemo/safety/review", {
      method:"POST", body:{ countOnly:true }, requestKey:null,
    }).then(data => data.pending).catch(() => undefined),
  ]);
  return { tickets, pending, verify, doneToday, overdue, rejected };
}
