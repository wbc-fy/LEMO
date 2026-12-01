"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import TopBar from "@/components/ui/TopBar";
import Button from "@/components/ui/Button";
import Cover from "@/components/ui/Cover";
import SearchInput from "@/components/ui/SearchInput";
import Tabs from "@/components/ui/Tabs";
import { EmptyState, ErrorBox, SkeletonRows } from "@/components/ui/States";
import { IconFileText, IconMore, IconPlus } from "@/components/ui/Icons";
import LoginPrompt from "@/features/auth/LoginPrompt";
import { useAuth } from "@/features/auth/useAuth";
import { useToast } from "@/components/ui/Toast";
import { deletePost, getMyPostsByStatus, getPostsByAuthor, republishDraft } from "@/lib/api";
import type { Post, PostStatus } from "@/lib/types";
import { timeAgo } from "@/lib/utils";

const tabs = [
  { key: "all", label: "全部" },
  { key: "published", label: "已发布" },
  { key: "pending", label: "待审核" },
];

const statusLabels: Record<PostStatus, string> = {
  published: "已发布",
  pending: "待审核",
  draft: "草稿",
  removed: "已下架",
};

export default function MyPostsPage() {
  const { user, loggedOut, ready, isRemote } = useAuth();
  const uid = user?.id;
  const toast = useToast();
  const [tab, setTab] = useState("all");
  const [query, setQuery] = useState("");
  const [snapshot, setSnapshot] = useState<{ uid: string; posts: Post[] } | null>(null);
  const [error, setError] = useState(false);
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState("");
  const acting = useRef(false);
  const posts = snapshot?.uid === uid ? snapshot?.posts : undefined;

  useEffect(() => {
    if (!uid || loggedOut) return;
    let active = true;
    setError(false);
    const drafts = isRemote ? [
      getMyPostsByStatus("draft", { strict: true }),
      getMyPostsByStatus("pending", { strict: true }),
      getMyPostsByStatus("removed", { strict: true }),
    ] : [];
    void Promise.all([getPostsByAuthor(uid), ...drafts]).then((lists) => {
      if (!active) return;
      const all = [...new Map(lists.flat().map((post) => [post.id, post])).values()];
      setSnapshot({ uid, posts: all.sort((a, b) => b.time.localeCompare(a.time)) });
    }).catch(() => {
      if (active) setError(true);
    });
    return () => { active = false; };
  }, [uid, loggedOut, isRemote, reload]);

  const act = async (post: Post, action: "delete" | "resubmit") => {
    if (acting.current || !uid) return;
    if (action === "delete" && !window.confirm(`删除「${post.title || "无标题"}」？删除后不可恢复。`)) return;
    acting.current = true;
    setBusy(post.id);
    try {
      if (action === "delete") await deletePost(post.id);
      else {
        const result = await republishDraft(post.id);
        if (!result.ok) throw new Error(result.error || "重新提交失败");
      }
      setSnapshot((current) => current?.uid !== uid ? current : {
        ...current,
        posts: action === "delete" ? current.posts.filter((item) => item.id !== post.id)
          : current.posts.map((item) => item.id === post.id ? { ...item, status: "pending" } : item),
      });
      toast.show(action === "delete" ? "已删除" : "已提交，等待审核", "success");
    } catch (err) {
      toast.show(err instanceof Error ? err.message : "操作失败，请稍后重试", "error");
    } finally {
      acting.current = false;
      setBusy("");
    }
  };

  const visible = posts?.filter((post) => {
    const matchStatus = tab === "all" || (post.status ?? "published") === tab;
    return matchStatus && post.title.toLowerCase().includes(query.trim().toLowerCase());
  }) ?? [];

  return (
    <>
      <TopBar title="我的笔记" showBack backHref="/me">
        {ready && !loggedOut ? <Link href="/publish" className="lm-icon-btn" aria-label="发布笔记"><IconPlus size={21} /></Link> : null}
      </TopBar>
      <div className="lm-page lm-task lm-v31-account-list">
        {loggedOut ? <LoginPrompt title="登录后查看「我的笔记」" /> : !ready ? <SkeletonRows count={3} />
          : error ? <ErrorBox desc="笔记加载失败" onRetry={() => setReload((key) => key + 1)} />
            : !posts ? <SkeletonRows count={3} /> : (
              <>
                <Tabs className="lm-v3-profile-tabs" tabs={tabs} activeKey={tab} onChange={setTab} panels={{ all: null, published: null, pending: null }} />
                <SearchInput value={query} onChange={setQuery} placeholder="搜索我的笔记" ariaLabel="搜索我的笔记" />
                {visible.length ? (
                  <div className="lm-v31-rows">
                    {visible.map((post) => {
                      const status = post.status ?? "published";
                      const returned = status === "draft" && Boolean(post.modNote);
                      const target = status === "draft" ? `/publish?edit=${encodeURIComponent(post.id)}` : `/posts/${encodeURIComponent(post.id)}`;
                      const body = <>
                        <span className="lm-v31-row-cover"><Cover cover={post.covers[0]} ratio="1-1" artSize={26} /></span>
                        <span className="lm-v31-row-details">
                          <b>{post.title || "无标题"}</b>
                          <span className="lm-meta">{returned ? "已退回" : statusLabels[status]} · {timeAgo(post.time)}</span>
                          {returned ? <span className="lm-meta">{post.modNote}</span> : null}
                        </span>
                      </>;
                      return (
                        <div className="lm-v31-row" key={post.id}>
                          {status === "removed" ? <div className="lm-v31-row__lead">{body}</div> : <Link className="lm-v31-row__lead" href={target}>{body}</Link>}
                          <details className="lm-v31-menu">
                            <summary className="lm-icon-btn" aria-label={`${post.title}的更多操作`}><IconMore size={21} /></summary>
                            <div className="lm-v31-menu__panel">
                              {status !== "removed" ? <Link className="lm-btn lm-btn--soft" href={`/publish?edit=${encodeURIComponent(post.id)}`}>编辑</Link> : null}
                              {returned ? <Button variant="secondary" disabled={Boolean(busy)} onClick={() => void act(post, "resubmit")}>重新提交</Button> : null}
                              <Button variant="danger" disabled={Boolean(busy)} onClick={() => void act(post, "delete")}>删除</Button>
                            </div>
                          </details>
                        </div>
                      );
                    })}
                  </div>
                ) : <EmptyState icon={<IconFileText size={40} />} text={posts.length ? "没有符合条件的笔记" : "还没有笔记"} />}
                <div className="lm-v31-publish-action"><Link href="/publish" className="lm-btn lm-btn--primary lm-v31-pill">发布笔记</Link></div>
              </>
            )}
      </div>
    </>
  );
}
