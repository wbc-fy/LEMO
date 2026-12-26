"use client";

/** 帖子讨论。回复统一归入根评论，手机和桌面共享排序、互动与回复状态。 */
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import Link from "next/link";
import ConfirmActionSheet from "@/components/ui/ConfirmActionSheet";
import { getCommentsPage, type CommentTarget } from "@/lib/api/posts/comments";
import { commentGroups } from "./commentGroups";
import AvatarLink from "@/components/ui/AvatarLink";
import { EmptyState } from "@/components/ui/States";
import Tabs from "@/components/ui/Tabs";
import {
  IconComment,
  IconHeart,
  IconSmile,
  IconSort,
} from "@/components/ui/Icons";
import { useToast } from "@/components/ui/Toast";
import { useAuth } from "@/features/auth/useAuth";
import { CommentActionsSheet, CommentMoreButton, useCommentLongPress } from "@/features/feed/CommentActions";
import LikersPanel from "@/features/feed/LikersPanel";
import QuickReplyBar, { type ReplyTarget } from "@/features/feed/QuickReplyBar";
import { StickerText } from "@/components/ui/XiaoleSticker";
import ReportSheet from "@/features/feed/ReportSheet";
import {
  addComment,
  deleteComment,
  subscribeComments,
  COMMENT_REACTIONS,
  EMPTY_COMMENT_ENGAGEMENT,
  getCommentEngagement,
  getCommentEngagementOne,
  toggleCommentReaction,
  type CommentEngagement,
} from "@/lib/api";
import type { PostComment } from "@/lib/types";
import { useInteractions } from "@/lib/interactions";
import { formatCount, timeAgo } from "@/lib/utils";

/** 作者名：有 handle 快照则链 /u/[handle]（作者可点），无则纯文本（seed 等） */
function AuthorName({ c }: { c: PostComment }) {
  if (c.authorHandle) {
    return (
      <Link href={`/u/${c.authorHandle}`} className="lm-cmt__author">
        {c.authorName}
      </Link>
    );
  }
  return <span className="lm-cmt__author">{c.authorName}</span>;
}

export default function ThreadSection({
  postId,
  target = "post",
  postAuthorId = "",
  initialComments = [],
  initialLikes = 0,
  initialFavorites = 0,
  recommendations,
  children,
}: {
  postId: string;
  target?: CommentTarget;
  /** 楼主用户 id（「作者」角标判定键） */
  postAuthorId?: string;
  initialComments?: PostComment[];
  /** 服务端权威赞数（桌面 tab / 移动「N 赞」入口计数） */
  initialLikes?: number;
  /** 收藏数（前端先行字段：posts.favorites，缺省 0 时底栏不显示数字） */
  initialFavorites?: number;
  /** 主楼（图片/标题/正文）由服务端详情页作为 children 传进来 */
  recommendations?: ReactNode;
  children?: ReactNode;
}) {
  const { user, isLoggedIn, loggedOut, ready: authReady } = useAuth();
  const { likeCountOf } = useInteractions();
  const embedded = target !== "post";
  const path = target === "kit" ? "/kits/" : target === "mod_part" ? "/mod-parts/" : "/posts/";
  const returnTo = path + encodeURIComponent(postId) + (embedded ? "#lm-comments" : "");
  const liveLikes = embedded ? 0 : likeCountOf(postId, initialLikes);
  const [comments, setComments] = useState<PostComment[]>(initialComments ?? []);
  const [replyTarget, setReplyTarget] = useState<ReplyTarget | null>(null);
  const [onlyOp, setOnlyOp] = useState(false);
  const [tab, setTab] = useState<"comments" | "likes">("comments");
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [reportId, setReportId] = useState<string | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [modId, setModId] = useState<string | null>(null);
  const modTarget = comments.find((comment) => comment.id === modId);
  const actionTrigger = useRef<HTMLElement | null>(null);
  const openActions = (id: string, trigger: HTMLElement | null) => {
    actionTrigger.current = trigger;
    setModId(id);
  };
  const focusActions = () => actionTrigger.current?.focus();
  const pressProps = useCommentLongPress(openActions);
  /** 手机排序菜单与桌面快捷筛选共用状态。 */
  const [sortBy, setSortBy] = useState<"time" | "hot" | "new">("time");
  const [sortOpen, setSortOpen] = useState(false);
  const sortRef = useRef<HTMLDivElement>(null);
  /** 顶部输入提示和底栏共用回复面板。 */
  const [composerOpen, setComposerOpen] = useState(false);
  const [sending, setSending] = useState(false);
  /** 评论互动：commentId → 快照（点赞数 / 表情计数 / 我的表态） */
  const [engagement, setEngagement] = useState<Record<string, CommentEngagement>>({});
  const [rankingSnapshot, setRankingSnapshot] = useState<{ scope: string; values: Record<string, CommentEngagement> }>();
  const [pickerFor, setPickerFor] = useState<string | null>(null);
  const toast = useToast();
  const engagementScope = JSON.stringify([postId, user?.id ?? null]);
  const [engagementLoad, setEngagementLoad] = useState<{
    scope: string;
    status: "ready" | "error";
  } | null>(null);
  const [engagementAttempt, setEngagementAttempt] = useState(0);
  const engagementStatus =
    engagementLoad?.scope === engagementScope ? engagementLoad.status : "loading";
  const engagementHint = {
    loading: "评论数据加载中",
    error: "互动加载失败，点击重试",
    ready: undefined,
  }[engagementStatus];
  // 点赞和不同表情可以并行，同一评论的写入结束后共享一次权威刷新。
  const inflightRef = useRef(new Map<string, Set<string>>());

  const [page, setPage] = useState(1);
  const [loadedPage, setLoadedPage] = useState(0);
  const [pages, setPages] = useState(1);
  const [total, setTotal] = useState(0);
  const count = loadedPage < pages ? Math.max(total, comments.length) : comments.length;
  const [loadState, setLoadState] = useState<"loading" | "ready" | "error">("loading");
  const [retry, setRetry] = useState(0);
  const discussion = useRef<HTMLDivElement>(null);
  const [published, setPublished] = useState("");
  const removed = useRef(new Set<string>());

  // 合并首屏、分页和实时消息，慢请求不能覆盖刚提交的回复或复活已删除的评论。
  useEffect(() => {
    let active = true;
    setLoadState("loading");
    getCommentsPage(postId, target, page, 200).then(result => {
      if (!active) return;
      setComments(previous => {
        const merged = new Map(previous.map(c => [c.id, c]));
        for (const c of result.items) {
          if (c.rowId && removed.current.has(c.rowId)) continue;
          merged.set(c.id, c);
        }
        return Array.from(merged.values());
      });
      setLoadedPage(page);
      setPages(result.totalPages);
      setTotal(result.totalItems);
      setLoadState("ready");
    }).catch(() => { if (active) setLoadState("error"); });
    return () => { active = false; };
  }, [postId, target, page, retry]);

  useEffect(() => {
    const node = discussion.current;
    if (!node) return;
    if (embedded && window.location.hash === "#lm-comments") node.scrollIntoView();
    const observer = new IntersectionObserver(([entry]) => {
      node.toggleAttribute("data-reading", entry.isIntersecting);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [embedded]);

  // 引用可能落在异步加载的评论或已折叠的楼中楼。每次导航仅定位一次。
  const located = useRef("");
  useEffect(() => {
    const locate = () => {
      const id = window.location.hash.match(/^#comment-([a-zA-Z0-9_-]{1,72})$/)?.[1];
      if (!id || loadState !== "ready" || loadedPage !== page || located.current === id) return;
      const hit = comments.find(c => c.id === id);
      if (!hit || (hit.parentId && !comments.some(c => c.id === hit.parentId))) {
        if (page < pages && page < 10) setPage(page + 1);
        return;
      }
      if (tab !== "comments") { setTab("comments"); return; }
      if (hit.parentId && !expanded[hit.parentId]) {
        setExpanded(previous => ({ ...previous, [hit.parentId!]: true }));
        return;
      }
      located.current = id;
      document.getElementById("comment-" + id)?.scrollIntoView({ block: "center" });
    };
    const onChange = () => { located.current = ""; locate(); };
    locate();
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, [comments, expanded, loadedPage, loadState, page, pages, tab]);

  const jumpTo = (next: "comments" | "likes") => {
    setTab(next);
    requestAnimationFrame(() => discussion.current?.scrollIntoView({ block: "start" }));
  };

  useEffect(() => {
    if (!published) return;
    document.getElementById("comment-" + published)?.scrollIntoView({ block: "center" });
    const timer = window.setTimeout(() => setPublished(""), 2200);
    return () => window.clearTimeout(timer);
  }, [published]);

  /* 等待有效基线期间暂缓写入。帖子或账号切换后，旧请求的结果不再生效。 */
  useEffect(() => {
    let alive = true;
    const inflight = new Map<string, Set<string>>();
    inflightRef.current = inflight;
    getCommentEngagement(postId).then((result) => {
      if (!alive) return;
      if (result.ok) {
        setEngagement(result.data);
        setRankingSnapshot({ scope: engagementScope, values: result.data });
      }
      setEngagementLoad({ scope: engagementScope, status: result.ok ? "ready" : "error" });
    });
    return () => {
      alive = false;
      inflight.clear();
    };
  }, [postId, engagementScope, engagementAttempt]);

  /* 表情面板点外面关闭 */
  useEffect(() => {
    if (!pickerFor) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Element | null;
      if (t?.closest(".lm-cmt__picker") || t?.closest(".lm-cmt__emoji-btn")) return;
      setPickerFor(null);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setPickerFor(null);
        document.querySelector<HTMLButtonElement>('.lm-cmt__emoji-btn[aria-expanded="true"]')?.focus();
      }
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", escape);
    };
  }, [pickerFor]);

  /* 排序/筛选面板点外面关闭（移动端） */
  useEffect(() => {
    if (!sortOpen) return;
    const onDown = (e: PointerEvent) => {
      if (!sortRef.current?.contains(e.target as Node)) setSortOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSortOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [sortOpen]);

  /* realtime：create append（id 去重）+ delete 按 rowId 移除该行及其子行 */
  useEffect(() => {
    let active = true;
    let unsub: (() => void) | undefined;
    void subscribeComments(
      postId,
      (c) => {
        if (!active) return;
        setComments((prev) => (prev.some((x) => x.id === c.id) ? prev : [...prev, c]));
      },
      (rowId) => {
        if (!active) return;
        removed.current.add(rowId);
        setComments((prev) => {
          const target = prev.find((x) => x.rowId === rowId);
          if (!target) return prev;
          return prev.filter((x) => x.id !== target.id && x.parentId !== target.id);
        });
      },
      target
    ).then((fn) => {
      if (active) unsub = fn;
      else fn(); // 组件已卸载：立即解除，防订阅泄漏
    });
    return () => {
      active = false;
      if (unsub) unsub();
    };
  }, [postId, target]);

  const { visibleFloors, childrenOf } = useMemo(
    () => commentGroups(comments, postAuthorId, onlyOp),
    [comments, postAuthorId, onlyOp]
  );

  /** 回复按钮保留原文，未登录访客可以从底栏登录后返回。 */
  const requestComposer = (target: ReplyTarget | null = null) => {
    if (sending) return;
    if (loggedOut) {
      toast.show("登录后参与评论", "info");
      return;
    }
    setReplyTarget(target);
    setComposerOpen(true);
  };

  /* ---------- 评论互动 ---------- */

  const engageOf = (commentId: string) =>
    (engagementLoad?.scope === engagementScope ? engagement[commentId] : undefined) ??
    EMPTY_COMMENT_ENGAGEMENT;

  const ensureEngagementReady = () => {
    if (engagementStatus === "ready") return true;
    if (engagementStatus === "error") {
      setEngagementLoad(null);
      setEngagementAttempt((attempt) => attempt + 1);
      toast.show("正在重试加载评论互动", "info");
    } else {
      toast.show("评论数据加载中，请稍候", "info");
    }
    return false;
  };

  /** 点赞和表情共用写入生命周期，乐观更新与回滚仅修改本次操作的字段。 */
  const onToggleReaction = async (c: PostComment, emoji?: string) => {
    /* mock 内嵌评论没有服务端行：图标保留（排版一致），点击诚实告知不写库 */
    if (!c.rowId) {
      toast.show("这条是演示评论，点赞与表情暂不可用", "info");
      return;
    }
    if (!user) {
      toast.show(emoji ? "登录后可以给评论发表情" : "登录后可以给评论点赞", "info");
      return;
    }
    if (!ensureEngagementReady()) return;
    if (emoji) setPickerFor(null);

    const id = c.id;
    const field = emoji ?? "like";
    const inflight = inflightRef.current;
    const previous = inflight.get(id);
    // 新写入替换已经进入刷新阶段的批次，使旧刷新失效。
    const pending = previous?.size ? previous : new Set<string>();
    if (pending.has(field)) return;
    pending.add(field);
    inflight.set(id, pending);

    const isActive = (value: CommentEngagement) =>
      emoji ? Boolean(value.mine[emoji]) : value.liked;
    const before = isActive(engageOf(id));
    const setActive = (active: boolean) =>
      setEngagement((all) => {
        const value = all[id] ?? EMPTY_COMMENT_ENGAGEMENT;
        if (active === isActive(value)) return all;
        const delta = active ? 1 : -1;
        const updated = emoji
          ? {
              ...value,
              mine: { ...value.mine, [emoji]: active },
              reactions: {
                ...value.reactions,
                [emoji]: Math.max(0, (value.reactions[emoji] ?? 0) + delta),
              },
            }
          : { ...value, liked: active, likes: Math.max(0, value.likes + delta) };
        return { ...all, [id]: updated };
      });

    const refresh = async () => {
      if (inflight.get(id) !== pending) return;
      const result = await getCommentEngagementOne(postId, id);
      if (inflight.get(id) !== pending) return;
      if (result.ok) {
        inflight.delete(id);
        setEngagement((all) => ({ ...all, [id]: result.data }));
      } else {
        toast.show("评论互动刷新失败", "error", () => void refresh());
      }
    };

    setActive(!before);
    try {
      const active = await toggleCommentReaction({ postId, commentId: id, emoji });
      if (inflight.get(id) === pending) setActive(active);
    } catch (err) {
      if (inflight.get(id) === pending) {
        setActive(before);
        toast.show(err instanceof Error ? err.message : "操作失败，请稍后重试", "error");
      }
    } finally {
      pending.delete(field);
      if (!pending.size) void refresh();
    }
  };

  const submitReply = async (text: string): Promise<string | null> => {
    if (!user) return "登录后参与评论";
    if (replyTarget && !comments.some(c => c.id === replyTarget.commentId)) {
      return "这条评论已删除，请取消回复后重试";
    }
    try {
      setSending(true);
      const created = await addComment({
        postId,
        target,
        text,
        authorName: user.name || user.handle,
        authorAvatar: user.avatar,
        parentId: replyTarget?.parentId ?? "",
        replyToHandle: replyTarget?.replyToHandle ?? "",
      });
      if (created.pendingReview) {
        toast.show("评论已提交审核，通过后公开", "success");
        setReplyTarget(null);
        setComposerOpen(false);
        return null;
      }
      setComments((prev) => (prev.some((x) => x.id === created.id) ? prev : [...prev, created]));
      const parent = replyTarget?.parentId;
      if (parent) setExpanded(current => ({ ...current, [parent]: true }));
      setTab("comments");
      setOnlyOp(false);
      setPublished(created.id);
      setReplyTarget(null);
      setComposerOpen(false);
      return null;
    } catch (err) {
      return err instanceof Error ? err.message : "评论失败，请稍后重试";
    } finally {
      setSending(false);
    }
  };

  const onDelete = async (commentId: string) => {
    setDeleteId(null);
    if (!comments.some(c => c.id === commentId && canDelete(c))) return;
    const ok = await deleteComment(commentId);
    if (ok) {
      for (const c of comments) {
        if (c.rowId && (c.id === commentId || c.parentId === commentId)) removed.current.add(c.rowId);
      }
      setComments((prev) => prev.filter((x) => x.id !== commentId && x.parentId !== commentId));
      toast.show("评论已删除", "info");
    } else {
      toast.show("删除失败：只能删除自己的评论", "error");
    }
  };

  const canDelete = (comment: PostComment) => Boolean(isLoggedIn && user && comment.authorId === user.id);
  /** 行内互动簇：❤ 点赞 + ☺ 表情。
   *  mock 内嵌评论也渲染（排版与小红书一致），点击走 onToggleReaction 的诚实提示。 */
  const engageButtons = (c: PostComment) => {
    const e = engageOf(c.id);
    const serverBacked = Boolean(c.rowId);
    return (
      <span className="lm-cmt__engage">
        <button
          type="button"
          className="lm-cmt__like"
          aria-pressed={e.liked}
          aria-label={e.liked ? "取消点赞" : "点赞"}
          aria-disabled={!serverBacked || engagementStatus === "loading" || undefined}
          title={serverBacked ? engagementHint : "演示评论暂不支持互动"}
          onClick={() => void onToggleReaction(c)}
        >
          <IconHeart size={18} filled={e.liked} />
          <span className="lm-reaction-count">{e.likes > 0 ? formatCount(e.likes) : ""}</span>
        </button>
        <button
          type="button"
          className="lm-cmt__emoji-btn"
          aria-label="表情回应"
          aria-expanded={pickerFor === c.id}
          aria-disabled={!serverBacked || engagementStatus === "loading" || undefined}
          title={serverBacked ? engagementHint : "演示评论暂不支持互动"}
          onClick={() => {
            if (!serverBacked) {
              toast.show("这条是演示评论，点赞与表情暂不可用", "info");
              return;
            }
            if (ensureEngagementReady()) setPickerFor(pickerFor === c.id ? null : c.id);
          }}
        >
          <IconSmile size={19} />
        </button>
        {serverBacked && pickerFor === c.id ? (
          <div className="lm-cmt__picker" role="menu" aria-label="选择表情">
            {COMMENT_REACTIONS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                role="menuitem"
                aria-pressed={Boolean(e.mine[emoji])}
                className={e.mine[emoji] ? "is-mine" : undefined}
                onClick={() => void onToggleReaction(c, emoji)}
              >
                {emoji}
              </button>
            ))}
          </div>
        ) : null}
      </span>
    );
  };

  /** 表情回复气泡（有点过的表情才出现；点气泡 = 同款取消/加入） */
  const reactionsRow = (c: PostComment) => {
    if (!c.rowId) return null; // mock 内嵌评论没有服务端行
    const e = engageOf(c.id);
    const items = Object.entries(e.reactions).filter(([, n]) => n > 0);
    if (!items.length) return null;
    return (
      <div className="lm-cmt__reactions">
        {items.map(([emoji, n]) => (
          <button
            key={emoji}
            type="button"
            className={`lm-cmt__chip${e.mine[emoji] ? " is-mine" : ""}`}
            aria-pressed={Boolean(e.mine[emoji])}
            aria-label={`${emoji} ${n} 人`}
            onClick={() => void onToggleReaction(c, emoji)}
          >
            {emoji} {formatCount(n)}
          </button>
        ))}
      </div>
    );
  };

  const stamp = (c: PostComment, root = false) => (
    published === c.id ? (
      <span className="lm-cmt__stamp lm-cmt__sent" role="status">{root ? "评论已发布" : "回复已发布"}</span>
    ) : (
      <span className="lm-cmt__stamp" suppressHydrationWarning>
        {timeAgo(c.time)}{c.location && " · " + c.location}
      </span>
    )
  );

  /* 评论元信息与回复操作 */
  const metaRow = (c: PostComment, parentId: string) => (
    <div className="lm-cmt__meta">
      <button type="button" className="lm-cmt__replybtn"
        onClick={() => requestComposer({
          parentId, replyToHandle: c.authorHandle ?? "", replyToName: c.authorName,
          excerpt: c.text, commentId: c.id,
        })}>
        回复
      </button>
      {c.id !== parentId && stamp(c)}
      {engageButtons(c)}
      <CommentMoreButton onOpen={(trigger) => openActions(c.id, trigger)} />
    </div>
  );

  const byline = (c: PostComment, root = false) => (
    <span className="lm-cmt__namerow">
      <AuthorName c={c} />
      {root && onlyOp && c.authorId !== postAuthorId && <span className="lm-meta">原评论</span>}
      {postAuthorId && c.authorId === postAuthorId && <span className="lm-cmt__op">作者</span>}
      {root && stamp(c, true)}
    </span>
  );

  const sortHot = () => {
    if (engagementStatus === "ready") setRankingSnapshot({ scope: engagementScope, values: engagement });
    setSortBy("hot");
    setSortOpen(false);
  };

  /* 排序：默认时间正序（与旧楼层语义一致）；热度 = 点赞数 + 该楼回复数 */
  const sortedFloors = useMemo(() => {
    if (sortBy === "time") return visibleFloors;
    if (sortBy === "new") return [...visibleFloors].reverse();
    const heat = (f: PostComment) => {
      const e = rankingSnapshot?.scope === engagementScope ? rankingSnapshot.values[f.id] : undefined;
      return (e?.likes ?? 0) + childrenOf(f.id).length;
    };
    return [...visibleFloors].sort(
      (a, b) => heat(b) - heat(a) || (a.time ?? "").localeCompare(b.time ?? "")
    );
    // childrenOf 是 render 期闭包，随 comments/floors 同步；engagement 只在热度排序时参与
  }, [visibleFloors, sortBy, rankingSnapshot, engagementScope, childrenOf]);

  /** 被回复者显示名：按 handle 在已加载评论里找快照，找不到回落 handle */
  const nameOfHandle = (handle?: string) => {
    if (!handle) return "层主";
    return comments.find((c) => c.authorHandle === handle)?.authorName || handle;
  };

  return (
    <div className="lm-thread-wrap" data-embedded={embedded || undefined}>
      {/* 移动端 display:contents（整页白底通栏），桌面还原旧的白色圆角面板 */}
      <section className="lm-thread">
        {/* 主楼（图片/标题/正文）由详情页传入 */}
        {children}

        <div ref={discussion} className="lm-discussion">
          <div className="lm-posttabs">
            {embedded ? <h2 className="lm-cmt__count">共 {count} 条评论</h2> : <Tabs
              tabs={[
                { key: "comments", label: `评论 ${count}` },
                { key: "likes", label: `赞 ${liveLikes}` },
              ]}
              activeKey={tab}
              onChange={(k) => jumpTo(k as "comments" | "likes")}
            />}
            {tab === "comments" && <button type="button" className="lm-chip" aria-pressed={sortBy === "hot"}
              onClick={() => sortBy === "hot" ? setSortBy("time") : sortHot()}>按热度</button>}
            {tab === "comments" && (
              <button type="button" aria-pressed={sortBy === "new"}
                className={sortBy === "new" ? "lm-chip lm-chip--active" : "lm-chip"}
                onClick={() => setSortBy(sortBy === "new" ? "time" : "new")}>最新优先</button>
            )}
            {postAuthorId && tab === "comments" ? (
              <button
                type="button"
                className={`lm-chip${onlyOp ? " lm-chip--active" : ""}`}
                aria-pressed={onlyOp}
                onClick={() => setOnlyOp((v) => !v)}
              >
                只看作者
              </button>
            ) : null}
          </div>

          {tab === "likes" ? (
            <section className="lm-cmt" aria-label="赞过的人">
              <div className="lm-cmt__head">
                <h2 className="lm-cmt__count">{formatCount(liveLikes)} 人赞过</h2>
                <div className="lm-cmt__tools">
                  <button
                    type="button"
                    className="lm-cmt__tool"
                    onClick={() => {
                      jumpTo("comments");
                    }}
                  >
                    查看评论
                  </button>
                </div>
              </div>
              <LikersPanel postId={postId} likeCount={liveLikes} />
            </section>
          ) : (
            <section id="lm-comments" className="lm-cmt" aria-label="评论">
              <div className="lm-cmt__head">
                <h2 className="lm-cmt__count">共 {count} 条评论</h2>

                {/* 移动端：标题右侧只有一个排序/筛选入口（小红书同款） */}
                <div className="lm-cmt__sortwrap" ref={sortRef}>
                  <button
                    type="button"
                    className="lm-cmt__sortbtn"
                    aria-label="评论排序与筛选"
                    aria-expanded={sortOpen}
                    onClick={() => setSortOpen((v) => !v)}
                  >
                    <IconSort size={20} />
                  </button>
                  {sortOpen ? (
                    <div className="lm-cmt__sortmenu" role="menu" aria-label="评论排序与筛选">
                      <button
                        type="button"
                        role="menuitemradio"
                        aria-checked={sortBy === "time"}
                        className={sortBy === "time" ? "is-on" : undefined}
                        onClick={() => {
                          setSortBy("time");
                          setSortOpen(false);
                        }}
                      >
                        最早优先
                      </button>
                      <button type="button" role="menuitemradio" aria-checked={sortBy === "new"}
                        className={sortBy === "new" ? "is-on" : undefined}
                        onClick={() => { setSortBy("new"); setSortOpen(false); }}>
                        最新优先
                      </button>
                      <button
                        type="button"
                        role="menuitemradio"
                        aria-checked={sortBy === "hot"}
                        className={sortBy === "hot" ? "is-on" : undefined}
                        onClick={sortHot}
                      >
                        按热度
                      </button>
                      {postAuthorId && <button
                        type="button"
                        role="menuitemcheckbox"
                        aria-checked={onlyOp}
                        className={onlyOp ? "is-on" : undefined}
                        onClick={() => {
                          setOnlyOp((v) => !v);
                          setSortOpen(false);
                        }}
                      >
                        只看作者
                      </button>}
                      {liveLikes > 0 ? (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            jumpTo("likes");
                            setSortOpen(false);
                          }}
                        >
                          查看 {formatCount(liveLikes)} 个赞
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              </div>

              {/* 顶部入口始终新建顶层评论，底栏保留上次填写的回复目标。 */}
              <div className="lm-cmt__prompt">
                {user && <AvatarLink handle={user.handle} name={user.name} cover={user.avatar} size={28} artSize={13} />}
                <div className="lm-cmt__promptbox">
                  {loggedOut ? (
                    <Link className="lm-cmt__prompttext" href={"/login?returnTo=" + encodeURIComponent(returnTo)}>
                      登录后参与讨论
                    </Link>
                  ) : <button
                    type="button"
                    className="lm-cmt__prompttext"
                    onClick={() => requestComposer()}
                  >
                    说说你的看法…
                  </button>}
                </div>
              </div>

              {loadedPage > 0 && loadedPage < pages && <p className="lm-meta">已加载 {comments.length} 条，排序和筛选仅作用于已加载的评论</p>}
              {(onlyOp || sortBy !== "time") && (
                <div className="lm-cmt-filter" role="status">
                  <span>{[onlyOp && "只看作者", sortBy === "new" && "最新优先", sortBy === "hot" && "按热度"].filter(Boolean).join(" · ")}</span>
                  <button type="button" onClick={() => { setOnlyOp(false); setSortBy("time"); }}>恢复默认</button>
                </div>
              )}
              {sortedFloors.length ? (
                sortedFloors.map((f) => {
                  const kids = childrenOf(f.id);
                  const shown = onlyOp || expanded[f.id] ? kids : kids.slice(0, 2);
                  return (
                    <article key={f.id} id={"comment-" + f.id} data-fresh={published === f.id} className="lm-cmt__item">
                      <AvatarLink
                        handle={f.authorHandle}
                        name={f.authorName}
                        cover={user && f.authorId === user.id ? user.avatar : f.authorAvatar}
                        size={32}
                        artSize={14}
                      />
                      <div
                        className="lm-cmt__main"
                        {...pressProps(f.id)}
                      >
                        {byline(f, true)}
                        <p className="lm-cmt__text"><StickerText text={f.text} /></p>
                        {metaRow(f, f.id)}
                        {reactionsRow(f)}

                        {kids.length ? (
                          <div className="lm-cmt__replies">
                            {shown.map((k) => {
                              const replyName = nameOfHandle(k.replyToHandle);
                              const showPrefix =
                                Boolean(k.replyToHandle) && k.replyToHandle !== f.authorHandle;
                              return (
                                <div key={k.id} id={"comment-" + k.id} data-fresh={published === k.id} className="lm-cmt__reply">
                                  <AvatarLink
                                    handle={k.authorHandle}
                                    name={k.authorName}
                                    cover={user && k.authorId === user.id ? user.avatar : k.authorAvatar}
                                    size={24}
                                    artSize={11}
                                  />
                                  <div
                                    className="lm-cmt__replymain"
                                    {...pressProps(k.id)}
                                  >
                                    <p className="lm-cmt__replytext">
                                      {byline(k)}
                                      {showPrefix ? (
                                        <span className="lm-cmt__replyprefix">
                                          回复 {replyName}：
                                        </span>
                                      ) : "："}
                                      <span><StickerText text={k.text} /></span>
                                    </p>
                                    {metaRow(k, f.id)}
                                    {reactionsRow(k)}
                                  </div>
                                </div>
                              );
                            })}
                            {!onlyOp && kids.length > 2 ? (
                              <button
                                type="button"
                                className="lm-cmt__more-toggle"
                                aria-expanded={!!expanded[f.id]}
                                onClick={() => setExpanded((m) => ({ ...m, [f.id]: !m[f.id] }))}
                              >
                                {expanded[f.id] ? "收起回复" : `展开 ${kids.length - 2} 条回复`}
                              </button>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    </article>
                  );
                })
              ) : loadState === "ready" && (
                <EmptyState icon={<IconComment size={40} strokeWidth={1.5} />}
                  text={onlyOp ? "作者还没有参与讨论" : "还没有评论，来聊聊吧"} />
              )}
              {loadState === "loading" ? <p className="lm-meta" role="status">正在加载评论…</p>
                : loadState === "error" ? <button className="lm-cmt__tool" onClick={() => setRetry(v => v + 1)}>加载失败，重试</button>
                : page < pages && <button className="lm-cmt__tool" onClick={() => setPage(v => v + 1)}>加载更多评论</button>}
            </section>
          )}
        </div>
        {tab === "comments" && recommendations}
      </section>

      {/* 吸底栏遮挡补偿（放在白底内容之外） */}
      {!embedded && <div className="lm-thread__spacer" aria-hidden />}

      {/* 记住首屏的点击，等身份确认再打开，避免从临时访客切到本人时重建输入框丢草稿。 */}
      <QuickReplyBar
        embedded={embedded}
        key={user?.id ?? "guest"}
        busy={sending}
        loggedOut={loggedOut}
        open={composerOpen && authReady}
        onOpenChange={setComposerOpen}
        replyTarget={replyTarget}
        onClearTarget={() => setReplyTarget(null)}
        onSubmit={submitReply}
        postId={postId}
        initialLikes={initialLikes}
        initialFavorites={initialFavorites}
        commentCount={count}
        onJumpComments={() => jumpTo("comments")}
      />

      {/* 举报抽屉（批次6③平移）：评论级举报，targetId=评论行 legacyId、postId=父帖 */}
      <ConfirmActionSheet open={Boolean(deleteId)} title="删除评论？"
        message={comments.some(c => c.parentId === deleteId) ? "这条评论和下方回复将一并删除，无法恢复。" : "这条评论删除后无法恢复。"}
        action="确认删除" onClose={() => setDeleteId(null)}
        onConfirm={() => { if (deleteId) void onDelete(deleteId); }} />
      <ReportSheet
        open={Boolean(reportId)}
        onClose={() => setReportId(null)}
        returnFocus={focusActions}
        targetKind="comment"
        targetId={reportId ?? ""}
        postId={postId}
        targetLabel="评论"
      />

      <CommentActionsSheet
        open={Boolean(modTarget)}
        canDelete={modTarget ? canDelete(modTarget) : false}
        onClose={() => setModId(null)}
        returnFocus={() => { if (!reportId) focusActions(); }}
        onAction={() => {
          if (!modTarget) return;
          setModId(null);
          if (canDelete(modTarget)) setDeleteId(modTarget.id);
          else setReportId(modTarget.id);
        }}
      />
    </div>
  );
}
