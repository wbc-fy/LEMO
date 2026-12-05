"use client";

/**
 * 「解除拉黑」确认面板（指南 33 交互：解除前明确影响，确认后移除，失败保留）。
 * 用 Radix Sheet 而不是 window.confirm：可键盘操作、文案能排版、CDP 可断言。
 */
import Button from "@/components/ui/Button";
import Sheet from "@/components/ui/Sheet";
import { unblockConfirmCopy } from "@/features/blocks/blocksModel";

export default function UnblockConfirmSheet({
  name,
  busy,
  onCancel,
  onConfirm,
}: {
  /** 待解除对象昵称；null = 面板关闭 */
  name: string | null;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const open = name !== null;
  const copy = unblockConfirmCopy(name ?? "");
  return (
    <Sheet open={open} onClose={onCancel} title={copy.title}>
      <div className="lm-blocks__confirm">
        <p className="lm-blocks__confirm-body">{copy.body}</p>
        <Button block loading={busy} onClick={onConfirm}>
          {copy.confirm}
        </Button>
        <Button block variant="soft" disabled={busy} onClick={onCancel}>
          取消
        </Button>
      </div>
    </Sheet>
  );
}
