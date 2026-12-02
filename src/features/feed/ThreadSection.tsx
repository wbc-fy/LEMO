"use client";

/**
 * 帖子详情页评论区（批次9 贴吧化起家；2026-12-03 移动端小红书排版对齐）：
 * 楼层 = 顶层评论（parentId 空，或 parentId 指向未知楼层——realtime 竞态容错降级），
 *   按时间/热度排序；无楼号；楼主徽章 =「作者」角标。
 *
 * 两套语言（同一 DOM，thread.css 按 960 切换）：
 *   - 移动 <960：`共 N 条评论` + 右侧排序/筛选面板（按时间 / 按热度 / 只看楼主 /
 *     查看赞）、顶部「有话要说，快来评论」输入卡、评论行右侧 ❤ 点赞 + ☺ 表情；
 *     楼中楼 = 灰块改为**缩进头像行**（作者地域、回复对象前缀、翻译入口）。
 *   - 桌面 ≥960：旧「评论 N / 赞 N」吸顶 tab + 只看楼主 chip，行右侧仍是删除/举报。
 *
 * 评论互动（2026-11-30）：comment_reactions 集合（emoji="" 点赞 / 非空表情）。
 *   挂载拉全帖互动聚合；点赞/表情乐观更新，失败回滚并 toast；未登录只提示不写。
 *   移动端没有 ⋯：长按评论弹底部面板（删除/举报），桌面沿用原 meta 行按钮。
 *   ⚠️ 内嵌 mock 评论没有服务端行（rowId 空）——图标照常显示但置灰，点击只提示，
 *   不再整块隐藏：移动端排版要跟小红书一致，缺能力用诚实降级而不是少一块。
 *
 * 楼中楼：parentId===楼层 id 的子行平铺（一层扁平）；「回复 X：」前缀与楼层
 *   作者相同时省略；预览 2 条 +「展开 N 条回复」。
 * 回复目标 replyTarget 与 QuickReplyBar 共享：回复楼层 → {parentId: 楼层id,
 *   replyToHandle: 作者handle, replyToName: 作者名}；回复子回复 → parentId 仍填楼层 id。
 * realtime：create append（按 id 去重）；delete 按 rowId 移除该行及其子行。
 * 权限/举报：仅本人可删（服务端 deleteRule 兜底）；非本人 → ReportSheet
 *   （targetKind=comment、targetId=评论 legacyId、postId=父帖）。
 * 数据 = 内嵌 mock 评论 + getComments 远程行按 id 去重合并（SSR/首帧只渲染内嵌）。
 */
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import Link from "next/link";
import AvatarLink from "@/components/ui/AvatarLink";
import { EmptyState } from "@/components/ui/States";
import Tabs from "@/components/ui/Tabs";
import {
  IconComment,
  IconHeart,
  IconImage,
  IconMic,
  IconSmile,
  IconSort,
} from "@/components/ui/Icons";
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
  initialFavorites = 0,
  children,
}: {
  postId: string;
  /** 楼主用户 id（「作者」角标判定键） */
  postAuthorId: string;
  initialComments: PostComment[];
  /** 服务端权威赞数（桌面 tab / 移动「N 赞」入口计数） */
  initialLikes: number;
  /** 收藏数（前端先行字段：posts.favorites，缺省 0 时底栏不显示数字） */
  initialFavorites?: number;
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
  /** 长按评论弹出的操作面板（移动端；替代小红书没有的 ⋯ 图标，保住删除/举报） */
  const [modTarget, setModTarget] = useState<PostComment | null>(null);
  const longPressTimer = useRef<number | null>(null);
  /** 排序/筛选面板（移动端标题右侧；桌面 header 整体隐藏） */
  const [sortBy, setSortBy] = useState<"time" | "hot">("time");
  const [sortOpen, setSortOpen] = useState(false);
  const sortRef = useRef<HTMLDivElement>(null);
  /** 吸底评论面板展开态（顶部「有话要说」卡与底部栏共用） */
  const [composerOpen, setComposerOpen] = useState(false);
  /** 评论互动：commentId → 快照（点赞数 / 表情计数 / 我的表态） */
  const [engagement, setEngagement] = useState<Record<string, CommentEngagement>>({});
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

  /* 等待有效基线期间暂缓写入。帖子或账号切换后，旧请求的结果不再生效。 */
  useEffect(() => {
    let alive = true;
    const inflight = new Map<string, Set<string>>();
    inflightRef.current = inflight;
    getCommentEngagement(postId).then((result) => {
      if (!alive) return;
      if (result.ok) setEngagement(result.data);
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
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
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

  /** 打开吸底输入面板；游客只提示登录（顶部评论卡/回复按钮共用） */
  const requestComposer = () => {
    if (loggedOut) {
      toast.show("登录后参与评论", "info");
      return;
    }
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
      setComposerOpen(false);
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

  /* ---------- 长按评论 = 删除/举报（小红书没有 ⋯ 图标；触屏长按唤起） ---------- */

  const clearLongPress = () => {
    if (longPressTimer.current) {
      window.clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
  };

  useEffect(
    () => () => {
      if (longPressTimer.current) window.clearTimeout(longPressTimer.current);
    },
    []
  );

  const startLongPress = (c: PostComment) => (e: ReactPointerEvent<HTMLElement>) => {
    if (e.pointerType === "mouse") return; // 鼠标用户有行内按钮
    if (window.matchMedia("(min-width: 960px)").matches) return; // 桌面语言有直铺按钮
    const el = e.target as Element | null;
    if (el?.closest("button, a, summary, input, textarea")) return;
    clearLongPress();
    longPressTimer.current = window.setTimeout(() => {
      longPressTimer.current = null;
      setModTarget(c);
    }, 520);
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

  /** 行内互动簇：❤ 点赞 + ☺ 表情 + ⋯（删除/举报）。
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
          {e.likes > 0 ? <span>{formatCount(e.likes)}</span> : null}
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

  /* 评论区 meta 行：时间 · 地域 · 回复 · 翻译（后两者移动端入口，桌面隐藏翻译） */
  const metaRow = (c: PostComment) => (
    <div className="lm-cmt__meta">
      <span suppressHydrationWarning>{timeAgo(c.time)}</span>
      {c.location ? <span className="lm-cmt__loc">{c.location}</span> : null}
      <button
        type="button"
        className="lm-cmt__replybtn"
        onClick={() => {
          const floorId = c.parentId || c.id;
          setReplyTarget({
            parentId: floorId,
            replyToHandle: c.authorHandle ?? "",
            replyToName: c.authorName,
          });
          requestComposer();
        }}
      >
        回复
      </button>
      <button
        type="button"
        className="lm-cmt__translate"
        onClick={() => toast.show("翻译功能即将上线", "info")}
      >
        翻译
      </button>
      <span className="lm-cmt__actions">{modButtons(c)}</span>
      {engageButtons(c)}
    </div>
  );

  /* 排序：默认时间正序（与旧楼层语义一致）；热度 = 点赞数 + 该楼回复数 */
  const sortedFloors = useMemo(() => {
    if (sortBy === "time") return visibleFloors;
    const heat = (f: PostComment) => {
      const e = engagementLoad?.scope === engagementScope ? engagement[f.id] : undefined;
      return (e?.likes ?? 0) + childrenOf(f.id).length;
    };
    return [...visibleFloors].sort(
      (a, b) => heat(b) - heat(a) || (a.time ?? "").localeCompare(b.time ?? "")
    );
    // childrenOf 是 render 期闭包，随 comments/floors 同步；engagement 只在热度排序时参与
  }, [visibleFloors, sortBy, engagement, engagementLoad?.scope, engagementScope, childrenOf]);

  /** 被回复者显示名：按 handle 在已加载评论里找快照，找不到回落 handle */
  const nameOfHandle = (handle?: string) => {
    if (!handle) return "层主";
    return comments.find((c) => c.authorHandle === handle)?.authorName || handle;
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
                      按时间
                    </button>
                    <button
                      type="button"
                      role="menuitemradio"
                      aria-checked={sortBy === "hot"}
                      className={sortBy === "hot" ? "is-on" : undefined}
                      onClick={() => {
                        setSortBy("hot");
                        setSortOpen(false);
                      }}
                    >
                      按热度
                    </button>
                    <button
                      type="button"
                      role="menuitemcheckbox"
                      aria-checked={onlyOp}
                      className={onlyOp ? "is-on" : undefined}
                      onClick={() => {
                        setOnlyOp((v) => !v);
                        setSortOpen(false);
                      }}
                    >
                      只看楼主
                    </button>
                    {initialLikes > 0 ? (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setTab("likes");
                          setSortOpen(false);
                          document.querySelector(".lm-cmt")?.scrollIntoView({ block: "start" });
                        }}
                      >
                        查看 {formatCount(initialLikes)} 个赞
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </div>

              {/* 桌面端旧工具行（移动端隐藏，功能收进上方排序面板） */}
              <div className="lm-cmt__tools lm-cmt__tools--desktop">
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

            {/* 顶部评论输入卡（移动端；点任意处展开吸底输入面板） */}
            <div className="lm-cmt__prompt">
              <AvatarLink
                handle={user?.handle}
                name={user?.name}
                cover={user?.avatar}
                size={28}
                artSize={13}
              />
              <div className="lm-cmt__promptbox">
                <button
                  type="button"
                  className="lm-cmt__prompttext"
                  onClick={requestComposer}
                >
                  有话要说，快来评论
                </button>
                <span className="lm-cmt__prompttools">
                  <button
                    type="button"
                    className="lm-cmt__prompttool"
                    aria-label="语音评论"
                    title="语音评论即将上线"
                    onClick={() => toast.show("语音评论即将上线", "info")}
                  >
                    <IconMic size={20} />
                  </button>
                  <button
                    type="button"
                    className="lm-cmt__prompttool"
                    aria-label="图片评论"
                    title="图片评论即将上线"
                    onClick={() => toast.show("图片评论即将上线", "info")}
                  >
                    <IconImage size={20} />
                  </button>
                </span>
              </div>
            </div>

            {sortedFloors.length ? (
              sortedFloors.map((f) => {
                const kids = childrenOf(f.id);
                const shown = expanded[f.id] ? kids : kids.slice(0, 2);
                return (
                  <article key={f.id} className="lm-cmt__item">
                    <AvatarLink
                      handle={f.authorHandle}
                      name={f.authorName}
                      cover={f.authorAvatar}
                      size={32}
                      artSize={14}
                    />
                    <div
                      className="lm-cmt__main"
                      onPointerDown={startLongPress(f)}
                      onPointerUp={clearLongPress}
                      onPointerMove={clearLongPress}
                      onPointerLeave={clearLongPress}
                      onPointerCancel={clearLongPress}
                    >
                      <div className="lm-cmt__namerow">
                        <AuthorName c={f} />
                        {f.authorId === postAuthorId ? <span className="lm-cmt__op">作者</span> : null}
                      </div>
                      <p className="lm-cmt__text">{f.text}</p>
                      {metaRow(f)}
                      {reactionsRow(f)}

                      {kids.length ? (
                        <div className="lm-cmt__replies">
                          {shown.map((k) => {
                            const replyName = nameOfHandle(k.replyToHandle);
                            const showPrefix =
                              Boolean(k.replyToHandle) && k.replyToHandle !== f.authorHandle;
                            return (
                              <div key={k.id} className="lm-cmt__reply">
                                <AvatarLink
                                  handle={k.authorHandle}
                                  name={k.authorName}
                                  cover={k.authorAvatar}
                                  size={24}
                                  artSize={11}
                                />
                                <div
                                  className="lm-cmt__replymain"
                                  onPointerDown={startLongPress(k)}
                                  onPointerUp={clearLongPress}
                                  onPointerMove={clearLongPress}
                                  onPointerLeave={clearLongPress}
                                  onPointerCancel={clearLongPress}
                                >
                                  {/* 移动端：名字单独一行；桌面端名字回到「名字：内容」行内 */}
                                  <div className="lm-cmt__replyname">
                                    <AuthorName c={k} />
                                    {k.authorId === postAuthorId ? (
                                      <span className="lm-cmt__op">作者</span>
                                    ) : null}
                                  </div>
                                  <p className="lm-cmt__replytext">
                                    <span className="lm-cmt__replyinline">
                                      {k.authorId === postAuthorId ? (
                                        <span className="lm-cmt__op">作者</span>
                                      ) : null}
                                      <b>{k.authorName}</b>
                                      {showPrefix ? (
                                        <span className="lm-meta"> 回复 @{k.replyToHandle}</span>
                                      ) : null}
                                      ：
                                    </span>
                                    {showPrefix ? (
                                      <span className="lm-cmt__replyprefix">
                                        回复 {replyName}：
                                      </span>
                                    ) : null}
                                    {k.text}
                                  </p>
                                  <div className="lm-cmt__replymeta">
                                    <span suppressHydrationWarning>{timeAgo(k.time)}</span>
                                    {k.location ? (
                                      <span className="lm-cmt__loc">{k.location}</span>
                                    ) : null}
                                    <button
                                      type="button"
                                      className="lm-cmt__replybtn"
                                      onClick={() => {
                                        setReplyTarget({
                                          parentId: f.id,
                                          replyToHandle: k.authorHandle ?? "",
                                          replyToName: k.authorName,
                                        });
                                        requestComposer();
                                      }}
                                    >
                                      回复
                                    </button>
                                    <button
                                      type="button"
                                      className="lm-cmt__translate"
                                      onClick={() => toast.show("翻译功能即将上线", "info")}
                                    >
                                      翻译
                                    </button>
                                    <span className="lm-cmt__actions">{modButtons(k)}</span>
                                    {engageButtons(k)}
                                  </div>
                                  {reactionsRow(k)}
                                </div>
                              </div>
                            );
                          })}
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
        open={composerOpen}
        onOpenChange={setComposerOpen}
        replyTarget={replyTarget}
        onClearTarget={() => setReplyTarget(null)}
        onSubmit={submitReply}
        postId={postId}
        initialLikes={initialLikes}
        initialFavorites={initialFavorites}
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

      {/* 长按评论的操作面板（移动端）：删除 / 举报；桌面端不渲染入口 */}
      {modTarget ? (
        <div className="lm-cmt__modsheet" role="dialog" aria-modal="true" aria-label="评论操作">
          <button
            type="button"
            className="lm-cmt__modmask"
            aria-label="关闭"
            onClick={() => setModTarget(null)}
          />
          <div className="lm-cmt__modpanel">
            {modTarget.authorId && user && modTarget.authorId === user.id ? (
              <button
                type="button"
                className="lm-cmt__moditem is-danger"
                onClick={() => {
                  const id = modTarget.id;
                  setModTarget(null);
                  void onDelete(id);
                }}
              >
                删除评论
              </button>
            ) : (
              <button
                type="button"
                className="lm-cmt__moditem"
                onClick={() => {
                  const id = modTarget.id;
                  setModTarget(null);
                  setReportId(id);
                }}
              >
                举报评论
              </button>
            )}
            <button type="button" className="lm-cmt__moditem" onClick={() => setModTarget(null)}>
              取消
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
