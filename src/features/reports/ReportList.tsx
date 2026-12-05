"use client";

/**
 * 举报记录清单（指南 34）：
 * 时间倒序 → 每行 = 标题 + 状态胶囊 → 「日期 · 类型」→ 可公开处理结论 → 发丝线。
 * 点击整行进详情面板（内容已删也能读结论）；无现场可跳时仍是可点行（面板里有结论）。
 */
import {
  reportConclusion,
  reportMetaLine,
  reportStatusChip,
  reportTitle,
} from "@/features/reports/reportsModel";
import type { ReportRecord } from "@/lib/types";

export default function ReportList({
  items,
  onOpen,
}: {
  items: ReportRecord[];
  onOpen: (report: ReportRecord) => void;
}) {
  return (
    <ul className="lm-reports__list">
      {items.map((report) => {
        const chip = reportStatusChip(report.status);
        return (
          <li key={report.id}>
            <button
              type="button"
              className="lm-reports__row"
              onClick={() => onOpen(report)}
              aria-label={`查看举报详情：${reportTitle(report)}`}
            >
              <span className="lm-reports__head">
                <span className="lm-reports__title lm-ellipsis-1">{reportTitle(report)}</span>
                <span className={`lm-reports__chip lm-reports__chip--${chip.tone}`}>{chip.label}</span>
              </span>
              <span className="lm-reports__meta">{reportMetaLine(report)}</span>
              <span className="lm-reports__conclusion lm-ellipsis-2">{reportConclusion(report)}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
