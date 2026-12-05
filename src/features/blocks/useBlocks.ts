"use client";

/**
 * 黑名单数据态（指南 33）：身份门控 → 拉取 → 解除（乐观移除 + 失败回滚）。
 *
 * 与旧页面的差别（指南要求）：
 * - **接口失败要能显示重试**：走 getMyBlocksStrict（不吞异常），失败落 error 态；
 *   旧 getMyBlocks 内部吞错返回 []，失败会伪装成"空黑名单"。
 * - 解除失败保留原记录并回滚到原位置（不静默丢掉那行）。
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useToast } from "@/components/ui/Toast";
import { useAuth } from "@/features/auth/useAuth";
import { removeBlockRow, restoreBlockRow } from "@/features/blocks/blocksModel";
import { getMyBlocksStrict, unblockUser } from "@/lib/api";
import { createRequestGate } from "@/lib/requestGate";
import type { BlockEntry } from "@/lib/types";

export type BlocksStatus = "login" | "loading" | "error" | "ready";

export default function useBlocks() {
  const { user, loggedOut, ready } = useAuth();
  const toast = useToast();
  const myId = user?.id ?? null;

  const [items, setItems] = useState<BlockEntry[]>([]);
  const [status, setStatus] = useState<BlocksStatus>("loading");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  /* 竞态：身份切换/重试时只接最后一次响应（登出分支也要 invalidate，见 requestGate） */
  const gate = useRef(createRequestGate());

  useEffect(() => {
    if (!ready) return;
    if (!myId) {
      // 登出/换号：作废在途请求，避免上一个身份的列表在登出后写回
      gate.current.invalidate();
      setItems([]);
      setBusyId(null);
      setStatus(loggedOut ? "login" : "login");
      return;
    }
    const my = gate.current.begin();
    setStatus("loading");
    getMyBlocksStrict()
      .then((list) => {
        if (!gate.current.isCurrent(my)) return;
        setItems(list);
        setStatus("ready");
      })
      .catch(() => {
        if (!gate.current.isCurrent(my)) return;
        setItems([]);
        setStatus("error");
      });
  }, [myId, ready, loggedOut, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  /** 解除拉黑：乐观移除，失败插回原位置并提示 */
  const unblock = useCallback(
    async (row: BlockEntry) => {
      const index = items.findIndex((item) => item.id === row.id);
      const snapshot = items;
      setBusyId(row.id);
      setItems(removeBlockRow(items, row.id));
      try {
        await unblockUser(row.blockedId);
        toast.show("已解除拉黑", "success");
      } catch (err) {
        setItems((prev) => restoreBlockRow(prev, row, index < 0 ? snapshot.length : index));
        toast.show(err instanceof Error ? err.message : "操作失败，请稍后重试", "error");
      } finally {
        setBusyId(null);
      }
    },
    [items, toast]
  );

  return { status, items, busyId, retry, unblock, myId };
}
