"use client";

/**
 * 帖子详情页评论区（批次9 贴吧化起家；2026-11-30 两套语言 + 评论互动）：
 * 楼层 = 顶层评论（parentId 空，或 parentId 指向未知楼层——realtime 竞态容错降级），
 *   按 time 升序；无楼号；楼主徽章 =「作者」角标。
 *
 * 两套语言（同一 DOM，thread.css 按 960 切换）：
 *   - 移动 <960：`共 N 条评论` + 只看楼主 / N 赞；评论行右侧 ❤ 点赞 + ☺ 表情 + ⋯ 菜单；
 *   - 桌面 ≥960：旧「评论 N / 赞 N」吸顶 tab + 只看楼主 chip，行右侧仍是删除/举报。
 *
 * 评论互动（2026-11-30）：comment_reactions 集合（emoji="" 点赞 / 非空表情）。
 *   挂载拉全帖互动聚合；点赞/表情乐观更新，失败回滚并 toast；未登录只提示不写。
 *   ⋯ 菜单放删除/举报（移动端），桌面沿用原 meta 行按钮。
 *
 * 楼中楼：parentId===楼层 id 的子行平铺（一层扁平）；「回复 @handle：」前缀与楼层
 *   作者相同时省略；预览 2 条 +「展开 N 条回复」。
 * 回复目标 replyTarget 与 QuickReplyBar 共享：回复楼层 → {parentId: 楼层id,
 *   replyToHandle: 作者handle}；回复子回复 → parentId 仍填楼层 id。
 * realtime：create append（按 id 去重）；delete 按 rowId 移除该行及其子行。
 * 权限/举报：仅本人可删（服务端 deleteRule 兜底）；非本人 → ReportSheet
 *   （targetKind=comment、targetId=评论 legacyId、postId=父帖）。
 * 数据 = 内嵌 mock 评论 + getComments 远程行按 id 去重合并（SSR/首帧只渲染内嵌）。
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import AvatarLink from "@/components/ui/AvatarLink";
import { EmptyState } from "@/components/ui/States";
import Tabs from "@/components/ui/Tabs";
import { IconComment, IconHeart, IconMore, IconSmile } from "@/components/ui/Icons";
import { useToast } from "@/components/ui/Toast";
import { useAuth } from "@/features/auth/useAuth";
import LikersPanel from "@/features/feed/LikersPanel";
import QuickReplyBar, { type ReplyTarget } from "@/features/feed/QuickReplyBar";
import ReportSheet from "@/features/feed/ReportSheet";
import {
  addComment,
  deleteComment,
  getComments,
  subscribeComments,
  COMMENT_REACTIONS,
  EMPTY_COMMENT_ENGAGEMENT,
  getCommentEngagement,
  getCommentEngagementOne,
  toggleCommentReaction,
  type CommentEngagement,
} from "@/lib/api";
import type { PostComment } from "@/lib/types";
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
  postAuthorId,
  initialComments,
  initialLikes,
  children,
}: {
  postId: string;
  /** 楼主用户 id（「作者」角标判定键） */
  postAuthorId: string;
  initialComments: PostComment[];
  /** 服务端权威赞数（桌面 tab / 移动「N 赞」入口计数） */
  initialLikes: number;
  /** 主楼（图片/标题/正文）由服务端详情页作为 children 传进来 */
  children?: ReactNode;
}) {
  const { user, loggedOut } = useAuth();
  const [comments, setComments] = useState<PostComment[]>(initialComments ?? []);
  const [replyTarget, setReplyTarget] = useState<ReplyTarget | null>(null);
  const [onlyOp, setOnlyOp] = useState(false);
  const [tab, setTab] = useState<"comments" | "likes">("comments");
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [reportId, setReportId] = useState<string | null>(null);
  /** 评论互动：commentId → 快照（点赞数 / 表情计数 / 我的表态） */
  const [engagement, setEngagement] = useState<Record<string, CommentEngagement>>({});
  const [pickerFor, setPickerFor] = useState<string | null>(null);
  const toast = useToast();
  /** 慢网保护（2026-11-30 复审 P2）：
   *  - touched：本会话内用户已操作过的字段（`like` 或某 emoji）。初始/后续快照
   *    到达时只填未被用户改过的字段，避免旧快照把刚成功的点赞/表情覆盖回去；
   *  - inflight：按「评论 + 互动类型」限制并发，同一按钮连点不再发出并行读后写。 */
  const touchedRef = useRef<Map<string, Set<string>>>(new Map());
  const inflightRef = useRef<Set<string>>(new Set());
  /** 初始快照就绪前暂缓互动（评审第三轮 P2）：没拿到权威总数就点赞，
      本地从 0 起算会显示 1 而不是「原有 N + 1」。就绪后按钮才可点。 */
  const [engageReady, setEngageReady] = useState(false);

  /* 挂载后拉独立集合评论，与内嵌 mock 评论合并去重（按 id，旧语义平移） */
  useEffect(() => {
    let active = true;
    getComments(postId)
      .then((remote) => {
        if (!active) return;
        const seen = new Set<string>();
        const merged: PostComment[] = [];
        for (const c of [...(initialComments ?? []), ...remote]) {
          if (c?.id && !seen.has(c.id)) {
            seen.add(c.id);
            merged.push(c);
          }
        }
        setComments(merged);
      })
      .catch(() => {
        /* 拉取失败：保留内嵌评论 */
      });
    return () => {
      active = false;
    };
    // 仅在 postId 变化时重拉；initialComments 来自 RSC 稳定 props，无需入依赖
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [postId]);

  /* 评论互动聚合（不阻塞评论区；离线/失败按无互动展示）。
     慢网到达时**只合并用户没动过的字段**：用户已经点过赞/表情的评论保持本地状态。 */
  useEffect(() => {
    let alive = true;
    touchedRef.current = new Map();
    inflightRef.current = new Set();
    setEngageReady(false);
    getCommentEngagement(postId).then((map) => {
      if (!alive) return;
      setEngageReady(true);
      setEngagement((prev) => {
        const next: Record<string, CommentEngagement> = { ...map };
        for (const [commentId, touched] of touchedRef.current) {
          const local = prev[commentId];
          if (!local) continue;
          const incoming = next[commentId] ?? EMPTY_COMMENT_ENGAGEMENT;
          let likes = incoming.likes;
          let liked = incoming.liked;
          const reactions = { ...incoming.reactions };
          const mine = { ...incoming.mine };
          for (const key of touched) {
            if (key === "like") {
              likes = local.likes;
              liked = local.liked;
            } else {
              reactions[key] = local.reactions[key] ?? 0;
              mine[key] = Boolean(local.mine[key]);
            }
          }
          next[commentId] = { likes, liked, reactions, mine };
        }
        return next;
      });
    });
    return () => {
      alive = false;
    };
  }, [postId]);

  /* 表情面板点外面关闭 */
  useEffect(() => {
    if (!pickerFor) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Element | null;
      if (t?.closest(".lm-cmt__picker") || t?.closest(".lm-cmt__emoji-btn")) return;
      setPickerFor(null);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [pickerFor]);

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
        setComments((prev) => {
          const target = prev.find((x) => x.rowId === rowId);
          if (!target) return prev;
          return prev.filter((x) => x.id !== target.id && x.parentId !== target.id);
        });
      }
    ).then((fn) => {
      if (active) unsub = fn;
      else fn(); // 组件已卸载：立即解除，防订阅泄漏
    });
    return () => {
      active = false;
      if (unsub) unsub();
    };
  }, [postId]);

  /* 楼层/楼中楼分组（time 升序；parentId 指向未知行降级为顶层——竞态容错） */
  const { floors, childrenOf } = useMemo(() => {
    const sorted = [...comments].sort((a, b) => (a.time ?? "").localeCompare(b.time ?? ""));
    const idSet = new Set(sorted.map((c) => c.id));
    const tops = sorted.filter((c) => !c.parentId || !idSet.has(c.parentId));
    return {
      floors: tops,
      childrenOf: (floorId: string) => sorted.filter((c) => c.parentId === floorId),
    };
  }, [comments]);

  const visibleFloors = onlyOp ? floors.filter((f) => f.authorId === postAuthorId) : floors;

  /* ---------- 评论互动 ---------- */

  const engageOf = (commentId: string) => engagement[commentId] ?? EMPTY_COMMENT_ENGAGEMENT;

  const patchEngage = (commentId: string, fn: (e: CommentEngagement) => CommentEngagement) =>
    setEngagement((m) => ({ ...m, [commentId]: fn(m[commentId] ?? EMPTY_COMMENT_ENGAGEMENT) }));

  /** 标记「本会话用户动过该字段」：快照到达时据此跳过，防止旧状态覆盖新操作 */
  const markTouched = (commentId: string, key: string) => {
    const set = touchedRef.current.get(commentId) ?? new Set<string>();
    set.add(key);
    touchedRef.current.set(commentId, set);
  };

  /** 乐观更新：先标 touched，再改状态（顺序保证快照合并时能看到已触碰字段） */
  const optimisticEngage = (
    commentId: string,
    key: string,
    fn: (e: CommentEngagement) => CommentEngagement
  ) => {
    markTouched(commentId, key);
    patchEngage(commentId, fn);
  };

  /** 写入成功后拉这一条的权威计数并覆盖本地：
   *  并发（别人同时点赞）或慢网下，本地 ±1 的增量可能不等于服务端总数；
   *  以服务端返回为准，同时保留 touched 标记防止更旧的整帖快照回灌。 */
  const refreshOne = async (commentId: string) => {
    const fresh = await getCommentEngagementOne(postId, commentId);
    if (!fresh) return;
    setEngagement((m) => ({ ...m, [commentId]: fresh }));
  };

  /** 点赞：乐观更新；服务端结果与乐观值不一致时以服务端为准；失败只回滚点赞字段 */
  const onToggleLike = async (c: PostComment) => {
    if (!user) {
      toast.show("登录后可以给评论点赞", "info");
      return;
    }
    /* 初始快照未就绪：先不写（否则本地从 0 起算，会显示 1 而不是「原有 N + 1」） */
    if (!engageReady) {
      toast.show("评论数据加载中，请稍候", "info");
      return;
    }
    const id = c.id;
    const key = `${id}|like`;
    /* 同一按钮连点：上一次请求还没回来就忽略，避免并行读后写互相覆盖 */
    if (inflightRef.current.has(key)) return;
    inflightRef.current.add(key);
    const before = engageOf(id);
    const next = !before.liked;
    optimisticEngage(id, "like", (e) => ({
      ...e,
      liked: next,
      likes: Math.max(0, e.likes + (next ? 1 : -1)),
    }));
    try {
      const active = await toggleCommentReaction({ postId, commentId: id });
      if (active !== next) {
        markTouched(id, "like");
        patchEngage(id, (e) => ({
          ...e,
          liked: active,
          likes: Math.max(0, e.likes + (active ? 1 : -1)),
        }));
      }
      await refreshOne(id); // 以服务端权威总数收口（含别人并发的赞）
    } catch (err) {
      /* 只回滚点赞字段：同一评论上别的表情操作不能被这条失败请求一起抹掉 */
      markTouched(id, "like");
      patchEngage(id, (e) => ({
        ...e,
        liked: before.liked,
        likes: Math.max(0, e.likes + (before.liked ? 1 : -1)),
      }));
      toast.show(err instanceof Error ? err.message : "操作失败，请稍后重试", "error");
    } finally {
      inflightRef.current.delete(key);
    }
  };

  /** 表情回应：同一表情再点即取消（乐观更新同款；同样按「评论+表情」限并发） */
  const onToggleEmoji = async (c: PostComment, emoji: string) => {
    if (!user) {
      toast.show("登录后可以给评论发表情", "info");
      return;
    }
    if (!engageReady) {
      toast.show("评论数据加载中，请稍候", "info");
      return;
    }
    setPickerFor(null);
    const id = c.id;
    const key = `${id}|${emoji}`;
    if (inflightRef.current.has(key)) return;
    inflightRef.current.add(key);
    const before = engageOf(id);
    const mine = Boolean(before.mine[emoji]);
    const next = !mine;
    optimisticEngage(id, emoji, (e) => ({
      ...e,
      mine: { ...e.mine, [emoji]: next },
      reactions: {
        ...e.reactions,
        [emoji]: Math.max(0, (e.reactions[emoji] ?? 0) + (next ? 1 : -1)),
      },
    }));
    try {
      const active = await toggleCommentReaction({ postId, commentId: id, emoji });
      if (active !== next) {
        markTouched(id, emoji);
        patchEngage(id, (e) => ({
          ...e,
          mine: { ...e.mine, [emoji]: active },
          reactions: {
            ...e.reactions,
            [emoji]: Math.max(0, (e.reactions[emoji] ?? 0) + (active ? 1 : -1)),
          },
        }));
      }
      await refreshOne(id); // 同上：以服务端权威计数收口
    } catch (err) {
      /* 只回滚这一个表情：点赞与其它表情的成功结果保持不变 */
      markTouched(id, emoji);
      patchEngage(id, (e) => ({
        ...e,
        mine: { ...e.mine, [emoji]: mine },
        reactions: {
          ...e.reactions,
          [emoji]: Math.max(0, (e.reactions[emoji] ?? 0) + (mine ? 1 : -1)),
        },
      }));
      toast.show(err instanceof Error ? err.message : "操作失败，请稍后重试", "error");
    } finally {
      inflightRef.current.delete(key);
    }
  };

  const submitReply = async (text: string): Promise<string | null> => {
    if (!user) return "登录后参与评论";
    try {
      const created = await addComment({
        postId,
        text,
        authorName: user.name || user.handle,
        authorAvatar: user.avatar,
        parentId: replyTarget?.parentId ?? "",
        replyToHandle: replyTarget?.replyToHandle ?? "",
      });
      setComments((prev) => (prev.some((x) => x.id === created.id) ? prev : [...prev, created]));
      setReplyTarget(null);
      toast.show("评论已发布", "success");
      return null;
    } catch (err) {
      return err instanceof Error ? err.message : "评论失败，请稍后重试";
    }
  };

  const onDelete = async (commentId: string) => {
    if (!window.confirm("删除这条评论？楼中楼回复会一并删除")) return;
    const ok = await deleteComment(commentId);
    if (ok) {
      setComments((prev) => prev.filter((x) => x.id !== commentId && x.parentId !== commentId));
      toast.show("评论已删除", "info");
    } else {
      toast.show("删除失败：只能删除自己的评论", "error");
    }
  };

  /* 删除/举报：桌面直接铺在 meta 行右端；移动端收进 ⋯ 菜单 */
  const modButtons = (c: PostComment) =>
    c.authorId && user && c.authorId === user.id ? (
      <button type="button" onClick={() => void onDelete(c.id)} aria-label="删除评论">
        删除
      </button>
    ) : (
      <button type="button" onClick={() => setReportId(c.id)} aria-label="举报评论">
        举报
      </button>
    );

  /** 移动端行内互动簇：❤ 点赞 + ☺ 表情 + ⋯（删除/举报）。
   *  只有服务端评论行（rowId 非空）才给点赞/表情：mock 内嵌评论没有 DB 行，
   *  服务端校验会拒绝（评论不存在），不给假按钮比点了报错诚实。 */
  const engageButtons = (c: PostComment) => {
    const e = engageOf(c.id);
    const serverBacked = Boolean(c.rowId);
    return (
      <span className="lm-cmt__engage">
        {serverBacked ? (
          <>
            <button
              type="button"
              className="lm-cmt__like"
              aria-pressed={e.liked}
              aria-label={e.liked ? "取消点赞" : "点赞"}
              aria-disabled={!engageReady || undefined}
              title={engageReady ? undefined : "评论数据加载中"}
              onClick={() => void onToggleLike(c)}
            >
              <IconHeart size={15} filled={e.liked} />
              {e.likes > 0 ? <span>{formatCount(e.likes)}</span> : null}
            </button>
            <button
              type="button"
              className="lm-cmt__emoji-btn"
              aria-label="表情回应"
              aria-expanded={pickerFor === c.id}
              aria-disabled={!engageReady || undefined}
              onClick={() => setPickerFor(pickerFor === c.id ? null : c.id)}
            >
              <IconSmile size={16} />
            </button>
          </>
        ) : null}
        <details className="lm-cmt__more">
          <summary aria-label="更多操作">
            <IconMore size={16} />
          </summary>
          <div className="lm-cmt__moremenu">{modButtons(c)}</div>
        </details>
        {serverBacked && pickerFor === c.id ? (
          <div className="lm-cmt__picker" role="menu" aria-label="选择表情">
            {COMMENT_REACTIONS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                role="menuitem"
                aria-pressed={Boolean(e.mine[emoji])}
                className={e.mine[emoji] ? "is-mine" : undefined}
                onClick={() => void onToggleEmoji(c, emoji)}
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
            onClick={() => void onToggleEmoji(c, emoji)}
          >
            {emoji} {formatCount(n)}
          </button>
        ))}
      </div>
    );
  };

  return (
    <div className="lm-thread-wrap">
      {/* 移动端 display:contents（整页白底通栏），桌面还原旧的白色圆角面板 */}
      <section className="lm-thread">
        {/* 主楼（图片/标题/正文）由详情页传入 */}
        {children}

        {/* 桌面：旧「评论 N / 赞 N」tab 条；移动端用 .lm-cmt__head（CSS 二选一） */}
        <div className="lm-posttabs">
          <Tabs
            tabs={[
              { key: "comments", label: `评论 ${comments.length}` },
              { key: "likes", label: `赞 ${initialLikes}` },
            ]}
            activeKey={tab}
            onChange={(k) => setTab(k as "comments" | "likes")}
          />
          {tab === "comments" ? (
            <button
              type="button"
              className={`lm-chip${onlyOp ? " lm-chip--active" : ""}`}
              aria-pressed={onlyOp}
              onClick={() => setOnlyOp((v) => !v)}
            >
              只看楼主
            </button>
          ) : null}
        </div>

        {tab === "likes" ? (
          <section className="lm-cmt" aria-label="赞过的人">
            <div className="lm-cmt__head">
              <h2 className="lm-cmt__count">{formatCount(initialLikes)} 人赞过</h2>
              <div className="lm-cmt__tools">
                <button
                  type="button"
                  className="lm-cmt__tool"
                  onClick={() => {
                    setTab("comments");
                    document.querySelector(".lm-cmt")?.scrollIntoView({ block: "start" });
                  }}
                >
                  查看评论
                </button>
              </div>
            </div>
            <LikersPanel postId={postId} />
          </section>
        ) : (
          <section id="lm-comments" className="lm-cmt" aria-label="评论">
            <div className="lm-cmt__head">
              <h2 className="lm-cmt__count">共 {comments.length} 条评论</h2>
              <div className="lm-cmt__tools">
                <button
                  type="button"
                  className={`lm-cmt__tool${onlyOp ? " lm-cmt__tool--on" : ""}`}
                  aria-pressed={onlyOp}
                  onClick={() => setOnlyOp((v) => !v)}
                >
                  只看楼主
                </button>
                {initialLikes > 0 ? (
                  <button
                    type="button"
                    className="lm-cmt__tool"
                    onClick={() => {
                      setTab("likes");
                      document.querySelector(".lm-cmt")?.scrollIntoView({ block: "start" });
                    }}
                  >
                    {formatCount(initialLikes)} 赞
                  </button>
                ) : null}
              </div>
            </div>

            {visibleFloors.length ? (
              visibleFloors.map((f) => {
                const kids = childrenOf(f.id);
                const shown = expanded[f.id] ? kids : kids.slice(0, 2);
                return (
                  <article key={f.id} className="lm-cmt__item">
                    <AvatarLink
                      handle={f.authorHandle}
                      name={f.authorName}
                      cover={f.authorAvatar}
                      size={36}
                      artSize={16}
                    />
                    <div className="lm-cmt__main">
                      <div className="lm-cmt__namerow">
                        <AuthorName c={f} />
                        {f.authorId === postAuthorId ? <span className="lm-cmt__op">作者</span> : null}
                      </div>
                      <p className="lm-cmt__text">{f.text}</p>
                      <div className="lm-cmt__meta">
                        <span suppressHydrationWarning>{timeAgo(f.time)}</span>
                        <button
                          type="button"
                          onClick={() =>
                            setReplyTarget({ parentId: f.id, replyToHandle: f.authorHandle ?? "" })
                          }
                        >
                          回复
                        </button>
                        <span className="lm-cmt__actions">{modButtons(f)}</span>
                        {engageButtons(f)}
                      </div>
                      {reactionsRow(f)}

                      {kids.length ? (
                        <div className="lm-cmt__replies">
                          {shown.map((k) => (
                            <div key={k.id} className="lm-cmt__reply">
                              <p className="lm-cmt__replytext">
                                {/* 回复行是行内文本流：作者角标放名字前，冒号紧跟名字才读得顺 */}
                                {k.authorId === postAuthorId ? (
                                  <span className="lm-cmt__op">作者</span>
                                ) : null}
                                <b>{k.authorName}</b>
                                {k.replyToHandle && k.replyToHandle !== f.authorHandle ? (
                                  <span className="lm-meta"> 回复 @{k.replyToHandle}</span>
                                ) : null}
                                ：{k.text}
                              </p>
                              <div className="lm-cmt__replymeta">
                                <span suppressHydrationWarning>{timeAgo(k.time)}</span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setReplyTarget({
                                      parentId: f.id,
                                      replyToHandle: k.authorHandle ?? "",
                                    })
                                  }
                                >
                                  回复
                                </button>
                                <span className="lm-cmt__actions">{modButtons(k)}</span>
                                {engageButtons(k)}
                              </div>
                              {reactionsRow(k)}
                            </div>
                          ))}
                          {kids.length > 2 ? (
                            <button
                              type="button"
                              className="lm-cmt__more-toggle"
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
            ) : (
              <EmptyState
                icon={<IconComment size={40} strokeWidth={1.5} />}
                text={onlyOp ? "楼主还没有回帖" : "还没有评论，来说说你的看法"}
              />
            )}
          </section>
        )}
      </section>

      {/* 吸底栏遮挡补偿（放在白底内容之外） */}
      <div className="lm-thread__spacer" aria-hidden />

      <QuickReplyBar
        loggedOut={loggedOut}
        replyTarget={replyTarget}
        onClearTarget={() => setReplyTarget(null)}
        onSubmit={submitReply}
        postId={postId}
        initialLikes={initialLikes}
        commentCount={comments.length}
        onJumpComments={() => {
          setTab("comments");
          document.querySelector(".lm-cmt")?.scrollIntoView({ block: "start" });
        }}
      />

      {/* 举报抽屉（批次6③平移）：评论级举报，targetId=评论行 legacyId、postId=父帖 */}
      <ReportSheet
        open={Boolean(reportId)}
        onClose={() => setReportId(null)}
        targetKind="comment"
        targetId={reportId ?? ""}
        postId={postId}
        targetLabel="评论"
      />
    </div>
  );
}
