"use client";

/**
 * 官方主页内容区（指南 07）：动态 / 公告两个 tab。
 * - 动态复用首页同款 PostItem（不另造一套卡片）
 * - 公告使用机构 announcements（标题+日期），无内容时给该 tab 空态
 * - 指南里的「活动」tab 依赖活动类型数据，当前 Organization 没有该字段：
 *   不放假入口，等数据契约确定后再补（宁可少一个 tab，不做空壳按钮）
 */
import { useState } from "react";
import { EmptyState } from "@/components/ui/States";
import { IconFileText, IconMegaphone } from "@/components/ui/Icons";
import PostItem from "@/features/feed/PostItem";
import type { Post } from "@/lib/types";

type Tab = "posts" | "notices";

export default function OfficialFeed({
  posts,
  announcements,
}: {
  posts: Post[];
  announcements: { title: string; date: string }[];
}) {
  const [tab, setTab] = useState<Tab>("posts");
  const tabs: { key: Tab; label: string; count: number }[] = [
    { key: "posts", label: "全部动态", count: posts.length },
    { key: "notices", label: "公告", count: announcements.length },
  ];

  return (
    <section className="lm-col" style={{ gap: 12 }}>
      <div className="lm-chip-row" role="tablist" aria-label="官方主页内容分类">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            className={tab === t.key ? "lm-chip lm-chip--active" : "lm-chip"}
            onClick={() => setTab(t.key)}
          >
            {t.label}
            {t.count > 0 ? `（${t.count}）` : ""}
          </button>
        ))}
      </div>

      {tab === "posts" ? (
        posts.length ? (
          <div className="lm-col" style={{ gap: 12 }}>
            {posts.map((p) => (
              <PostItem key={p.id} post={p} />
            ))}
          </div>
        ) : (
          <EmptyState icon={<IconFileText size={40} strokeWidth={1.5} />} text="该账号还没有发布动态" />
        )
      ) : announcements.length ? (
        <div className="lm-panel">
          {announcements.map((a, i) => (
            <div key={`${a.title}-${i}`}>
              {i > 0 ? <div className="lm-panel__divider" /> : null}
              <div className="lm-row--between" style={{ padding: "12px" }}>
                <span className="lm-ellipsis-1" style={{ fontSize: 14 }}>
                  <IconMegaphone size={15} style={{ verticalAlign: "-2.5px", marginRight: 6, color: "var(--lemo-text-secondary)" }} />
                  {a.title}
                </span>
                <span className="lm-meta" style={{ flex: "none" }}>{a.date}</span>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <EmptyState icon={<IconMegaphone size={40} strokeWidth={1.5} />} text="暂无公告" />
      )}
    </section>
  );
}
