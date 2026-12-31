"use client";

/** B7 运维观测页签：四类轻量观测最新快照 + 隔离恢复演练结果 + CDN 证书/回源。
 *  数据由服务器侧 scripts/observe.sh / recovery-drill.sh 落 ops_snapshots（凭据不出服务器）。 */
import { useCallback, useEffect, useState } from "react";
import { ErrorBox, SkeletonRows, EmptyState } from "@/components/ui/States";
import { listOpsSnapshots, type OpsSnapshotRow } from "@/lib/api";
import { timeAgo } from "@/lib/utils";

export default function OpsPanel() {
  const [rows, setRows] = useState<OpsSnapshotRow[] | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      setRows(await listOpsSnapshots(30));
    } catch (err) {
      setError(err instanceof Error ? err.message : "加载失败");
      setRows(null);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const obs = rows?.find((r) => r.kind === "observe");
  const drill = rows?.find((r) => r.kind === "drill");
  const p = (obs?.payload ?? {}) as Record<string, unknown>;
  const jobs = (p.jobs ?? {}) as Record<string, number>;
  const p2 = (r: OpsSnapshotRow | undefined, k: string) => ((r?.payload ?? {}) as Record<string, unknown>)[k];

  return (
    <div className="lm-col" style={{ gap: 12 }}>
      <p className="lm-meta" style={{ margin: 0 }}>
        服务器侧脚本落痕（scripts/observe.sh / recovery-drill.sh）：队列等待、各步结果、容器资源、源站流量、备份与演练。只读计数，不含凭据。
      </p>
      {!rows && !error ? (
        <SkeletonRows count={3} />
      ) : error ? (
        <ErrorBox title="观测痕加载失败" desc={error} onRetry={() => void load()} />
      ) : !rows?.length ? (
        <EmptyState text="还没有观测快照：在服务器跑 sh scripts/observe.sh 与 sh scripts/recovery-drill.sh。" />
      ) : (
        <>
          <section className="lm-card lm-card--pad lm-col" style={{ gap: 6 }}>
            <p className="lm-card__title" style={{ margin: 0 }}>最新观测（{obs?.created ? timeAgo(obs.created) : "—"} · sha {obs?.sha || "—"}）</p>
            <p className="lm-meta" style={{ margin: 0 }}>
              队列：排队 {jobs.pending ?? 0} / 加工 {jobs.running ?? 0} / 成功 {jobs.succeeded ?? 0} / 失败 {jobs.failed ?? 0} / 已清 {jobs.swept ?? 0} · 最老等待 {String(p.oldestPendingWaitSec ?? 0)}s
            </p>
            <p className="lm-meta" style={{ margin: 0 }}>各步：{JSON.stringify(p.stages ?? {})}</p>
            <p className="lm-meta" style={{ margin: 0 }}>容器峰值快照：{String(p.containers ?? "—")}</p>
            <p className="lm-meta" style={{ margin: 0 }}>源站流量(reqs/bytes)：{String(p.traffic ?? "—")}</p>
            <p className="lm-meta" style={{ margin: 0 }}>最新备份：{String(p.backupLatest ?? "—")} · CDN/证书：{String(p.cdn ?? "—")}</p>
          </section>
          <section className="lm-card lm-card--pad lm-col" style={{ gap: 6 }}>
            <p className="lm-card__title" style={{ margin: 0 }}>隔离恢复演练（{drill?.created ? timeAgo(drill.created) : "尚未跑"}）</p>
            {drill ? (
              <>
                <p className="lm-meta" style={{ margin: 0 }}>
                  备份 {String(p2(drill, "backup"))} · 耗时 {String(p2(drill, "durationSec"))}s · 完整性={String(p2(drill, "integrity") ?? "—")} · 文件引用可达={String(p2(drill, "fileRefOk"))} · 清单缺文件={String((p2(drill, "manifest") as { missing?: number } | undefined)?.missing ?? "—")}/{String((p2(drill, "manifest") as { checked?: number } | undefined)?.checked ?? "—")} · 文件来源={String(p2(drill, "storageFrom") ?? "—")}
                </p>
                <p className="lm-meta" style={{ margin: 0 }}>计数(恢复/生产)：{JSON.stringify(p2(drill, "counts") ?? {})}（match={String(p2(drill, "match"))}）</p>
                {p2(drill, "match") === false ? (
                  <p className="lm-meta" style={{ margin: 0 }}>计数差=备份后生产增量变更（预期差，非恢复失败）；过闸判据=可恢复性（integrity+清单+直链+快照写）。</p>
                ) : null}
              </>
            ) : (
              <p className="lm-meta" style={{ margin: 0 }}>在服务器跑 sh scripts/recovery-drill.sh 落第一次演练痕。</p>
            )}
          </section>
          <section className="lm-col" style={{ gap: 6 }}>
            <p className="lm-card__title" style={{ margin: 0 }}>历史快照</p>
            {rows.slice(0, 10).map((r) => (
              <p key={r.id} className="lm-meta" style={{ margin: 0 }}>
                [{r.kind}] {r.created ? timeAgo(r.created) : ""} · sha {r.sha || "—"}
              </p>
            ))}
          </section>
        </>
      )}
    </div>
  );
}
