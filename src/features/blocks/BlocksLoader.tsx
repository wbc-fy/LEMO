"use client";

/**
 * 黑名单页状态机渲染（指南 33 异常与边界）：
 * - 登录门控 → 未登录给登录提示（游客可返回浏览）
 * - 加载 → 三行骨架
 * - 失败 → ErrorBox +「重新加载」（接口失败显示重试，而不是伪装成空列表）
 * - 空 → 说明「还没有拉黑任何人」
 * - 有数据 → 清单
 */
import { EmptyState, ErrorBox, SkeletonRows } from "@/components/ui/States";
import { IconBan } from "@/components/ui/Icons";
import LoginPrompt from "@/features/auth/LoginPrompt";
import BlockList from "@/features/blocks/BlockList";
import type { BlocksStatus } from "@/features/blocks/useBlocks";
import type { BlockEntry } from "@/lib/types";

export default function BlocksLoader({
  status,
  items,
  busyId,
  ownerId,
  onRetry,
  onUnblock,
}: {
  status: BlocksStatus;
  items: BlockEntry[];
  busyId: string | null;
  /** 当前会话用户 id：渲染层再过滤一次，防上一会话的行在本会话残留 */
  ownerId: string | null;
  onRetry: () => void;
  onUnblock: (row: BlockEntry) => void;
}) {
  if (status === "login") return <LoginPrompt title="登录后查看「黑名单」" />;
  if (status === "loading") return <SkeletonRows count={3} />;
  if (status === "error") {
    return (
      <ErrorBox
        title="黑名单加载失败"
        desc="网络或服务暂时不可用，没有隐藏任何记录；可以重新加载。"
        onRetry={onRetry}
      />
    );
  }
  const rows = ownerId ? items.filter((row) => row.blockerId === ownerId) : [];
  if (!rows.length) {
    return <EmptyState icon={<IconBan size={40} strokeWidth={1.5} />} text="还没有拉黑任何人" />;
  }
  return <BlockList items={rows} busyId={busyId} onUnblock={onUnblock} />;
}
