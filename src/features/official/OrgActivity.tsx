"use client";

import Link from "next/link";
import { useState } from "react";
import Cover from "@/components/ui/Cover";
import { AdBadge } from "@/components/ui/Badges";
import { IconChevronRight, IconMegaphone } from "@/components/ui/Icons";
import { EmptyState } from "@/components/ui/States";
import Tabs from "@/components/ui/Tabs";
import type { Organization, Post } from "@/lib/types";

const tabs = [
  { key: "all", label: "全部动态" },
  { key: "announcements", label: "公告" },
  { key: "posts", label: "作品" },
];

export default function OrgActivity({ announcements, posts }: {
  announcements: NonNullable<Organization["announcements"]>;
  posts: Post[];
}) {
  const [active, setActive] = useState("all");
  const notes = posts.map((post) => ({ kind: "post" as const, date: post.time, post }));
  const notices = announcements.map((announcement) => ({ kind: "announcement" as const, ...announcement }));
  const all = [...notes, ...notices].sort((a, b) => b.date.localeCompare(a.date));
  const activity = (items: typeof all, empty: string) => items.length ? (
    <ul className="lm-v31-org-activity">
      {items.map((item, index) => {
        if (item.kind === "post") {
          const { post } = item;
          return (
            <li key={post.id}>
              <Link className="lm-v31-org-row" href={`/posts/${post.id}`}>
                <Cover cover={post.covers[0]} ratio="1-1" artSize={22} className="lm-v31-org-preview" />
                <span className="lm-v31-org-row__copy">
                  <strong className="lm-ellipsis-1">{post.title}</strong>
                  <span className="lm-meta">{post.time.slice(0, 10)}</span>
                </span>
                {post.isAd ? <AdBadge label={post.adLabel ?? "广告"} /> : null}
                <IconChevronRight size={16} aria-hidden />
              </Link>
            </li>
          );
        }
        return (
          <li key={`${item.date}-${index}`} className="lm-v31-org-row">
            <span className="lm-v31-org-preview lm-v31-org-row__announcement" aria-hidden><IconMegaphone size={22} /></span>
            <span className="lm-v31-org-row__copy">
              <strong>{item.title}</strong>
              <span className="lm-meta">{item.date} · 公告</span>
            </span>
          </li>
        );
      })}
    </ul>
  ) : <EmptyState text={empty} />;

  return (
    <section>
      <Tabs tabs={tabs} activeKey={active} onChange={setActive} className="lm-v31-org-tabs" panels={{
        all: activity(all, "暂时没有公开动态"),
        announcements: activity(notices, "暂时没有公告"),
        posts: activity(notes, "暂时没有发布作品"),
      }} />
    </section>
  );
}
