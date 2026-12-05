"use client";

/**
 * 黑名单清单（指南 33「低频管理页使用清单，不设计大卡片」）：
 * 头像 → 昵称 + 「已加入黑名单」 → 右侧「解除」胶囊（白底红描边）；行间一条发丝线。
 * 点头像/昵称进对方公开主页（查无此人时不可点，回落到纯文本）。
 */
import Link from "next/link";
import AvatarLink from "@/components/ui/AvatarLink";
import { BLOCK_ROW_SUBTITLE, blockDisplayName } from "@/features/blocks/blocksModel";
import type { BlockEntry } from "@/lib/types";

export default function BlockList({
  items,
  busyId,
  onUnblock,
}: {
  items: BlockEntry[];
  busyId: string | null;
  onUnblock: (row: BlockEntry) => void;
}) {
  return (
    <ul className="lm-blocks__list">
      {items.map((row) => {
        const name = blockDisplayName(row);
        const handle = row.user?.handle;
        return (
          <li key={row.id} className="lm-blocks__row">
            <AvatarLink handle={handle} name={name} cover={row.user?.avatar} size={44} artSize={22} />
            <div className="lm-blocks__text">
              {handle ? (
                <Link href={`/u/${encodeURIComponent(handle)}`} className="lm-blocks__name lm-ellipsis-1">
                  {name}
                </Link>
              ) : (
                <span className="lm-blocks__name lm-ellipsis-1">{name}</span>
              )}
              <span className="lm-meta">{BLOCK_ROW_SUBTITLE}</span>
            </div>
            <button
              type="button"
              className="lm-blocks__release"
              disabled={busyId !== null}
              aria-busy={busyId === row.id}
              onClick={() => onUnblock(row)}
            >
              解除
            </button>
          </li>
        );
      })}
    </ul>
  );
}
