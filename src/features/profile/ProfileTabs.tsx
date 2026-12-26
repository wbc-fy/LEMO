"use client";

/**
 * 个人主页标签区（V3.1 指南 09：设计作品 / 笔记 / 喜欢）
 *
 * 结构与指南一致：
 * - **设计作品排第一且为默认页**（作者是设计师时，看的人先看作品；没有任何作品时
 *   该 tab 整体不渲染，自动落到「笔记」，见指南 09 异常与边界「无作品默认笔记」）。
 * - 设计作品下挂三个筛选：全部作品 / 3D 体验 / 图文展示 —— 判定复用
 *   `canPreviewModPart`（与详情页、目录同一口径，避免"列表说有 3D、点进去没有"）。
 * - 笔记 / 喜欢沿用原网格；喜欢面板的心形常红（那是主页主人赞过的）。
 * - 面板保持挂载（Radix Tabs forceMount），切换不丢滚动与筛选。
 *
 * 所有内容都由 RSC 传入：本组件不取数，也不区分"自己/访客"——三态门控在页头。
 */
import { useAuthorFeed } from "@/features/profile/AuthorFeed";
import { useState } from "react";
import Tabs from "@/components/ui/Tabs";
import ChipRow from "@/components/ui/Chips";
import DesignerShops from "./DesignerShops";
import { IconFileText, IconGrid, IconHeart } from "@/components/ui/Icons";
import { EmptyState } from "@/components/ui/States";
import NoteCard from "@/components/post/NoteCard";
import WaterfallFeed from "@/components/post/WaterfallFeed";
import ModPartCard from "@/features/modparts/ModPartCard";
import { canPreviewModPart } from "@/lib/modPartAvailability";
import type { DesignerShop, ModPart, Post } from "@/lib/types";

const PART_FILTERS = [
  { key: "all", label: "全部作品" },
  { key: "3d", label: "3D 体验" },
  { key: "image", label: "图文展示" },
] as const;

type PartFilter = (typeof PART_FILTERS)[number]["key"];

interface ProfileTabsProps {
  author?: string;
  noteTotal?: number | null;
  likeTotal?: number | null;
  notes: Post[];
  likes: Post[];
  /** flag 关闭或该用户无收录时传空数组 → 不出设计作品 tab */
  parts?: ModPart[];
  shops?: DesignerShop[];
  /** 主页主人是否官方认证（R-13：徽章只读 users.official，不再无条件渲染） */
  official?: boolean;
}

export default function ProfileTabs({ notes, likes, author, noteTotal, likeTotal, parts, shops = [], official }: ProfileTabsProps) {
  const published = useAuthorFeed(author, "notes", notes, noteTotal);
  const liked = useAuthorFeed(author, "likes", likes, likeTotal);
  const hasParts = (parts?.length ?? 0) > 0;
  /* 默认页：有设计作品就落作品，否则落笔记（指南 09「无作品默认笔记」） */
  const [tab, setTab] = useState<string>(hasParts ? "parts" : "notes");
  const [partFilter, setPartFilter] = useState<PartFilter>("all");

  const visibleParts = (parts ?? []).filter((part) => {
    if (partFilter === "all") return true;
    const previewable = canPreviewModPart(part);
    return partFilter === "3d" ? previewable : !previewable;
  });

  const tabs = [
    ...(hasParts ? [{ key: "parts", label: `设计作品 ${parts?.length ?? 0}` }] : []),
    { key: "notes", label: `笔记 ${published.count}` },
    { key: "likes", label: `喜欢 ${liked.count}` },
  ];

  return (
    <div className="lm-col" style={{ gap: 12 }}>
      <DesignerShops shops={shops} official={official} />
      <Tabs
        tabs={tabs}
        activeKey={tab}
        onChange={setTab}
        panels={{
          /* 面板一：TA 的设计作品（按 3D/图文可筛） */
          ...(hasParts
            ? {
                parts: (
                  <div className="lm-col" style={{ gap: 12 }}>
                    <ChipRow
                      items={[...PART_FILTERS]}
                      activeKey={partFilter}
                      onChange={(key) => setPartFilter(key as PartFilter)}
                      ariaLabel="作品筛选"
                    />
                    {visibleParts.length === 0 ? (
                      <EmptyState
                        icon={<IconGrid size={40} strokeWidth={1.5} />}
                        text={partFilter === "3d" ? "TA 还没有可在线预览的作品" : "TA 的作品都支持 3D 体验"}
                      />
                    ) : (
                      <WaterfallFeed>
                        {visibleParts.map((part) => (
                          <ModPartCard key={part.id} part={part} />
                        ))}
                      </WaterfallFeed>
                    )}
                  </div>
                ),
              }
            : {}),
          /* 面板二：TA 的笔记 */
          notes: (
            <div>
              {!published.items.length && !published.action ? (
                <EmptyState icon={<IconFileText size={40} strokeWidth={1.5} />} text="TA 还没有发布笔记" />
              ) : (
                <WaterfallFeed>
                  {published.items.map((post) => <NoteCard key={post.id} post={post} />)}
                </WaterfallFeed>
              )}
              {published.action}
            </div>
          ),
          /* 面板三：TA 公开喜欢的内容（心形常红：那是主页主人赞过的） */
          likes: (
            <div>
              {!liked.items.length && !liked.action ? (
                <EmptyState icon={<IconHeart size={40} strokeWidth={1.5} />} text="TA 还没有公开的喜欢记录" />
              ) : (
                <WaterfallFeed>
                  {liked.items.map((post) => <NoteCard key={post.id} post={post} forceLiked />)}
                </WaterfallFeed>
              )}
              {liked.action}
            </div>
          ),
        }}
      />
    </div>
  );
}
