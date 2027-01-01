"use client";

/**
 * 举报记录数据态（指南 34）：身份门控 → 拉取 → 筛选切换。
 * 失败走 error 态（getMyReportsStrict 不吞异常），保证「加载失败可重试」。
 *
 * V3.1.1 身份隔离：登出/换号分支必须 invalidate 在途请求，
 * 否则上一个账号的举报列表会在登出后写回；详情弹层由页面按 myId 变化清空。
 */
import { useMemo, useState } from "react";
import { useAccountList, type AccountListStatus } from "@/features/auth/useAccountList";
import { filterReports, reportCounts, type ReportFilter } from "@/features/reports/reportsModel";
import { getMyReportsStrict } from "@/lib/api";

export type ReportsStatus = AccountListStatus;

export default function useReports() {
  const {myId,items,status,retry} = useAccountList(getMyReportsStrict);
  const [filter, setFilter] = useState<ReportFilter>("all");
  /* 统计与筛选都只针对**属于当前会话**的记录派生：任何来源混入的他人数据
     都不能进入 counts（否则换号后旧账号统计会残留在「共 N 条」里）。 */
  const owned = useMemo(
    () => (myId ? items.filter((item) => item.reporterId === myId) : []),
    [items, myId]
  );
  const counts = useMemo(() => reportCounts(owned), [owned]);
  const visible = useMemo(() => filterReports(owned, filter), [owned, filter]);

  return { status, items, visible, counts, filter, setFilter, retry, myId };
}
