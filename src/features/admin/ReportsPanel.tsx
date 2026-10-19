"use client";

/**
 * 举报处理面板（批次7）：全量举报队列（listRule 的 isAdmin 分支放行，探针 P5 实证）。
 *
 * 处置动作（仅 pending 行显示，全部 window.confirm 二次确认——全仓删除场景先例）：
 *   [删除内容并处置]（danger）：deleteReportTarget 删目标帖/评论 → 标记 resolved。
 *     返回 "missing"（目标已被作者自删/重复处置）→ toast info「内容已不存在，
 *     直接标记已处置」，不视为失败；
 *   [处置] → resolved；[驳回] → rejected。
 * 操作成功后**本地更新行状态**（不整表重拉）+ toast；失败 toast 真错误 + 重试按钮。
 *
 * ⚠️ 已知边角：「删除内容并处置」两步（删内容 → 改状态）之间失败会留下
 * 「内容已删但举报仍 pending」——重试即走 "missing" 分支补记 resolved，可自愈。
 */
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import Button from "@/components/ui/Button";
import ChipRow from "@/components/ui/Chips";
import { IconFlag } from "@/components/ui/Icons";
import { EmptyState, ErrorBox, SkeletonRows } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { deleteReportTarget, listAllReports, setReportStatus } from "@/lib/api";
import { reportReasonLabel, reportStatusMeta } from "@/lib/config";
import type { ReportRecord, ReportStatus } from "@/lib/types";
import { timeAgo } from "@/lib/utils";
import { errText } from "./shared";

/** 筛选 chips：全部 + 三种处置状态（label 复用 reportStatusMeta 单一来源；默认待处理=工作队列） */
const FILTERS: { key: string; label: string }[] = [
  { key: "all", label: "全部" },
  ...(Object.keys(reportStatusMeta) as ReportStatus[]).map((k) => ({
    key: k,
    label: reportStatusMeta[k].label,
  })),
];

export default function ReportsPanel() {
  const toast = useToast();
  const [filter, setFilter] = useState("pending");
  const [reports, setReports] = useState<ReportRecord[] | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setReports(await listAllReports(filter === "all" ? undefined : (filter as ReportStatus)));
    } catch (err) {
      setError(errText(err));
      setReports(null);
    } finally {
      setLoading(false);
    }
  }, [filter]);

  useEffect(() => { void load(); }, [load]);

  const patchLocal = (id: string, status: ReportStatus) =>
    setReports((list) => list?.map((r) => (r.id === id ? { ...r, status } : r)) ?? list);

  /** 仅改状态（处置 / 驳回） */
  const mark = async (r: ReportRecord, status: "resolved" | "rejected") => {
    const label = reportStatusMeta[status].label;
    if (!window.confirm(`确认将这条「${reportReasonLabel(r.reason)}」举报标记为「${label}」？`)) return;
    setBusyId(r.id);
    try {
      await setReportStatus(r.id, status);
      patchLocal(r.id, status);
      toast.show(`已标记为「${label}」，举报人可在「我的举报记录」查看`, "success");
    } catch (err) {
      toast.show(`操作失败：${errText(err)}`, "error", () => void mark(r, status));
    } finally {
      setBusyId(null);
    }
  };

  /** 删除被举报内容 + 标记已处置（双动作，见头注释的自愈说明） */
  const deleteAndResolve = async (r: ReportRecord) => {
    const kindText = r.targetKind === "comment" ? "评论" : "帖子";
    if (
      !window.confirm(
        `将删除被举报的${kindText}，并把举报标记为「已处置」。删除后不可恢复，确认继续？`
      )
    ) return;
    setBusyId(r.id);
    try {
      const outcome = await deleteReportTarget(r);
      await setReportStatus(r.id, "resolved");
      patchLocal(r.id, "resolved");
      if (outcome === "missing") toast.show("内容已不存在，已直接标记为「已处置」", "info");
      else toast.show(`已删除${kindText}并标记为「已处置」`, "success");
    } catch (err) {
      toast.show(`操作失败：${errText(err)}`, "error", () => void deleteAndResolve(r));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="lm-col" style={{ gap: 12 }}>
      <p className="lm-meta" style={{ margin: 0 }}>
        用户举报的内容队列。「查看现场」跳转被举报内容所在帖；处置结果对举报人可见（我的 → 举报记录）。
      </p>
      <ChipRow items={FILTERS} activeKey={filter} onChange={setFilter} ariaLabel="按处置状态筛选" />

      {loading && !reports ? (
        <SkeletonRows count={4} />
      ) : error ? (
        <ErrorBox title="举报列表加载失败" desc={error} onRetry={() => void load()} />
      ) : !reports?.length ? (
        <EmptyState
          icon={<IconFlag size={40} strokeWidth={1.5} />}
          text={filter === "pending" ? "没有待处理的举报，队列清空" : "当前筛选下没有举报记录"}
        />
      ) : (
        <ul className="lm-col" style={{ gap: 10, listStyle: "none", margin: 0, padding: 0 }}>
          {reports.map((r) => {
            const meta = reportStatusMeta[r.status];
            const busy = busyId === r.id;
            return (
              <li key={r.id} className="lm-card lm-card--pad lm-col" style={{ gap: 8 }}>
                <div className="lm-row lm-row--between" style={{ gap: 8 }}>
                  <span className="lm-row" style={{ gap: 6, minWidth: 0, alignItems: "center" }}>
                    <span aria-hidden style={{ display: "inline-flex", color: "var(--lemo-text-secondary)" }}>
                      <IconFlag size={15} strokeWidth={1.8} />
                    </span>
                    <b style={{ fontSize: 14 }}>{reportReasonLabel(r.reason)}</b>
                    <span className="lm-badge lm-badge--neutral">
                      {r.targetKind === "comment" ? "评论" : "帖子"}
                    </span>
                  </span>
                  <span className={`lm-badge lm-badge--${meta.tone}`}>{meta.label}</span>
                </div>

                {r.detail ? (
                  <p className="lm-meta lm-admin-clamp2" style={{ margin: 0 }}>
                    补充说明：{r.detail}
                  </p>
                ) : null}

                <div className="lm-row lm-row--between" style={{ gap: 8, flexWrap: "wrap" }}>
                  <span className="lm-meta">{timeAgo(r.created)}</span>
                  <span className="lm-row" style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                    <Link href={`/posts/${r.postId}`} className="lm-btn lm-btn--soft lm-btn--sm">
                      查看现场
                    </Link>
                    {r.status === "pending" ? (
                      <>
                        <Button
                          size="sm"
                          variant="danger"
                          loading={busy}
                          disabled={busyId !== null && !busy}
                          onClick={() => void deleteAndResolve(r)}
                        >
                          删除内容并处置
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={busyId !== null}
                          onClick={() => void mark(r, "resolved")}
                        >
                          处置
                        </Button>
                        <Button
                          size="sm"
                          variant="soft"
                          disabled={busyId !== null}
                          onClick={() => void mark(r, "rejected")}
                        >
                          驳回
                        </Button>
                      </>
                    ) : null}
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
