/**
 * 黑名单页（指南 33 /me/blocks）的纯函数与文案。
 * 页面只做壳、Loader 管状态、列表管渲染，判定与排序在这里（带单测）。
 */
import type { BlockEntry } from "@/lib/types";

/** 行标题：有昵称用昵称；查无此人回落「用户 + id 前 6 位」（不伪造昵称） */
export function blockDisplayName(entry: Pick<BlockEntry, "blockedId" | "user">): string {
  const name = entry.user?.name?.trim();
  if (name) return name;
  const handle = entry.user?.handle?.trim();
  if (handle) return handle;
  return `用户 ${entry.blockedId.slice(0, 6)}`;
}

/** 行副标题：概念图统一「已加入黑名单」（不显示时间，低频页保持清单质感） */
export const BLOCK_ROW_SUBTITLE = "已加入黑名单";

/** 解除后从列表移除（按行 id，保持其余顺序不变） */
export function removeBlockRow(list: BlockEntry[], rowId: string): BlockEntry[] {
  return list.filter((row) => row.id !== rowId);
}

/** 解除失败回滚：把原行插回原位置（越界则追加，不丢记录） */
export function restoreBlockRow(list: BlockEntry[], row: BlockEntry, index: number): BlockEntry[] {
  if (list.some((item) => item.id === row.id)) return list;
  const at = Math.min(Math.max(index, 0), list.length);
  return [...list.slice(0, at), row, ...list.slice(at)];
}

/** 解除后的权限恢复说明（概念图：解除前明确影响） */
export function unblockConfirmCopy(name: string): { title: string; body: string; confirm: string } {
  return {
    title: `解除对「${name}」的拉黑？`,
    body: "解除后对方可以重新给你发私信；你之前拉黑期间的历史对话不会因此恢复显示。",
    confirm: "解除拉黑",
  };
}

/** 说明条（概念图原句）：黑名单的作用范围 */
export const BLOCKS_SCOPE_NOTE = "被拉黑用户无法通过受限制的互动方式联系你。";
