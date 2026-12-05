"use client";

/**
 * 官方主页内容区（指南 07）：全部动态 / 公告 / 活动 三个文字 tab（红下划线）。
 * - 动态行按概念图：方形缩略图 + 标题 + 「日期 · 类型」两行，整行进详情
 * - 公告行用机构 announcements（无图数据就不给缩略图，不伪造）
 * - 活动：当前 Organization 没有活动类型字段，给诚实空态，不放假的列表入口
 */
import { useState } from "react";
import Link from "next/link";
import Cover from "@/components/ui/Cover";
import { EmptyState } from "@/components/ui/States";
import { IconFileText, IconMegaphone } from "@/components/ui/Icons";
import type { Post } from "@/lib/types";
import { formatDate } from "@/lib/utils";

type Tab = "posts" | "notices" | "events";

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
        posts.length ? (
          <div className="lm-official__rows">
            {posts.map((p) => (
              <Link key={p.id} href={`/posts/${encodeURIComponent(p.id)}`} className="lm-official__row">
                <span className="lm-official__thumb">
                  <Cover cover={p.covers[0] ?? { gradient: ["#e6eaf0", "#f2f5f8"] }} ratio="1-1" artSize={24} />
                </span>
                <span className="lm-official__row-body">
                  <span className="lm-official__row-title lm-ellipsis-1">{p.title || "无标题"}</span>
                  <span className="lm-official__row-meta">
                    {formatDate(p.time)} · {p.kind === "gallery" ? "图文" : "动态"}
                  </span>
                </span>
              </Link>
            ))}
          </div>
        ) : (
          <EmptyState icon={<IconFileText size={40} strokeWidth={1.5} />} text="该账号还没有发布动态" />
        )
      ) : null}

      {tab === "notices" ? (
        announcements.length ? (
          <div className="lm-official__rows">
            {announcements.map((a, i) => (
              <div key={`${a.title}-${i}`} className="lm-official__row lm-official__row--notice">
                <span className="lm-official__notice-badge" aria-hidden>
                  <IconMegaphone size={14} />
                </span>
                <span className="lm-official__row-body">
                  <span className="lm-official__row-title lm-ellipsis-1">{a.title}</span>
                  <span className="lm-official__row-meta">{a.date} · 公告</span>
                </span>
              </div>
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
