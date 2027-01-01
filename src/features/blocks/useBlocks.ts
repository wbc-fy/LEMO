"use client";

/**
 * 黑名单数据态（指南 33）：身份门控 → 拉取 → 解除（乐观移除 + 失败回滚）。
 *
 * 与旧页面的差别（指南要求）：
 * - **接口失败要能显示重试**：走 getMyBlocksStrict（不吞异常），失败落 error 态；
 *   旧 getMyBlocks 内部吞错返回 []，失败会伪装成"空黑名单"。
 * - 解除失败保留原记录并回滚到原位置（不静默丢掉那行）。
 *
 * V3.1.1 身份隔离：
 * - 身份一变就清列表（不等新资料加载完），旧账号的拉黑记录不会留在屏上；
 * - 解除拉黑这类**写操作**绑定发起时的 owner + 操作令牌：换号后旧请求的成功提示、
 *   失败回滚、busy 复位一律丢弃，不会把 A 的记录插进 B 的列表。
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useToast } from "@/components/ui/Toast";
import { useAccountList, type AccountListStatus } from "@/features/auth/useAccountList";
import { removeBlockRow, restoreBlockRow } from "@/features/blocks/blocksModel";
import { getMyBlocksStrict, unblockUser } from "@/lib/api";
import { createRequestGate } from "@/lib/requestGate";
import type { BlockEntry } from "@/lib/types";

export type BlocksStatus = AccountListStatus;

export default function useBlocks() {
  const {myId,items,setItems,status,retry} = useAccountList(getMyBlocksStrict);
  const toast = useToast();
  const [busyId,setBusyId] = useState<string | null>(null);
  // 解除操作只随身份失效，普通列表重试不影响进行中的写入。
  const actionGate = useRef(createRequestGate());
  const ownerRef = useRef(myId);
  ownerRef.current = myId;
  useEffect(()=>{
    setBusyId(null);
    return ()=>actionGate.current.invalidate();
  },[myId]);

  /** 解除拉黑：乐观移除，失败插回原位置并提示。
   *  V3.1.1：写操作也要绑定"发起时的身份"——换号后服务器/UI 都可能已换人，
   *  旧请求的回滚、toast、busy 复位一律不得作用到新账号的列表上。 */
  const unblock = useCallback(
    async (row: BlockEntry) => {
      const owner = myId;
      if (!owner) return;
      // 渲染层/调用方可能延迟拿到别的会话的行：不属于当前身份一律拒绝执行
      if (row.blockerId !== owner) return;
      const token = actionGate.current.begin();
      const stillSameSession = () =>
        ownerRef.current === owner && actionGate.current.isCurrent(token);
      const index = items.findIndex((item) => item.id === row.id);
      const snapshot = items;
      setBusyId(row.id);
      setItems(removeBlockRow(items, row.id));
      try {
        await unblockUser(row.blockedId, owner);
        if (!stillSameSession()) return;
        toast.show("已解除拉黑", "success");
      } catch (err) {
        if (!stillSameSession()) return;
        setItems((prev) => restoreBlockRow(prev, row, index < 0 ? snapshot.length : index));
        toast.show(err instanceof Error ? err.message : "操作失败，请稍后重试", "error");
      } finally {
        if (stillSameSession()) setBusyId(null);
      }
    },
    [items, toast, myId]
  );

  return { status, items, busyId, retry, unblock, myId };
}
