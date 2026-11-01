"use client";

/**
 * 个人主页标签区（小红书式：笔记 / 喜欢 /〔改件 M0-b〕+ 瀑布流）
 * - 笔记：TA 发布的内容；喜欢：TA 公开赞过内容（forceLiked 心形常红）
 * - 改件：TA 收录进索引的改件 + 店铺外链（u/[handle] 页 flag 门控传数，
 *   无数据不渲染第三个 tab——零回归）
 * - 面板保持挂载（display:none 切换），滚动位置互不干扰
 */
import { useState } from "react";
import Tabs from "@/components/ui/Tabs";
import { VerifyBadge } from "@/components/ui/Badges";
import { IconFileText, IconGrid, IconHeart } from "@/components/ui/Icons";
import { EmptyState } from "@/components/ui/States";
import NoteCard from "@/components/post/NoteCard";
import WaterfallFeed from "@/components/post/WaterfallFeed";
import ModPartCard from "@/features/modparts/ModPartCard";
import { shopPlatformMeta } from "@/lib/config";
import type { DesignerShop, ModPart, Post } from "@/lib/types";

interface ProfileTabsProps {
  notes: Post[];
  likes: Post[];
  /** M0-b：flag 关闭或该用户无收录时传空数组 → 不出第三个 tab */
  parts?: ModPart[];
  shops?: DesignerShop[];
}

export default function ProfileTabs({ notes, likes, parts, shops }: ProfileTabsProps) {
  const [tab, setTab] = useState<string>("notes");
  const hasParts = (parts?.length ?? 0) > 0 || (shops?.length ?? 0) > 0;

  return (
    <div className="lm-col" style={{ gap: 12 }}>
      {/* M3：面板迁入 Tabs（Radix Content 承担 tabpanel 语义与 id 接线；
          forceMount 常驻挂载，滚动位置互不干扰） */}
      <Tabs
        tabs={[
          { key: "notes", label: `笔记 ${notes?.length ?? 0}` },
          { key: "likes", label: `喜欢 ${likes?.length ?? 0}` },
          ...(hasParts ? [{ key: "parts", label: `改件 ${parts?.length ?? 0}` }] : []),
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
          /* 面板三（M0-b）：TA 的改件与小店外链 */
          ...(hasParts
            ? {
                parts: (
                  <div className="lm-col" style={{ gap: 12 }}>
                    {(shops?.length ?? 0) > 0 ? (
                      <div className="lm-panel">
                        {shops!.map((s, i) => (
                          <div key={s.id}>
                            {i > 0 ? <div className="lm-panel__divider" /> : null}
                            <a
                              href={s.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="lm-list-item lm-row--between"
                              aria-label={`前往小店：${s.label || shopPlatformMeta[s.platform].label}（站外链接，新窗口打开）`}
                            >
                              <span className="lm-ellipsis-1">{s.label || shopPlatformMeta[s.platform].label}</span>
                              <span className="lm-badge lm-badge--neutral">{shopPlatformMeta[s.platform].label}</span>
                            </a>
                          </div>
                        ))}
                      </div>
                    ) : null}
                    {(parts?.length ?? 0) === 0 ? (
                      <EmptyState icon={<IconGrid size={40} strokeWidth={1.5} />} text="TA 还没有收录进索引的改件" />
                    ) : (
                      <WaterfallFeed>
                        {parts!.map((p) => (
                          <ModPartCard key={p.id} part={p} />
                        ))}
                      </WaterfallFeed>
                    )}
                    <p className="lm-meta" style={{ textAlign: "center" }}>
                      改件与小店由设计师自主维护 · 官方认证仅表示身份核验 <VerifyBadge />
                    </p>
                  </div>
                ),
              }
            : {}),
        }}
      />
    </div>
  );
}
