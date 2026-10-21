"use client";

/**
 * 私信举报上下文抽屉（批次12，Q3 可摘除模块——摘除举报链时整文件删除即可）。
 * ReportsPanel「查看上下文」消费：getMessageContext(messageId) →
 *   - null（401/403/404/网络失败一律）→「无法查看」诚实空态。这是确定性语义：
 *     服务端审计闸门=必须存在关联举报行（防操作员凭权任意窥私），拒绝无重试
 *     意义，故不提供 onRetry；
 *   - 有值 → 举报元信息 + 目标消息高亮 + 前后 ±5 条会话流（最小字段暴露：
 *     消息只有 text/时间/角色，用户只有 handle/name——服务端窄化，本组件照渲）。
 * 会话流按 senderId 判定「发送方/接收方」角色标注（不猜真实身份，最小知识）。
 */
import { useEffect, useState } from "react";
import Sheet from "@/components/ui/Sheet";
import { EmptyState, SkeletonRows } from "@/components/ui/States";
import { IconMail } from "@/components/ui/Icons";
import { getMessageContext } from "@/lib/api";
import { reportReasonLabel, reportStatusMeta } from "@/lib/config";
import type { MessageContext, ReportStatus } from "@/lib/types";
import { timeAgo } from "@/lib/utils";

interface MessageContextSheetProps {
  open: boolean;
  onClose: () => void;
  /** 被举报消息的 PB 行 id（message 类举报的 targetId） */
  messageId: string;
}

export default function MessageContextSheet({ open, onClose, messageId }: MessageContextSheetProps) {
  const [ctx, setCtx] = useState<MessageContext | null>(null);
  const [loading, setLoading] = useState(false);

  /* 每次打开重拉（状态可能已被其他操作员流转；关闭不清——重开 loading 覆盖） */
  useEffect(() => {
    if (!open || !messageId) return;
    let alive = true;
    setLoading(true);
    setCtx(null);
    getMessageContext(messageId)
      .then((data) => {
        if (alive) setCtx(data);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [open, messageId]);

  const name = (side: "sender" | "recipient", id: string) => {
    const u = ctx?.users[side];
    return u ? `${u.name}${u.handle ? `（@${u.handle}）` : ""}` : `用户 ${id.slice(0, 6)}`;
  };

  return (
    <Sheet open={open} onClose={onClose} title="私信举报上下文">
      {loading ? (
        <SkeletonRows count={4} />
      ) : !ctx ? (
        <EmptyState
          icon={<IconMail size={40} strokeWidth={1.5} />}
          text="无法查看该私信上下文：消息不存在，或没有关联的举报记录（服务端审计闸门拒绝）"
        />
      ) : (
        <div className="lm-col" style={{ gap: 14 }}>
          {/* 举报元信息 */}
          <section className="lm-panel lm-col" style={{ gap: 6, padding: 14 }}>
            <div className="lm-row" style={{ gap: 8 }}>
              <b style={{ fontSize: 14 }}>{reportReasonLabel(ctx.report.reason)}</b>
              {(() => {
                const meta =
                  reportStatusMeta[ctx.report.status as ReportStatus] ?? reportStatusMeta.pending;
                return <span className={`lm-badge lm-badge--${meta.tone}`}>{meta.label}</span>;
              })()}
            </div>
            {ctx.report.detail ? (
              <p className="lm-meta" style={{ margin: 0 }}>补充说明：{ctx.report.detail}</p>
            ) : null}
            <p className="lm-meta" style={{ margin: 0 }}>
              会话双方：{name("sender", ctx.target.senderId)} → {name("recipient", ctx.target.recipientId)}
              {ctx.report.created ? ` · 举报于 ${timeAgo(ctx.report.created)}` : ""}
            </p>
          </section>

          {/* 会话窗（±5 条，created 升序；目标行高亮） */}
          <section className="lm-col" style={{ gap: 8 }}>
            <span className="lm-field__label">会话上下文（被举报消息高亮）</span>
            <div className="lm-panel lm-col" style={{ gap: 0, padding: 6 }}>
              {ctx.context.map((m) => {
                const isTarget = m.id === ctx.target.id;
                const fromSender = m.senderId === ctx.target.senderId;
                return (
                  <div
                    key={m.id}
                    className="lm-col"
                    style={{
                      gap: 2,
                      padding: "8px 10px",
                      borderRadius: 8,
                      background: isTarget ? "var(--lemo-primary-soft)" : undefined,
                    }}
                  >
                    <span className="lm-meta" style={{ fontSize: 11 }}>
                      {fromSender ? "发送方" : "接收方"} · {timeAgo(m.created)}
                      {isTarget ? " · 被举报消息" : ""}
                    </span>
                    <span style={{ fontSize: 14, whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
                      {m.text}
                    </span>
                  </div>
                );
              })}
            </div>
            <p className="lm-meta" style={{ textAlign: "center", margin: 0 }}>
              上下文由服务端审计闸门放行（仅限存在关联举报的消息）；处置=「隐藏并处置」双端软删，留审计痕
            </p>
          </section>
        </div>
      )}
    </Sheet>
  );
}
