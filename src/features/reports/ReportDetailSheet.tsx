"use client";

/**
 * 举报详情面板（指南 34：点击可见记录详情；内容已删也可阅读结论）。
 * 只展示可公开字段（对象/原因/时间/状态/我的说明/结论），不渲染 handlerId、
 * 内部证据等审核字段；有公开现场时给「查看现场」跳转，没有则不造假入口。
 */
import Link from "next/link";
import Button from "@/components/ui/Button";
import Sheet from "@/components/ui/Sheet";
import { reportDetailRows, reportTargetNoun } from "@/features/reports/reportsModel";
import type { ReportRecord } from "@/lib/types";

export default function ReportDetailSheet({
  report,
  ownerId,
  onClose,
}: {
  /** null = 关闭 */
  report: ReportRecord | null;
  /** 当前会话用户 id：渲染层校验，非本人举报一律不渲染（防换号瞬间残留上一账号的摘要） */
  ownerId: string | null;
  onClose: () => void;
}) {
  const visible = report && ownerId && report.reporterId === ownerId ? report : null;
  const open = visible !== null;
  const rows = visible ? reportDetailRows(visible) : [];
  return (
    <Sheet open={open} onClose={onClose} title={visible ? `举报${reportTargetNoun(visible.targetKind)}` : "举报详情"}>
      <div className="lm-reports__detail">
        <dl className="lm-reports__detail-list">
          {rows.map((row) => (
            <div key={row.label} className="lm-reports__detail-item">
              <dt>{row.label}</dt>
              <dd>{row.value}</dd>
            </div>
          ))}
        </dl>
        {visible && <p className="lm-meta lm-flow-wrap">举报编号 {visible.id}</p>}
        <Link className="lm-btn lm-btn--soft" href="/help#safety">凭举报编号说明异议并申诉</Link>
        {visible?.contextHref ? (
          <Link href={visible.contextHref} className="lm-btn lm-btn--primary lm-reports__detail-link">
            查看举报现场
          </Link>
        ) : (
          <p className="lm-meta">该内容已不可访问，举报记录与处理结论仍保留。</p>
        )}
        <Button block variant="soft" onClick={onClose}>
          关闭
        </Button>
      </div>
    </Sheet>
  );
}
