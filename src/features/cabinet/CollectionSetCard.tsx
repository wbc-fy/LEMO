/**
 * 收藏集卡片（规范 §04.2：专题画册；§07.1 引用藏品而非重复上传）
 * 未公开的收藏集显示"未公开"标识（§09.2 状态矩阵）。
 */
import Link from "next/link";
import Cover from "@/components/ui/Cover";
import type { CollectionSet } from "@/lib/types";
import { timeAgo } from "@/lib/utils";

export default function CollectionSetCard({ set }: { set: CollectionSet }) {
  if (!set) return null;
  const inner = (
    <>
      <div style={{ position: "relative" }}>
        {!set.isPublic || set.reviewKey ? (
          <span className="lm-corner-badge lm-badge lm-badge--neutral">未公开</span>
        ) : null}
        <Cover cover={set.cover} ratio="4-5" artSize={38} />
      </div>
      <div className="lm-card__body">
        <div className="lm-ellipsis-1" style={{ fontSize: 14, fontWeight: 600 }}>
          {set.title}
        </div>
        {set.subtitle ? <div className="lm-meta lm-ellipsis-1">{set.subtitle}</div> : null}
        <div className="lm-meta" style={{ marginTop: 4 }} suppressHydrationWarning>
          {set.blocks?.length ?? 0} 个模块 · 更新于 {timeAgo(set.updatedAt)}
        </div>
      </div>
    </>
  );
  if (!set.isPublic || set.reviewKey) return <div className="lm-card">{inner}</div>;
  return (
    <Link
      href={`/u/${set.ownerHandle}/collections/${set.id}`}
      className="lm-card"
      aria-label={`打开收藏集：${set.title}`}
    >
      {inner}
    </Link>
  );
}
