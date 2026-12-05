"use client";

/**
 * 黑名单（指南 33，路由 /me/blocks）
 *
 * 版式对齐概念图：顶栏「黑名单」→ 说明条（作用范围一句话）→ 清单
 * （头像 + 昵称 + 「已加入黑名单」+ 右侧「解除」胶囊，行间发丝线）。
 * 状态与数据在 useBlocks，渲染分支在 BlocksLoader，本文件只做壳。
 *
 * 不变契约：
 * - 仅本人可访问（useAuth 门控 + PB list 规则仅本人可见，被拉黑方 200-空=反枚举）；
 * - 私信功能关闭时整页空态、/me 入口同步隐藏（featureFlags.privateMessages）；
 * - 解除二次确认后再调 unblockUser，失败回滚保留原记录。
 */
import { useEffect, useRef, useState } from "react";
import { EmptyState } from "@/components/ui/States";
import { IconBan } from "@/components/ui/Icons";
import TopBar from "@/components/ui/TopBar";
import BlocksLoader from "@/features/blocks/BlocksLoader";
import { blockDisplayName, BLOCKS_SCOPE_NOTE } from "@/features/blocks/blocksModel";
import UnblockConfirmSheet from "@/features/blocks/UnblockConfirmSheet";
import useBlocks from "@/features/blocks/useBlocks";
import { featureFlags } from "@/lib/config";
import type { BlockEntry } from "@/lib/types";

export default function MyBlocksPage() {
  const { status, items, busyId, retry, unblock, myId } = useBlocks();
  /* 待解除的行：点「解除」先进确认面板，确认后才真正调接口 */
  const [pending, setPending] = useState<BlockEntry | null>(null);
  /* 当前身份快照：异步 confirm 回来时用它判断"还是不是同一个人" */
  const ownerRef = useRef<string | null>(myId);
  ownerRef.current = myId;
  /* 当前待确认项快照：同账号下旧 confirm 也不得关闭后来的新弹层 */
  const pendingRef = useRef<BlockEntry | null>(pending);
  pendingRef.current = pending;

  /* V3.1.1 身份隔离：换号/登出时关掉确认面板，避免把上一个账号的行带进新会话 */
  useEffect(() => {
    setPending(null);
  }, [myId]);

  /* 渲染层 owner 校验：pending 行不属于当前会话时一律按"没有待确认项"处理 */
  const safePending = pending && myId && pending.blockerId === myId ? pending : null;

  const confirm = async () => {
    const row = safePending;
    if (!row) return;
    const owner = myId;
    await unblock(row);
    // 换号后不得关闭新账号的弹层；同账号下旧 confirm 也不得关闭后来的新弹层
    if (ownerRef.current === owner && pendingRef.current?.id === row.id) setPending(null);
  };

  return (
    <>
      <TopBar title="黑名单" showBack backHref="/me" />
      <div className="lm-page lm-blocks">
        {!featureFlags.privateMessages ? (
          <EmptyState icon={<IconBan size={40} strokeWidth={1.5} />} text="黑名单功能暂未开放" />
        ) : (
          <>
            <p className="lm-blocks__note">{BLOCKS_SCOPE_NOTE}</p>
            <BlocksLoader
              status={status}
              items={items}
              busyId={busyId}
              ownerId={myId}
              onRetry={retry}
              onUnblock={setPending}
            />
          </>
        )}
      </div>

      <UnblockConfirmSheet
        name={safePending ? blockDisplayName(safePending) : null}
        busy={busyId !== null}
        onCancel={() => setPending(null)}
        onConfirm={() => void confirm()}
      />
    </>
  );
}
