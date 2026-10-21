"use client";

/**
 * 举报抽屉（批次6③）——帖子互动条（PostActions）与评论区（CommentSection）共用。
 * 结构：原因单选 chips（config.reportReasons）+ 补充说明（选填，限 200 字）+ 提交。
 * 提交走 api.submitReport（reports 集合）：
 *   - 成功 → toast「举报已提交」并关闭；
 *   - UNIQUE 冲突（同人已举报过该目标）→ 提示已收到，不算失败（服务端幂等兜底）；
 *   - 离线/未登录/网络错 → toast 服务端原因，不静默假成功（§04.2 错误态约束）。
 * 处置流转（待处理/已处置/未成立）由超管在 PocketBase /_/ 后台完成，本组件只写 pending 行；
 * 用户可在 /me/reports 查看自己举报的处理进度。
 * 模态约束：同一时刻只允许一个 Sheet 打开——调用方以 open 状态保证（举报入口互斥触发）。
 */
import { useEffect, useState } from "react";
import Button from "@/components/ui/Button";
import ChipRow from "@/components/ui/Chips";
import Sheet from "@/components/ui/Sheet";
import { useToast } from "@/components/ui/Toast";
import { submitReport } from "@/lib/api";
import { reportDetailMax, reportReasons } from "@/lib/config";
import type { ReportReason, ReportTargetKind } from "@/lib/types";

interface ReportSheetProps {
  open: boolean;
  onClose: () => void;
  targetKind: ReportTargetKind;
  /** 目标前端稳定 ID：帖子/评论 = legacyId；私信 = PB 行 id（批次12 语义分支） */
  targetId: string;
  /** 所属帖子 legacyId（post/comment 举报必填——举报只发生在帖子详情页；
   *  批次12：message 举报不传——私信是独立会话无所属帖，submitReport 序列化 ""） */
  postId?: string;
  /** 标题/文案后缀：区分举报对象（"帖子"/"评论"/"私信"） */
  targetLabel?: string;
}

export default function ReportSheet({
  open,
  onClose,
  targetKind,
  targetId,
  postId,
  targetLabel = "内容",
}: ReportSheetProps) {
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [detail, setDetail] = useState("");
  const [busy, setBusy] = useState(false);
  const toast = useToast();

  /* 每次打开重置表单：不带上一次半填状态（原因/说明全部清空） */
  useEffect(() => {
    if (open) {
      setReason(null);
      setDetail("");
    }
  }, [open]);

  const onSubmit = async () => {
    if (!reason || busy) return;
    setBusy(true);
    try {
      const fresh = await submitReport({
        targetKind,
        targetId,
        postId,
        reason,
        detail: detail.trim() || undefined,
      });
      toast.show(
        fresh
          ? "举报已提交，平台将尽快核查处理"
          : `你已举报过该${targetLabel}，无需重复提交`,
        fresh ? "success" : "info"
      );
      onClose();
    } catch (err) {
      // 离线/未登录/服务端原因：内联 toast，保留已填内容供重试
      toast.show(err instanceof Error ? err.message : "提交失败，请稍后重试", "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open={open} onClose={onClose} title={`举报${targetLabel}`}>
      <div className="lm-col" style={{ gap: 12 }}>
        <span className="lm-field__label">选择举报原因（必选）</span>
        <ChipRow
          items={reportReasons}
          activeKey={reason ?? ""}
          onChange={(key) => setReason(key as ReportReason)}
          ariaLabel="举报原因"
        />
        <textarea
          className="lm-input"
          rows={3}
          maxLength={reportDetailMax}
          placeholder={`补充说明（选填，${reportDetailMax} 字以内）…`}
          aria-label="举报补充说明"
          value={detail}
          onChange={(e) => setDetail(e.target.value)}
          style={{ resize: "vertical" }}
        />
        <Button block loading={busy} disabled={!reason} onClick={() => void onSubmit()}>
          提交举报
        </Button>
        <p className="lm-meta" style={{ textAlign: "center" }}>
          举报将进入平台内容安全核查；处理进度可在「我的举报记录」中查看
        </p>
      </div>
    </Sheet>
  );
}
