"use client";

/**
 * 举报处理面板（批次7）：分页举报队列（listRule 的 isAdmin 分支放行，探针 P5 实证）。
 *
 * 处置动作（仅 pending 行显示，全部 站内确认 二次确认——全仓删除场景先例）：
 *   [处置内容按钮]（danger）：deleteReportTarget 处置目标 → 标记 resolved。
 *     三种目标三种可逆性（迁移 1793132800 后）：私信=双端软删隐藏、
 *     **帖子=移入回收站**（30 天内可恢复，按钮文案随之改成「移入回收站并处置」）、
 *     评论=硬删不可逆。帖子不再硬删的理由：举报处置误判的成本远高于多留 30 天。
 *     返回 "missing"（目标已被作者自删/重复处置）→ toast info「内容已不存在，
 *     直接标记已处置」，不视为失败；
 *   [处置] → resolved；[驳回] → rejected。
 * 操作后重读当前页，末页清空则返回上页。
 *
 * ⚠️ 已知边角：「删除内容并处置」两步（删内容 → 改状态）之间失败会留下
 * 「内容已删但举报仍 pending」——刷新核实后可单独标记处置，不自动重放删除。
 */
import {GuardianReview} from "@/features/youth/Youth";
import PrivacyRequests from "@/features/reports/PrivacyRequests";
import { SafetyReview } from "@/features/reports/SafetyTickets";
import ChoiceMenu from "@/components/ui/ChoiceMenu";
import { confirmAction } from "@/components/ui/ActionDialog";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import Sheet from "@/components/ui/Sheet";
import Button from "@/components/ui/Button";
import ChipRow from "@/components/ui/Chips";
import { IconFlag } from "@/components/ui/Icons";
import { EmptyState, ErrorBox, SkeletonRows } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { deleteReportTarget, reportQueue, listReportAudit, setReportStatus, type ReportAuditRow } from "@/lib/api";
import { reportReasons, reportReasonLabel, reportStatusMeta } from "@/lib/config";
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

export default function ReportsPanel({ completed = false, overdueOnly = false }: { completed?: boolean; overdueOnly?: boolean }) {
  const toast = useToast();
  const [filter, setFilter] = useState(completed ? "resolved" : "pending");
  const [kind, setKind] = useState<ReportRecord["targetKind"]>();
  const [reason, setReason] = useState<ReportRecord["reason"]>();
  const [overdue, setOverdue] = useState(overdueOnly);
  const [today, setToday] = useState(completed);
  const [oldest, setOldest] = useState(!completed);
  const [page, setPage] = useState(1);
  const [counts, setCounts] = useState({ total: 0, pages: 1 });
  const [reports, setReports] = useState<ReportRecord[] | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  /* 私信上下文抽屉目标（批次12：message 行「核查举报消息」，null=关闭） */
  const [ctxMsgId, setCtxMsgId] = useState<string | null>(null);
  /* 竞态闸：快切筛选时两个 load 在途，晚到的旧响应会覆盖新筛选结果
     （隔离 UI 腿实锤：pending 空响应盖掉 all 的行列表）——seq 只认最后一次 */
  const loadSeq = useRef(0);

  const load = useCallback(async () => {
    const my = ++loadSeq.current;
    setLoading(true);
    setError("");
    try {
      const rows = await reportQueue({
        status: filter === "all" ? undefined : filter as ReportStatus, kind, reason, oldest, today, overdue, page,
      });
      if (my !== loadSeq.current) return;
      if (page > rows.pages) { setPage(rows.pages); return; }
      setCounts({ total: rows.total, pages: rows.pages });
      setReports(rows.items);
    } catch (err) {
      if (my !== loadSeq.current) return;
      setError(errText(err));
      setReports(null);
    } finally {
      if (my === loadSeq.current) setLoading(false);
    }
  }, [filter, kind, reason, oldest, today, overdue, page]);

  useEffect(() => { void load(); }, [load]);

  /* B6 处置对话框：内部备注（审计表）与举报者可见结论分开填 */
  const [resolving, setResolving] = useState<{ id: string; status: "resolved" | "rejected" } | null>(null);
  const [noteInternal, setNoteInternal] = useState("");
  const [noteResult, setNoteResult] = useState("");
  const [auditFor, setAuditFor] = useState<string | null>(null);
  const [auditRows, setAuditRows] = useState<ReportAuditRow[] | null>(null);

  const auditSeq = useRef(0);
  const [auditError, setAuditError] = useState(false);
  const toggleAudit = async (id: string) => {
    const token = ++auditSeq.current;
    setAuditError(false);
    if (auditFor === id) { setAuditFor(null); setAuditRows(null); return; }
    setAuditFor(id);
    setAuditRows(null);
    try {
      const rows = await listReportAudit(id);
      if (auditSeq.current === token) setAuditRows(rows);
    } catch { if (auditSeq.current === token) setAuditError(true); }
  };

  const reload = () => {
    auditSeq.current++;
    setAuditFor(null);
    void load();
  };

  /** 仅改状态（处置 / 驳回）：B6 开对话框填双备注后确认 */
  const mark = (r: ReportRecord, status: "resolved" | "rejected") => {
    setNoteInternal("");
    setNoteResult("");
    setResolving({ id: r.id, status });
  };

  const confirmResolve = async () => {
    if (!resolving || busyId) return;
    const { id, status } = resolving;
    const label = reportStatusMeta[status].label;
    setBusyId(id);
    try {
      await setReportStatus(id, status, { handleNote: noteInternal, resultNote: noteResult });
      reload();
      setResolving(null);
      toast.show(`已标记为「${label}」，举报人可在「我的举报记录」查看结论`, "success");
    } catch (err) {
      const msg = errText(err);
      // 冲突（另一管理员先处理）：提示最新结果并重拉，不重试旧动作
      if (msg.includes("已被处理")) { setResolving(null); reload(); }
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
      !await confirmAction(isMsg ? "隐藏私信" : "删除内容",
        isMsg
          ? `将隐藏被举报的私信（双方聊天记录中均移除，保留审计痕迹），并把举报标记为「已处置」。确认继续？`
          : r.targetKind === "post" ? "将帖子移入回收站并处置举报。帖子可在 30 天内恢复，确认继续？"
          : `将删除被举报的${label}，并把举报标记为「已处置」。删除后不可恢复，确认继续？`
      )
    ) return;
    let acted = false;
    setBusyId(r.id);
    try {
      const outcome = await deleteReportTarget(r);
      acted = true;
      const conclusion = outcome === "missing" ? "核查时目标已不存在" :
        isMsg ? "已隐藏违规私信" : r.targetKind === "post" ? "违规帖子已移入回收站" : "已删除违规评论";
      await setReportStatus(r.id, "resolved", { resultNote: conclusion, handleNote: conclusion });
      reload();
      if (outcome === "missing") toast.show("内容已不存在，已直接标记为「已处置」", "info");
      else toast.show(isMsg ? `已隐藏${label}并标记为「已处置」` : `已删除${label}并标记为「已处置」`, "success");
    } catch (err) {
      reload();
      toast.show(acted ? "内容已处理或不存在，举报状态待核实，请刷新后查看" : "操作结果待核实：" + errText(err), "error");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="lm-col" style={{ gap: 12 }}>
      <SafetyReview />
      <PrivacyRequests admin />
      <GuardianReview />
      <p className="lm-meta" style={{ margin: 0 }}>
        用户举报的内容队列。「查看现场」跳转被举报内容所在帖；处置结果对举报人可见（我的 → 举报记录）。
      </p>
      <fieldset className="lm-flow-tools" disabled={!!busyId}>
        <ChipRow items={FILTERS} activeKey={filter} onChange={key => { setFilter(key); setToday(false); setOverdue(false); setPage(1); }} ariaLabel="按处置状态筛选" />
        <div className="lm-flow-row">
          {filter === "pending" && <button aria-pressed={overdue} onClick={() => { setOverdue(!overdue); setPage(1); }}>等待满 24 小时</button>}
          {filter === "resolved" && <button aria-pressed={today} onClick={() => { setToday(!today); setPage(1); }}>仅今日处置（UTC）</button>}
          <ChoiceMenu label="举报对象" value={kind ?? ""} options={[{ value: "", label: "全部对象" }, { value: "post", label: "帖子" },
            { value: "comment", label: "评论" }, { value: "message", label: "私信" }]}
            onChange={value => { setKind(value as typeof kind || undefined); setPage(1); }} />
          <ChoiceMenu label="举报原因" value={reason ?? ""} options={[{ value: "", label: "全部原因" },
            ...reportReasons.map(item => ({ value: item.key, label: item.label }))]}
            onChange={value => { setReason(value as typeof reason || undefined); setPage(1); }} />
          <button aria-pressed={oldest} onClick={() => { setOldest(!oldest); setPage(1); }}>{oldest ? "最早优先" : "最新优先"}</button>
          <button disabled={loading} onClick={reload}>刷新</button>
        </div>
      </fieldset>

      {loading ? (
        <SkeletonRows count={4} />
      ) : error ? (
        <ErrorBox title="举报列表加载失败" desc={error} onRetry={() => void load()} />
      ) : !reports?.length ? (
        <EmptyState
          icon={<IconFlag size={40} strokeWidth={1.5} />}
          text={!overdue && !kind && !reason && filter === "pending" ? "没有待处理的举报，队列清空" : "当前筛选下没有举报记录"}
        />
      ) : (
        <ul className="lm-col" style={{ gap: 10, listStyle: "none", margin: 0, padding: 0 }}>
          <li className="lm-meta" role="status">共 {counts.total} 条 · 第 {page} / {counts.pages} 页</li>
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

                {r.status === "pending" && r.created && Date.now() - Date.parse(r.created) >= 86400000 && <strong className="lm-meta">已等待至少 24 小时</strong>}
                {r.detail ? (
                  <p className="lm-meta lm-flow-wrap" style={{ margin: 0 }}>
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
                    {auditError ? <p role="alert">审计记录读取失败，请收起后重试</p> : auditRows === null ? (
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
                    <Button size="sm" variant="soft" disabled={busyId !== null} onClick={() => void toggleAudit(r.id)}>
                      {auditFor === r.id ? "收起审计" : "审计痕"}
                    </Button>
                    {r.contextHref ? (
                      <Link href={r.contextHref} className="lm-btn lm-btn--soft lm-btn--sm">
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
                        核查举报消息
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

      {!loading && !error && counts.pages > 1 && <div className="lm-flow-row">
        <button disabled={!!busyId || page <= 1} onClick={() => setPage(page - 1)}>上一页</button>
        <span>第 {page} / {counts.pages} 页</span>
        <button disabled={!!busyId || page >= counts.pages} onClick={() => setPage(page + 1)}>下一页</button>
      </div>}
      {/* 私信上下文抽屉（批次12 Q3；模态单层——本面板唯一 Sheet，打开期间处置按钮 disabled） */}
      <MessageContextSheet
        open={ctxMsgId !== null}
        messageId={ctxMsgId ?? ""}
        onClose={() => setCtxMsgId(null)}
      />
      {resolving ? (
        <Sheet open title={"举报编号 " + resolving.id} onClose={() => { if (!busyId) setResolving(null); }}>
        <div className="lm-card lm-card--pad lm-col" style={{ gap: 8 }}>
          <p className="lm-card__title" style={{ margin: 0 }}>
            {resolving.status === "rejected" ? "确认驳回举报" : "确认已处置"}（内部备注与公开结论分开）
          </p>
          <textarea
            className="lm-input"
            rows={2}
            maxLength={500} required aria-label="内部处置备注"
            placeholder="内部处置备注（仅管理员可见，进审计表）"
            value={noteInternal}
            onChange={(e) => setNoteInternal(e.target.value)}
          />
          <textarea
            className="lm-input"
            rows={2}
            maxLength={500} required aria-label="给举报者的结论"
            placeholder="给举报者的结论（必填，勿披露隐私）"
            value={noteResult}
            onChange={(e) => setNoteResult(e.target.value)}
          />
          <div className="lm-row" style={{ gap: 8 }}>
            <Button size="sm" variant="primary" disabled={!noteInternal.trim() || !noteResult.trim()} loading={busyId === resolving.id} onClick={() => void confirmResolve()}>
              {resolving.status === "rejected" ? "确认驳回" : "确认处置"}
            </Button>
            <Button size="sm" variant="soft" disabled={!!busyId} onClick={() => setResolving(null)}>取消</Button>
          </div>
        </div>
        </Sheet>
      ) : null}
    </div>
  );
}