"use client";

/**
 * 举报记录状态渲染（指南 34 异常与边界）：
 * 登录门控 / 骨架 / 失败可重试 / 按筛选区分的空态 / 清单。
 */
import { EmptyState, ErrorBox, SkeletonRows } from "@/components/ui/States";
import { IconFlag } from "@/components/ui/Icons";
import LoginPrompt from "@/features/auth/LoginPrompt";
import ReportList from "@/features/reports/ReportList";
import { reportEmptyText, type ReportFilter } from "@/features/reports/reportsModel";
import type { ReportsStatus } from "@/features/reports/useReports";
import type { ReportRecord } from "@/lib/types";

export default function ReportsLoader({
  status,
  items,
  filter,
  ownerId,
  onRetry,
  onOpen,
}: {
  status: ReportsStatus;
  items: ReportRecord[];
  filter: ReportFilter;
  /** 当前会话用户 id：渲染层再过滤一次，防上一会话的举报记录在本会话残留 */
  ownerId: string | null;
  onRetry: () => void;
  onOpen: (report: ReportRecord) => void;
}) {
  if (status === "login") return <LoginPrompt title="登录后查看「举报记录」" />;
  if (status === "loading") return <SkeletonRows count={3} />;
  if (status === "error") {
    return (
      <ErrorBox
        title="举报记录加载失败"
        desc="网络或服务暂时不可用，记录没有丢；可以重新加载。"
        onRetry={onRetry}
      />
    );
  }
  const rows = ownerId ? items.filter((row) => row.reporterId === ownerId) : [];
  if (!rows.length) {
    return <EmptyState icon={<IconFlag size={40} strokeWidth={1.5} />} text={reportEmptyText(filter)} />;
  }
  return <ReportList items={rows} onOpen={onOpen} />;
}
