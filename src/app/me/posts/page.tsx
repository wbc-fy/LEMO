"use client";
import { blankRights, declaration, Declaration } from "@/features/copyright/Declaration";


import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import Button from "@/components/ui/Button";
import Cover from "@/components/ui/Cover";
import { IconFileText, IconMore, IconPlus } from "@/components/ui/Icons";
import SearchInput from "@/components/ui/SearchInput";
import Sheet from "@/components/ui/Sheet";
import { EmptyState, SkeletonRows } from "@/components/ui/States";
import TopBar from "@/components/ui/TopBar";
import { useToast } from "@/components/ui/Toast";
import LoginPrompt from "@/features/auth/LoginPrompt";
import { useAuth } from "@/features/auth/useAuth";
import { showUnsupported } from "@/features/mascot/unsupported";
import { PublicationPreview } from "@/features/publish/PublicationPreview";
import { isArchivedForumPost } from "@/lib/edition";
import { deletePost, loadMyPosts, republishDraft, type ManagedPost } from "@/lib/api/posts";
import { apiConfig, domesticEdition, internationalEdition, postStatusMeta, storageKeys } from "@/lib/config";
import { sessionUserId } from "@/lib/pocketbase";
import { parsePBDate, timeAgo } from "@/lib/utils";

const filters = ["all", "published", "pending"] as const;
type Filter = typeof filters[number];
type ListPosition = { filter: Filter; query: string; top: number };
const publishHref = "/publish?from=my-posts";

function statusLabel(post: ManagedPost) {
  if (post.status === "draft" && post.modNote) return "已退回";
  if (post.status === "removed") return "下架 · 回收站";
  return postStatusMeta[post.status ?? "published"].label;
}

function editHref(id: string) {
  return "/publish?edit=" + encodeURIComponent(id) + "&from=my-posts";
}

export default function MyPostsPage() {
  const { user, ready, loggedOut, isLoggedIn } = useAuth();
  const authorId = !loggedOut && (isLoggedIn || apiConfig.backend === "mock") ? user?.id : undefined;

  if (ready && authorId) return <PostList key={authorId} authorId={authorId} />;
  return (
    <>
      <TopBar title="我的笔记" showBack backHref="/me" />
      <div className="lm-page lm-my-posts">
        {ready ? <LoginPrompt title="登录后查看我的笔记" /> : <SkeletonRows count={3} />}
      </div>
    </>
  );
}

function PostList({ authorId }: { authorId: string }) {
  const [posts, setPosts] = useState<ManagedPost[] | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [menu, setMenu] = useState<ManagedPost | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [rights,setRights]=useState<{id:string;value:typeof blankRights}>({id:"",value:blankRights});
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const fallbackFocus = useRef<HTMLElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const restoreTop = useRef<number | null>(null);
  const toast = useToast();
  const positionKey = storageKeys.myPostsPositionPrefix + authorId;

  useEffect(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(positionKey) ?? "null") as Partial<ListPosition> | null;
      sessionStorage.removeItem(positionKey);
      if (saved?.filter && filters.includes(saved.filter)) setFilter(saved.filter);
      if (typeof saved?.query === "string") setQuery(saved.query);
      if (typeof saved?.top === "number" && saved.top >= 0) restoreTop.current = saved.top;
    } catch { /* 本机存储不可用时正常打开列表 */ }
  }, [positionKey]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    void loadMyPosts(authorId).then((rows) => {
      if (active) setPosts(rows);
    }).catch(() => {
      if (active) setError("笔记加载失败，请重试。");
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [authorId, attempt]);

  useLayoutEffect(() => {
    if (!posts || restoreTop.current === null) return;
    const frame = requestAnimationFrame(() => {
      if (restoreTop.current === null) return;
      window.scrollTo({ top: restoreTop.current, behavior: "instant" });
      restoreTop.current = null;
    });
    return () => cancelAnimationFrame(frame);
  }, [posts]);

  function rememberPosition() {
    try {
      sessionStorage.setItem(positionKey, JSON.stringify({ filter, query, top: window.scrollY }));
    } catch { /* 返回时由浏览器按默认位置恢复 */ }
  }

  function closeMenu() {
    if (busyRef.current) return;
    setMenu(null);
    setConfirmDelete(false);
  }

  async function changePost(post: ManagedPost, action: "delete" | "resubmit") {
    if (busyRef.current) return;
    if (sessionUserId() !== authorId) {
      toast.show("请登录后管理笔记。", "error");
      return;
    }
    busyRef.current = true;
    setBusy(true);
    try {
      if (action === "delete") {
        const result = await deletePost(post.id, { rowId: post.rowId });
        if (!result.ok) throw new Error("删除失败，请重试。");
        setPosts((current) => current?.filter((row) => row.id !== post.id) ?? null);
        toast.show("已删除", "success");
      } else {
        const result = await republishDraft(post.id, { rowId: post.rowId, rightsPayload: post.board === "广场" && rights.id === post.id ? declaration(rights.value) : undefined });
        if (!result.ok) throw new Error(result.error || "提交审核失败，请重试。");
        setPosts((current) => current ? [
          { ...post, status: "pending", updatedAt: result.updatedAt ?? post.updatedAt },
          ...current.filter((row) => row.id !== post.id),
        ] : null);
        toast.show("已提交，等待审核", "success");
      }
      setMenu(null);
      setConfirmDelete(false);
    } catch (cause) {
      toast.show(cause instanceof Error ? cause.message : "操作失败，请重试。", "error");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  const keyword = query.trim().toLowerCase();
  const visible = posts?.filter((post) =>
    (filter === "all" || (post.status ?? "published") === filter)
    && [post.title, post.excerpt, ...post.tags].some((text) => text?.toLowerCase().includes(keyword))
  ) ?? [];

  return (
    <>
      <TopBar title="我的笔记" showBack backHref="/me">
        <Link href={publishHref} className="lm-icon-btn" aria-label="发布笔记" onNavigate={rememberPosition}>
          <IconPlus size={22} />
        </Link>
      </TopBar>
      <section className="lm-page lm-my-posts lm-my-posts--active" tabIndex={-1} ref={fallbackFocus} aria-label="我的笔记列表" aria-busy={loading}>
        <div className="lm-my-posts__filters" role="group" aria-label="按发布状态筛选">
          {filters.map((key) => (
            <button key={key} type="button" aria-pressed={key === filter} onClick={() => setFilter(key)}>
              {key === "all" ? "全部" : postStatusMeta[key].label}
            </button>
          ))}
        </div>
        <SearchInput value={query} onChange={setQuery} placeholder="搜索我的笔记" ariaLabel="搜索我的笔记" />
        {error ? (
          <div className="lm-my-posts__error">
            <p role="alert">{error}</p>
            <Button variant="soft" disabled={loading} onClick={() => setAttempt((value) => value + 1)}>重试</Button>
          </div>
        ) : null}
        {loading && !posts ? <SkeletonRows count={3} /> : null}
        {posts && visible.length === 0 ? (
          <EmptyState icon={<IconFileText size={32} />} text={posts.length ? "没有符合条件的笔记。" : "你还没有笔记。"} />
        ) : null}
        <ul className="lm-my-posts__list">
          {visible.map((post) => {
            const status = post.status ?? "published";
            const pendingReview = internationalEdition && status === "pending";
            const title = post.title || "无标题";
            const updatedAt = parsePBDate(post.updatedAt);
            const updateLabel = timeAgo(Number.isFinite(updatedAt) ? new Date(updatedAt).toISOString() : post.time);
            const href = status === "published" ? "/posts/" + encodeURIComponent(post.id) : editHref(post.id);
            const summary = (
              <>
                <Cover cover={post.covers[0]} ratio="1-1" artSize={24} className="lm-my-posts__cover" />
                <div className="lm-my-posts__meta">
                  <h2>{title}</h2>
                  <p className="lm-meta"><span data-status={status}>{statusLabel(post)}</span> · 更新于 {updateLabel}</p>
                  {pendingReview && post.id.startsWith("intl_") ? <PublicationPreview post={post} /> : null}
                  {post.modNote && (status === "draft" || status === "removed") ? <p className="lm-meta">处置原因：{post.modNote}</p> : null}
                </div>
              </>
            );
            return (
              <li className="lm-my-posts__item" key={post.id}>
                {pendingReview || status === "removed" || (status !== "published" && isArchivedForumPost(post)) ? <div className="lm-my-posts__summary">{summary}</div> : (
                  <Link className="lm-my-posts__summary" href={href} onNavigate={rememberPosition}>{summary}</Link>
                )}
                <button className="lm-icon-btn" type="button" aria-label={"更多操作：" + title} aria-haspopup="dialog"
                  onClick={(event) => {
                    triggerRef.current = event.currentTarget;
                    setMenu(post);
                  }}>
                  <IconMore size={20} />
                </button>
              </li>
            );
          })}
        </ul>
        <div className="lm-my-posts__footer">
          <Link href={publishHref} className="lm-btn lm-btn--primary" onNavigate={rememberPosition}>发布笔记</Link>
        </div>
      </section>
      <Sheet open={Boolean(menu)} onClose={closeMenu} title={confirmDelete ? "删除笔记" : "笔记操作"} returnFocus={() => {
        const trigger = triggerRef.current;
        (trigger?.isConnected ? trigger : fallbackFocus.current)?.focus({ preventScroll: true });
      }}>
        {menu ? (
          <div className="lm-my-posts__menu" aria-busy={busy}>
            {confirmDelete ? (
              <>
                <p>确定删除「{menu.title || "无标题"}」？删除后无法恢复。</p>
                <Button variant="soft" disabled={busy} onClick={() => setConfirmDelete(false)}>取消</Button>
                <Button variant="danger" disabled={busy} onClick={() => void changePost(menu, "delete")}>{busy ? "正在删除…" : "确认删除"}</Button>
              </>
            ) : (
              <>
                {internationalEdition && menu.status === "pending" ? <p className="lm-meta">待审核的笔记暂时不能编辑。</p> :
                  menu.status === "removed" ? <p className="lm-meta">下架笔记可由运营在回收站恢复。</p> :
                  isArchivedForumPost(menu) ? (
                    <Button variant="soft" onClick={() => { closeMenu(); showUnsupported(); }}>编辑笔记</Button>
                  ) : (
                  <Link href={editHref(menu.id)} className="lm-btn lm-btn--soft" onNavigate={rememberPosition}>
                    {menu.status === "draft" ? "继续编辑" : "编辑笔记"}
                  </Link>
                )}
                {menu.status === "draft" && menu.modNote && (!domesticEdition || menu.board === "广场") ? (
                  <div>
                      {menu.board === "广场" && (
                        <Declaration value={rights.id === menu.id ? rights.value : blankRights}
                          onChange={value => setRights({ id: menu.id, value })} />
                      )}
                      <Button variant="soft" disabled={busy || (menu.board === "广场" && (rights.id !== menu.id || !declaration(rights.value)))} onClick={() => void changePost(menu, "resubmit")}>{busy ? "正在提交…" : "重新提交审核"}</Button></div>
                ) : null}
                <Button variant="danger" disabled={busy} onClick={() => setConfirmDelete(true)}>删除笔记</Button>
              </>
            )}
          </div>
        ) : null}
      </Sheet>
    </>
  );
}
