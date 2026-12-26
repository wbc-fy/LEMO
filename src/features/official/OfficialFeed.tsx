"use client";

/**
 * 官方主页内容区（指南 07）：全部动态 / 公告 / 活动 三个文字 tab（红下划线）。
 * - 列表行拆在 OfficialRows（动态行 / 公告行）
 * - 活动：当前 Organization 没有活动类型字段，给诚实空态，不放假列表入口
 */
import { useAuthorFeed } from "@/features/profile/AuthorFeed";
import { useState } from "react";
import { EmptyState } from "@/components/ui/States";
import { IconFileText, IconMegaphone } from "@/components/ui/Icons";
import { OfficialNoticeRow, OfficialPostRow } from "@/features/official/OfficialRows";
import type { Post } from "@/lib/types";

type Tab = "posts" | "notices" | "events";

export default function OfficialFeed({
  posts,
  author,
  total,
  announcements,
}: {
  posts: Post[];
  author: string;
  total: number | null;
  announcements: { title: string; date: string }[];
}) {
  const feed = useAuthorFeed(author, "notes", posts, total);
  const [tab, setTab] = useState<Tab>("posts");
  const tabs: { key: Tab; label: string; count: number | string }[] = [
    { key: "posts", label: "全部动态", count: feed.count },
    { key: "notices", label: "公告", count: announcements.length },
    { key: "events", label: "活动", count: 0 },
  ];

  return (
    <section className="lm-official__feed">
      <div className="lm-official__tabs" role="tablist" aria-label="官方主页内容分类">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            className={tab === t.key ? "lm-official__tab lm-official__tab--active" : "lm-official__tab"}
            onClick={() => setTab(t.key)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "posts" ? (
        feed.items.length || feed.action ? (
          <div className="lm-official__rows">
            {feed.items.map((p) => (
              <OfficialPostRow key={p.id} post={p} />
            ))}
            {feed.action}
          </div>
        ) : (
          <EmptyState icon={<IconFileText size={40} strokeWidth={1.5} />} text="该账号还没有发布动态" />
        )
      ) : null}

      {tab === "notices" ? (
        announcements.length ? (
          <div className="lm-official__rows">
            {announcements.map((a, i) => (
              <OfficialNoticeRow key={`${a.title}-${i}`} title={a.title} date={a.date} />
            ))}
          </div>
        ) : (
          <EmptyState icon={<IconMegaphone size={40} strokeWidth={1.5} />} text="暂无公告" />
        )
      ) : null}

      {tab === "events" ? (
        <EmptyState icon={<IconMegaphone size={40} strokeWidth={1.5} />} text="暂无活动" />
      ) : null}
    </section>
  );
}
