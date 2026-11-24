"use client";

/**
 * 帖子详情页评论区（批次9 贴吧化起家；2026-11-24 B站详情页排版批重排）：
 * 楼层 = 顶层评论（parentId 空，或 parentId 指向未知楼层——realtime 竞态容错降级），
 *   按 time 升序；**无楼号**（B站语言），楼主徽章保留；只看楼主过滤不改序。
 * 结构 B站语言：头像左 + 内容右（名字行/正文/meta 行/楼中楼灰盒）；meta 行
 *   时间+回复左、删除/举报右；楼中楼预览 2 条 + 「共 N 条回复」原位展开。
 * tab 条（评论 N / 赞 N）吸顶于作者顶栏之下；赞 tab = LikersPanel（getPostLikers）。
 * 楼中楼 = parentId===楼层 id 的子行平铺（保持一层扁平）；「回复 @replyToHandle：」
 *   前缀与楼层作者相同时省略。
 * 回复目标 replyTarget 由本组件持有、与 QuickReplyBar 共享：回复楼层 →
 *   {parentId: 楼层id, replyToHandle: 楼层作者handle}；回复子回复 → parentId 仍填
 *   楼层 id（嵌套一层）、replyToHandle 填子作者 handle。
 * realtime（批次4+9）：create 广播 append（按 id 去重）；delete 广播按 rowId 移除
 *   该行+其子行（级联删时每个子行各自广播）；本人删除本地同步清子行。
 * 权限/举报平移旧组件：仅本人可删（服务端 deleteRule 二次兜底）；非本人 → ReportSheet
 *   （targetKind=comment、targetId=评论 legacyId、postId=父帖）。
 * 数据 = 内嵌 mock 评论（initialComments，离线演示内容）+ getComments 远程行按 id 去重
 *   合并；挂载后拉取，SSR/首帧只渲染 initialComments（水合安全，旧语义平移）。
 */
import { useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import AvatarLink from "@/components/ui/AvatarLink";
import { EmptyState } from "@/components/ui/States";
import Tabs from "@/components/ui/Tabs";
import { IconComment } from "@/components/ui/Icons";
import { useToast } from "@/components/ui/Toast";
import { useAuth } from "@/features/auth/useAuth";
import LikersPanel from "@/features/feed/LikersPanel";
import QuickReplyBar, { type ReplyTarget } from "@/features/feed/QuickReplyBar";
import ReportSheet from "@/features/feed/ReportSheet";
import { addComment, deleteComment, getComments, subscribeComments } from "@/lib/api";
import type { PostComment } from "@/lib/types";
import { timeAgo } from "@/lib/utils";

/** 作者名：有 handle 快照则链 /u/[handle]（贴吧式作者可点），无则纯文本（seed 等） */
function AuthorName({ c }: { c: PostComment }) {
  if (c.authorHandle) {
    return (
      <Link href={`/u/${c.authorHandle}`} className="lm-thread__author">
        {c.authorName}
      </Link>
    );
  }
  return <span className="lm-thread__author">{c.authorName}</span>;
}

export default function ThreadSection({
  postId,
  postAuthorId,
  initialComments,
  initialLikes,
  children,
}: {
  postId: string;
  /** 楼主用户 id（楼主徽章判定键） */
  postAuthorId: string;
  initialComments: PostComment[];
  /** 服务端权威赞数（赞 tab 标签计数；赞者列表另走 getPostLikers） */
  initialLikes: number;
  /** 主楼（正文+图片）由服务端详情页作为 children 传进来，与回复楼共用
   *  `.lm-thread__floor` 一套结构与分隔线（B站语言：头像左 + 内容右，无楼号）。 */
  children?: ReactNode;
}) {
  const { user, loggedOut } = useAuth();
  const [comments, setComments] = useState<PostComment[]>(initialComments ?? []);
  const [replyTarget, setReplyTarget] = useState<ReplyTarget | null>(null);
  const [onlyOp, setOnlyOp] = useState(false);
  const [tab, setTab] = useState<"comments" | "likes">("comments");
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [reportId, setReportId] = useState<string | null>(null);
  const toast = useToast();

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

  const actionButtons = (c: PostComment, replyTo: () => void) => (
    <>
      <button type="button" onClick={replyTo}>
        回复
      </button>
      {modButtons(c)}
    </>
  );

  /* 管理/举报（meta 行右端）：仅本人可删，非本人举报（服务端二次兜底） */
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

  return (
    <div className="lm-thread-wrap">
      <section className="lm-thread">
        {/* 主楼（第 1 楼）由详情页作为 children 传入，与回复楼共用一套楼层结构，
            所以桌面端它也有左侧作者竖栏、移动端也是横排头 */}
        {children}

        {/* B站语言 tab 条（吸顶于作者顶栏之下）：评论 N / 赞 N；只看楼主 chip 右端 */}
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
          <LikersPanel postId={postId} />
        ) : visibleFloors.length ? (
          visibleFloors.map((f) => {
            const kids = childrenOf(f.id);
            const shown = expanded[f.id] ? kids : kids.slice(0, 2);
            return (
              <article key={f.id} className="lm-thread__floor">
                <AvatarLink
                  handle={f.authorHandle}
                  name={f.authorName}
                  cover={f.authorAvatar}
                  size={32}
                  artSize={15}
                />
                <div className="lm-thread__content">
                  <div className="lm-thread__namerow">
                    <AuthorName c={f} />
                    {f.authorId === postAuthorId ? (
                      <span className="lm-badge lm-badge--op">楼主</span>
                    ) : null}
                  </div>
                  <p className="lm-thread__text">{f.text}</p>
                  {/* meta 行（B站语言）：时间+回复左，删除/举报右 */}
                  <div className="lm-thread__meta">
                    <span className="lm-thread__metaleft">
                      <span className="lm-meta" suppressHydrationWarning>{timeAgo(f.time)}</span>
                      <button
                        type="button"
                        onClick={() =>
                          setReplyTarget({ parentId: f.id, replyToHandle: f.authorHandle ?? "" })
                        }
                      >
                        回复
                      </button>
                    </span>
                    <span className="lm-thread__metaactions">{modButtons(f)}</span>
                  </div>
                  {kids.length ? (
                    <div className="lm-thread__sub">
                      {shown.map((k) => (
                        <div key={k.id} className="lm-thread__subitem">
                          <p className="lm-thread__subtext">
                            <AuthorName c={k} />{" "}
                            {k.replyToHandle && k.replyToHandle !== f.authorHandle ? (
                              <span className="lm-meta">回复 @{k.replyToHandle}：</span>
                            ) : null}
                            {k.text}
                          </p>
                          <div className="lm-thread__submeta">
                            <span className="lm-meta" suppressHydrationWarning>{timeAgo(k.time)}</span>
                            {actionButtons(k, () =>
                              setReplyTarget({ parentId: f.id, replyToHandle: k.authorHandle ?? "" })
                            )}
                          </div>
                        </div>
                      ))}
                      {kids.length > 2 && !expanded[f.id] ? (
                        <button
                          type="button"
                          className="lm-thread__more"
                          onClick={() => setExpanded((m) => ({ ...m, [f.id]: true }))}
                        >
                          共 {kids.length} 条回复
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

      {/* 吸底栏遮挡补偿：留白放在面板**之外**（放里面会在白面板尾部挂一条空带） */}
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
          document.querySelector(".lm-posttabs")?.scrollIntoView({ block: "start" });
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
