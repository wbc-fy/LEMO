/**
 * 收藏集内容块渲染器（编辑器预览与公开页共用，保证"预览=发布效果"）
 * 规范 §04.2：纵向模块编排 —— 标题 / 段落 / 藏品组 / 心愿单 / 横幅 / 分隔线
 */
import Cover from "@/components/ui/Cover";
import Link from "next/link";
import { IconStar, IconWarn } from "@/components/ui/Icons";
import OwnedModelCard from "@/features/cabinet/OwnedModelCard";
import type { CollectionBlock, OwnedModel, WishItem } from "@/lib/types";

/** 心愿卡片：期望拥有的模型（☆ 徽标明确区分"心愿"与"已拥有"，不冒充实体藏品） */
function WishCard({ wish }: { wish: WishItem }) {
  if (!wish) return null;
  return (
    <div className="lm-card" aria-label={`心愿模型 ${wish.modelName}`}>
      <div style={{ position: "relative" }}>
        <span className="lm-corner-badge lm-badge lm-badge--info">
          <IconStar size={11} strokeWidth={2} />
          心愿
        </span>
        <Cover cover={wish.cover} ratio="1-1" artSize={26} />
      </div>
      <div className="lm-card__body" style={{ padding: "6px 8px" }}>
        <div className="lm-ellipsis-1" style={{ fontSize: 12, fontWeight: 600 }}>
          {wish.modelName}
        </div>
        {wish.brand ? <div className="lm-meta lm-ellipsis-1">{wish.brand}</div> : null}
        {wish.note ? (
          <div className="lm-meta lm-ellipsis-2" style={{ marginTop: 2, lineHeight: 1.4 }}>
            “{wish.note}”
          </div>
        ) : null}
      </div>
    </div>
  );
}

interface CollectionBlocksProps {
  blocks: CollectionBlock[];
  /** 藏品查找表：block.modelIds 引用藏品（引用而非重复数据，底层唯一） */
  modelsById: Record<string, OwnedModel | undefined>;
  ownerHandle?: string;
  publicExhibitIds?: string[];
}

export default function CollectionBlocks({ blocks, modelsById, ownerHandle, publicExhibitIds }: CollectionBlocksProps) {
  const linked = new Set(publicExhibitIds);
  if (!blocks?.length) {
    return (
      <p className="lm-muted" style={{ textAlign: "center", padding: "32px 0" }}>
        这个收藏集还没有内容模块
      </p>
    );
  }
  return (
    <div className="lm-col" style={{ gap: 20 }}>
      {blocks.map((block) => {
        switch (block.kind) {
          case "title":
            return (
              <h3 key={block.id} style={{ fontSize: 19, fontWeight: 700, lineHeight: 1.3 }}>
                {block.text || "（未命名章节）"}
              </h3>
            );
          case "paragraph":
            return (
              <p key={block.id} className="lm-muted" style={{ lineHeight: 1.7 }}>
                {block.text}
              </p>
            );
          case "wishlist": {
            // 心愿单：期望拥有的模型快照（数据内嵌，无需查表；坏数据条目跳过）
            const wishes = (block.wishes ?? []).filter((w): w is WishItem => Boolean(w?.modelName));
            if (wishes.length === 0) {
              return (
                <p key={block.id} className="lm-meta" style={{ textAlign: "center", padding: "12px 0" }}>
                  这个心愿单还是空的
                </p>
              );
            }
            return (
              <div key={block.id} className="lm-grid-cabinet lm-grid-cabinet--compact">
                {wishes.map((w) => (
                  <WishCard key={w.id} wish={w} />
                ))}
              </div>
            );
          }
          case "banner":
            return <Cover key={block.id} cover={block.cover} ratio="16-9" artSize={44} rounded />;
          case "divider":
            return (
              <div
                key={block.id}
                role="separator"
                aria-hidden
                style={{ height: 1, background: "var(--lemo-border)", margin: "4px 0" }}
              />
            );
          case "models": {
            // 藏品组：按 ID 引用藏品；已被隐藏/删除的藏品显示占位提示（§09.2 状态矩阵）
            const models = (block.modelIds ?? []).map((id) => modelsById[id]);
            const valid = models.filter((m): m is OwnedModel => Boolean(m));
            const missingCount = models.length - valid.length;
            return (
              <div key={block.id} className="lm-col" style={{ gap: 8 }}>
                <div className="lm-grid-cabinet">
                  {valid.map((m) => ownerHandle && linked.has(m.id) ? (
                    <Link key={m.id} className="lm-v31-collection-item" href={`/u/${encodeURIComponent(ownerHandle)}/collectibles/${encodeURIComponent(m.id)}`}>
                      <OwnedModelCard model={m} />
                    </Link>
                  ) : <OwnedModelCard key={m.id} model={m} compact />)}
                </div>
                {missingCount > 0 ? (
                  <p className="lm-meta lm-row"><IconWarn size={12} strokeWidth={2} /> {missingCount} 件引用的藏品已被隐藏或删除</p>
                ) : null}
              </div>
            );
          }
          default:
            // 未知块类型：跳过渲染而不是崩溃（向前兼容后端新增块类型）
            return null;
        }
      })}
    </div>
  );
}
