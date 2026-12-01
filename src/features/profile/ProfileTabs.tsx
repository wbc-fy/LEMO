"use client";

import { useState } from "react";
import Tabs from "@/components/ui/Tabs";
import { IconFileText, IconHeart } from "@/components/ui/Icons";
import { EmptyState } from "@/components/ui/States";
import NoteCard from "@/components/post/NoteCard";
import ProfileWorks from "./ProfileWorks";
import type { ModPartPage } from "@/lib/api/modparts";
import type { Post } from "@/lib/types";

export default function ProfileTabs({ authorId, notes, likes, works }: {
  authorId: string;
  notes: Post[];
  likes: Post[];
  works: ModPartPage | null;
}) {
  const hasWorks = Boolean(works?.totalItems);
  const [tab, setTab] = useState(hasWorks ? "works" : "notes");

  return (
    <Tabs
      className="lm-v3-profile-tabs"
      tabs={[
        ...(hasWorks ? [{ key: "works", label: "设计作品" }] : []),
        { key: "notes", label: "笔记" },
        { key: "likes", label: "喜欢" },
      ]}
      activeKey={tab === "works" && !hasWorks ? "notes" : tab}
      onChange={setTab}
      panels={{
        ...(hasWorks ? { works: <ProfileWorks key={authorId} authorId={authorId} firstPage={works} /> } : {}),
        notes: notes.length ? (
          <div className="lm-v31-note-grid">
            {notes.map((post) => <NoteCard key={post.id} post={post} />)}
          </div>
        ) : <EmptyState icon={<IconFileText size={40} strokeWidth={1.5} />} text="TA 还没有发布笔记" />,
        likes: likes.length ? (
          <div className="lm-v31-note-grid">
            {likes.map((post) => <NoteCard key={post.id} post={post} forceLiked />)}
          </div>
        ) : <EmptyState icon={<IconHeart size={40} strokeWidth={1.5} />} text="TA 还没有公开的喜欢记录" />,
      }}
    />
  );
}
