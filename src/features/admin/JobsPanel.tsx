"use client";

/**
 * 加工队列面板（B2，ROADMAP 批 1）：upload_jobs 的运营视角。
 * 摘要经 /api/mod-parts/job-status 服务端映射（error 原文与对象键不出服务端）；
 * 重试走 /api/lemo/job-retry（管理员/超管、failed 专用、同文件去重闸）。
 * 作者侧同一摘要显示在 /me/parts 行内，口径单一来源 mapJobSummary。
 */
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import Button from "@/components/ui/Button";
import { EmptyState, ErrorBox, SkeletonRows } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { fetchJobSummaries, retryModJob, type ModJobSummary } from "@/lib/api/modparts";
import { timeAgo } from "@/lib/utils";
import { errText } from "./shared";

const STATUS_LABEL: Record<string, string> = {
  pending: "排队中",
  running: "加工中",
  succeeded: "已完成",
  failed: "失败",
  swept: "对象已清理",
};

export default function JobsPanel() {
  const toast = useToast();
  const [rows, setRows] = useState<ModJobSummary[] | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [retryingId, setRetryingId] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setRows(await fetchJobSummaries());
    } catch (err) {
      setError(errText(err));
      setRows(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const onRetry = async (jobId: string) => {
    setRetryingId(jobId);
    try {
      await retryModJob(jobId);
      toast.show("已重新入队，worker 下一轮领取", "success");
      await load();
    } catch (err) {
      toast.show(errText(err), "error");
    } finally {
      setRetryingId("");
    }
  };

  if (loading) return <SkeletonRows count={4} />;
  if (error) return <ErrorBox title="加工队列读不到" desc={error} onRetry={() => void load()} />;
  if (!rows?.length) return <EmptyState text="队列里没有任务。设计师上传改件后会自动入队。" />;

  return (
    <div className="lm-col" style={{ gap: 12 }}>
      <p className="lm-meta">重试只针对失败任务；同文件已有排队/加工中任务时服务端会拒（去重闸）。对象已清理的任务需作者重新上传。</p>
      {rows.map((j) => (
        <div key={j.jobId} className="lm-card lm-card--pad">
          <p className="lm-card__title">
            {STATUS_LABEL[j.status] ?? j.status} · {j.stageLabel || "—"}
          </p>
          <p className="lm-card__sub">
            {j.nextStep}
            {j.attempts > 0 ? ` · 已试 ${j.attempts} 次` : ""}
            {j.updated ? ` · ${timeAgo(j.updated)}` : ""}
          </p>
          <div className="lm-row">
            <Link href={`/mod-parts/${j.partId}`} className="lm-chip">看改件</Link>
            {j.status === "failed" && (
              <Button size="sm" variant="primary" loading={retryingId === j.jobId} onClick={() => void onRetry(j.jobId)}>
                重试加工
              </Button>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}