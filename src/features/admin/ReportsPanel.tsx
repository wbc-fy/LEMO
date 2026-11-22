"use client";

/**
 * 举报处理面板（批次7）：全量举报队列（listRule 的 isAdmin 分支放行，探针 P5 实证）。
 *
 * 处置动作（仅 pending 行显示，全部 window.confirm 二次确认——全仓删除场景先例）：
 *   [处置内容按钮]（danger）：deleteReportTarget 处置目标 → 标记 resolved。
 *     三种目标三种可逆性（迁移 1793132800 后）：私信=双端软删隐藏、
 *     **帖子=移入回收站**（30 天内可恢复，按钮文案随之改成「移入回收站并处置」）、
 *     评论=硬删不可逆。帖子不再硬删的理由：举报处置误判的成本远高于多留 30 天。
 *     返回 "missing"（目标已被作者自删/重复处置）→ toast info「内容已不存在，
 *     直接标记已处置」，不视为失败；
 *   [处置] → resolved；[驳回] → rejected。
 * 操作成功后**本地更新行状态**（不整表重拉）+ toast；失败 toast 真错误 + 重试按钮。
 *
 * ⚠️ 已知边角：「删除内容并处置」两步（删内容 → 改状态）之间失败会留下
 * 「内容已删但举报仍 pending」——重试即走 "missing" 分支补记 resolved，可自愈。
 */
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import Button from "@/components/ui/Button";
import ChipRow from "@/components/ui/Chips";
import { IconFlag } from "@/components/ui/Icons";
import { EmptyState, ErrorBox, SkeletonRows } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { deleteReportTarget, listAllReports, listReportAudit, setReportStatus, type ReportAuditRow } from "@/lib/api";
import { reportReasonLabel, reportStatusMeta } from "@/lib/config";
import type { ReportRecord, ReportStatus } from "@/lib/types";
import { timeAgo } from "@/lib/utils";
import MessageContextSheet from "./MessageContextSheet";
import { errText } from "./shared";

/** 举报目标文案（批次12 三分支；message 处置=hide 路由双端软删留审计痕，
 *  文案用「隐藏」不用「删除」——语义诚实，与 deleteReportTarget 实现对齐） */
const kindText = (k: ReportRecord["targetKind"]): string =>
  k === "comment" ? "评论" : k === "message" ? "私信" : "帖子";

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
  /* 私信上下文抽屉目标（批次12：message 行「查看上下文」，null=关闭） */
  const [ctxMsgId, setCtxMsgId] = useState<string | null>(null);
  /* 竞态闸：快切筛选时两个 load 在途，晚到的旧响应会覆盖新筛选结果
     （隔离 UI 腿实锤：pending 空响应盖掉 all 的行列表）——seq 只认最后一次 */
  const loadSeq = useRef(0);

  const load = useCallback(async () => {
    const my = ++loadSeq.current;
    setLoading(true);
    setError("");
    try {
      const rows = await listAllReports(filter === "all" ? undefined : (filter as ReportStatus));
      if (my !== loadSeq.current) return;
      setReports(rows);
    } catch (err) {
      if (my !== loadSeq.current) return;
      setError(errText(err));
      setReports(null);
    } finally {
      if (my === loadSeq.current) setLoading(false);
    }
  }, [filter]);

  useEffect(() => { void load(); }, [load]);

  /* B6 处置对话框：内部备注（审计表）与举报者可见结论分开填 */
  const [resolving, setResolving] = useState<{ id: string; status: "resolved" | "rejected" } | null>(null);
  const [noteInternal, setNoteInternal] = useState("");
  const [noteResult, setNoteResult] = useState("");
  const [auditFor, setAuditFor] = useState<string | null>(null);
  const [auditRows, setAuditRows] = useState<ReportAuditRow[] | null>(null);

  const toggleAudit = async (id: string) => {
    if (auditFor === id) { setAuditFor(null); setAuditRows(null); return; }
    setAuditFor(id);
    setAuditRows(null);
    try { setAuditRows(await listReportAudit(id)); } catch { setAuditRows([]); }
  };

  const patchLocal = (id: string, status: ReportStatus) =>
    setReports((list) => list?.map((r) => (r.id === id ? { ...r, status } : r)) ?? list);

  /** 仅改状态（处置 / 驳回）：B6 开对话框填双备注后确认 */
  const mark = (r: ReportRecord, status: "resolved" | "rejected") => {
    setNoteInternal("");
    setNoteResult("");
    setResolving({ id: r.id, status });
  };

  const confirmResolve = async () => {
    if (!resolving) return;
    const { id, status } = resolving;
    const label = reportStatusMeta[status].label;
    setBusyId(id);
    try {
      await setReportStatus(id, status, { handleNote: noteInternal, resultNote: noteResult });
      patchLocal(id, status);
      setResolving(null);
      toast.show(`已标记为「${label}」，举报人可在「我的举报记录」查看结论`, "success");
    } catch (err) {
      const msg = errText(err);
      // 冲突（另一管理员先处理）：提示最新结果并重拉，不重试旧动作
      toast.show(msg.includes("已被处理") ? msg : `操作失败：${msg}`, "error", () => void load());
    } finally {
      setBusyId(null);
    }
  };

  /** 删除被举报内容 + 标记已处置（双动作，见头注释的自愈说明；
   *  批次12：message 分支 deleteReportTarget 走 hide 路由=双端软删，
   *  confirm/toast 文案用「隐藏」——软删留审计痕可逆，与硬删语义区分） */
  const deleteAndResolve = async (r: ReportRecord) => {
    const label = kindText(r.targetKind);
    const isMsg = r.targetKind === "message";
    if (
      !window.confirm(
        isMsg
          ? `将隐藏被举报的私信（双方聊天记录中均移除，保留审计痕迹），并把举报标记为「已处置」。确认继续？`
          : `将删除被举报的${label}，并把举报标记为「已处置」。删除后不可恢复，确认继续？`
      )
    ) return;
    setBusyId(r.id);
    try {
      const outcome = await deleteReportTarget(r);
      await setReportStatus(r.id, "resolved");
      patchLocal(r.id, "resolved");
      if (outcome === "missing") toast.show("内容已不存在，已直接标记为「已处置」", "info");
      else toast.show(isMsg ? `已隐藏${label}并标记为「已处置」` : `已删除${label}并标记为「已处置」`, "success");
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
                    <span className="lm-badge lm-badge--neutral">{kindText(r.targetKind)}</span>
                  </span>
                  <span className={`lm-badge lm-badge--${meta.tone}`}>{meta.label}</span>
                </div>

                {r.detail ? (
                  <p className="lm-meta lm-admin-clamp2" style={{ margin: 0 }}>
                    补充说明：{r.detail}
                  </p>
                ) : null}
                {r.status !== "pending" ? (
                  <p className="lm-meta" style={{ margin: 0 }}>
                    处置人 {r.handlerId || "—"} · {r.resolvedAt ? timeAgo(r.resolvedAt) : "—"}
                    {r.resultNote ? ` · 给举报者的结论：${r.resultNote}` : ""}
                  </p>
                ) : null}
                {auditFor === r.id ? (
                  <div className="lm-col" style={{ gap: 4 }}>
                    {auditRows === null ? (
                      <p className="lm-meta" style={{ margin: 0 }}>审计痕读取中…</p>
                    ) : auditRows.length === 0 ? (
                      <p className="lm-meta" style={{ margin: 0 }}>无审计痕（旧数据或落痕失败）。</p>
                    ) : (
                      auditRows.map((ar) => (
                        <p key={ar.id} className="lm-meta" style={{ margin: 0 }}>
                          [{ar.action}] {ar.created ? timeAgo(ar.created) : ""} 处置人 {ar.handlerId || "—"} · 前态 {ar.beforeState || "—"} → 后态 {ar.afterState || "—"}
                          {ar.handleNote ? ` · 内部备注：${ar.handleNote}` : ""}
                        </p>
                      ))
                    )}
                  </div>
                ) : null}

                <div className="lm-row lm-row--between" style={{ gap: 8, flexWrap: "wrap" }}>
                  <span className="lm-meta">{timeAgo(r.created)}</span>
                  <span className="lm-row" style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                    {/* 查看现场仅 postId 非空渲染（批次12：message 举报无所属帖，
                        且私信无公开现场可看——上下文经服务端审计闸门走抽屉） */}
                    <Button size="sm" variant="soft" disabled={busyId !== null} onClick={() => void toggleAudit(r.id)}>
                      {auditFor === r.id ? "收起审计" : "审计痕"}
                    </Button>
                    {r.postId ? (
                      <Link href={`/posts/${r.postId}`} className="lm-btn lm-btn--soft lm-btn--sm">
                        查看现场
                      </Link>
                    ) : null}
                    {r.targetKind === "message" ? (
                      <Button
                        size="sm"
                        variant="soft"
                        disabled={busyId !== null}
                        onClick={() => setCtxMsgId(r.targetId)}
                      >
                        查看上下文
                      </Button>
                    ) : null}
                    {r.status === "pending" ? (
                      <>
                        <Button
                          size="sm"
                          variant="danger"
                          loading={busy}
                          disabled={busyId !== null && !busy}
                          onClick={() => void deleteAndResolve(r)}
                        >
                          {/* 三种目标三种可逆性，文案必须各自诚实（迁移 1793132800）：
                              私信=双端软删隐藏、帖子=进回收站 30 天可恢复、评论=硬删不可逆 */}
                          {r.targetKind === "message"
                            ? "隐藏并处置"
                            : r.targetKind === "post"
                              ? "移入回收站并处置"
                              : "删除内容并处置"}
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

      {/* 私信上下文抽屉（批次12 Q3；模态单层——本面板唯一 Sheet，打开期间处置按钮 disabled） */}
      <MessageContextSheet
        open={ctxMsgId !== null}
        messageId={ctxMsgId ?? ""}
        onClose={() => setCtxMsgId(null)}
      />
      {resolving ? (
        <div className="lm-card lm-card--pad lm-col" style={{ gap: 8 }}>
          <p className="lm-card__title" style={{ margin: 0 }}>
            确认{reportStatusMeta[resolving.status].label}（内部备注与举报者结论分开）
          </p>
          <textarea
            className="lm-input"
            rows={2}
            placeholder="内部处置备注（仅管理员可见，进审计表）"
            value={noteInternal}
            onChange={(e) => setNoteInternal(e.target.value)}
          />
          <textarea
            className="lm-input"
            rows={2}
            placeholder="给举报者的结论（我的举报记录可见；留空则只显状态）"
            value={noteResult}
            onChange={(e) => setNoteResult(e.target.value)}
          />
          <div className="lm-row" style={{ gap: 8 }}>
            <Button size="sm" variant="primary" loading={busyId === resolving.id} onClick={() => void confirmResolve()}>
              确认{reportStatusMeta[resolving.status].label}
            </Button>
            <Button size="sm" variant="soft" onClick={() => setResolving(null)}>取消</Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}