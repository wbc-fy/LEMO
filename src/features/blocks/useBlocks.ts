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
  /* 查询与写操作各一把闸：列表刷新不该把进行中的解除判过期，反之亦然 */
  const gate = useRef(createRequestGate());
  const actionGate = useRef(createRequestGate());
  /* 身份快照：render 期同步写入，异步回调恢复时用它判断"还是不是同一个人" */
  const ownerRef = useRef<string | null>(myId);
  ownerRef.current = myId;

  /* 身份一变就清场（与 ready 无关）：新账号资料还在路上时，旧账号的列表不能留在屏上 */
  const identityRef = useRef<string | null>(myId);
  useEffect(() => {
    if (identityRef.current === myId) return;
    identityRef.current = myId;
    gate.current.invalidate();
    actionGate.current.invalidate();
    setItems([]);
    setBusyId(null);
    setStatus(myId ? "loading" : "login");
  }, [myId]);

  useEffect(() => {
    if (!ready) return;
    if (!myId) {
      // 首次解析出"未登录"（identityRef 初值就是 null，上面的 identity effect 不会触发）
      gate.current.invalidate();
      actionGate.current.invalidate();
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
