"use client";

/**
 * 我的举报记录（指南 34，路由 /me/reports）
 *
 * 版式对齐概念图：顶栏「举报记录」→ 三个等分筛选 tab（全部 / 处理中 / 已处理，
 * 选中红下划线）→ 时间倒序清单（标题 + 状态胶囊 / 日期·类型 / 可公开结论，行间发丝线）。
 *
 * 口径：只展示举报者可见结论（内部审核证据在 report_audit，不在本集合）；
 * 内容已删时记录与结论仍可读；加载失败可重试；无举报按筛选给不同空态。
 */
import { useEffect, useState } from "react";
import TopBar from "@/components/ui/TopBar";
import ReportDetailSheet from "@/features/reports/ReportDetailSheet";
import ReportsLoader from "@/features/reports/ReportsLoader";
import { REPORT_FILTERS } from "@/features/reports/reportsModel";
import useReports from "@/features/reports/useReports";
import type { ReportRecord } from "@/lib/types";

export default function MyReportsPage() {
  const { status, visible, counts, filter, setFilter, retry, myId } = useReports();
  const [detail, setDetail] = useState<ReportRecord | null>(null);

  /* V3.1.1 身份隔离：换号/登出时详情弹层必须关掉，否则会把上一个账号的举报摘要留在屏上 */
  useEffect(() => {
    setDetail(null);
  }, [myId]);

  return (
    <>
      <TopBar title="举报记录" showBack backHref="/me" />
      <div className="lm-page lm-reports">
        <div className="lm-reports__tabs" role="tablist" aria-label="按处理状态筛选">
          {REPORT_FILTERS.map((item) => (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={filter === item.key}
              className={filter === item.key ? "lm-reports__tab lm-reports__tab--active" : "lm-reports__tab"}
              onClick={() => setFilter(item.key)}
            >
              {item.label}
            </button>
          ))}
        </div>

        <ReportsLoader
          status={status}
          items={visible}
          filter={filter}
          ownerId={myId}
          onRetry={retry}
          onOpen={setDetail}
        />

        {/* 全量条数在筛选下方以一行元信息给出（概念图 tab 上不带数字，避免读作未读计数） */}
        {status === "ready" && counts.all > 0 ? (
          <p className="lm-meta lm-reports__count">
            共 {counts.all} 条 · 处理中 {counts.pending} · 已处理 {counts.done}
          </p>
        ) : null}
      </div>

      <ReportDetailSheet report={detail} ownerId={myId} onClose={() => setDetail(null)} />
    </>
  );
}
