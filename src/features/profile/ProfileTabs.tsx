"use client";

/**
 * 个人主页标签区（小红书式：笔记 / 喜欢 两个标签 + 瀑布流）
 * - 笔记：TA 发布的内容；喜欢：TA 公开赞过内容（forceLiked 心形常红）
 * - 两个面板保持挂载（display:none 切换），滚动位置互不干扰
 */
import { useState } from "react";
import Tabs from "@/components/ui/Tabs";
import { IconFileText, IconHeart } from "@/components/ui/Icons";
import { EmptyState } from "@/components/ui/States";
import NoteCard from "@/components/post/NoteCard";
import WaterfallFeed from "@/components/post/WaterfallFeed";
import type { Post } from "@/lib/types";

interface ProfileTabsProps {
  notes: Post[];
  likes: Post[];
}

export default function ProfileTabs({ notes, likes }: ProfileTabsProps) {
  const [tab, setTab] = useState<string>("notes");

  return (
    <div className="lm-col" style={{ gap: 12 }}>
      {/* M3：面板迁入 Tabs（Radix Content 承担 tabpanel 语义与 id 接线；
          forceMount 常驻挂载，滚动位置互不干扰） */}
      <Tabs
        tabs={[
          { key: "notes", label: `笔记 ${notes?.length ?? 0}` },
          { key: "likes", label: `喜欢 ${likes?.length ?? 0}` },
        ]}
        activeKey={tab}
        onChange={setTab}
        panels={{
          /* 面板一：TA 的笔记 */
          notes: (
            <div>
              {(notes?.length ?? 0) === 0 ? (
                <EmptyState icon={<IconFileText size={40} strokeWidth={1.5} />} text="TA 还没有发布笔记" />
              ) : (
                <WaterfallFeed>
                  {notes.map((post) => (
                    <NoteCard key={post.id} post={post} />
                  ))}
                </WaterfallFeed>
              )}
            </div>
          ),
          /* 面板二：TA 公开喜欢的内容（心形常红：那是主页主人赞过的） */
          likes: (
            <div>
              {(likes?.length ?? 0) === 0 ? (
                <EmptyState icon={<IconHeart size={40} strokeWidth={1.5} />} text="TA 还没有公开的喜欢记录" />
              ) : (
                <WaterfallFeed>
                  {likes.map((post) => (
                    <NoteCard key={post.id} post={post} forceLiked />
                  ))}
                </WaterfallFeed>
              )}
            </div>
          ),
        }}
      />
    </div>
  );
}
