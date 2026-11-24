"use client";

/**
 * 帖子详情页楼层化评论区（批次9 贴吧化，取代旧 CommentSection）。
 * 楼层 = 顶层评论（parentId 空，或 parentId 指向未知楼层——realtime 竞态容错降级），
 *   按 time 升序，楼层号 N=index+2（楼主帖隐含第 1 楼，贴吧语义）；只看楼主过滤
 *   不改楼层号（号按全量顶层序现算）。
 * 楼中楼 = parentId===楼层 id 的子行平铺（保持一层扁平，贴吧 web 同款）；>3 条折叠
 *   「查看全部 N 条回复」原位展开；「回复 @replyToHandle：」前缀与楼层作者相同时省略。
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
import { IconComment } from "@/components/ui/Icons";
import { useToast } from "@/components/ui/Toast";
import { useAuth } from "@/features/auth/useAuth";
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
  children,
}: {
  postId: string;
  /** 楼主用户 id（楼主徽章判定键） */
  postAuthorId: string;
  initialComments: PostComment[];
  /** 主楼 = 显式第 1 楼（贴吧语义），由服务端详情页作为 children 传进来。
   *  与回复楼共用 `.lm-thread__floor` 一套结构与分隔线，所以它和回复楼视觉连续；
   *  回复楼的楼号仍是 `index+2`（1 楼已被主楼占用）。 */
  children?: ReactNode;
}) {
  const { user, loggedOut } = useAuth();
  const [comments, setComments] = useState<PostComment[]>(initialComments ?? []);
  const [replyTarget, setReplyTarget] = useState<ReplyTarget | null>(null);
  const [onlyOp, setOnlyOp] = useState(false);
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
  const { floors, floorNo, childrenOf } = useMemo(() => {
    const sorted = [...comments].sort((a, b) => (a.time ?? "").localeCompare(b.time ?? ""));
    const idSet = new Set(sorted.map((c) => c.id));
    const tops = sorted.filter((c) => !c.parentId || !idSet.has(c.parentId));
    const no = new Map<string, number>();
    tops.forEach((f, i) => no.set(f.id, i + 2)); // 楼主帖隐含第 1 楼
    return {
      floors: tops,
      floorNo: no,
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
      {c.authorId && user && c.authorId === user.id ? (
        <button type="button" onClick={() => void onDelete(c.id)} aria-label="删除评论">
          删除
        </button>
      ) : (
        <button type="button" onClick={() => setReportId(c.id)} aria-label="举报评论">
          举报
        </button>
      )}
    </>
  );

  return (
    <div className="lm-thread-wrap">
      <section className="lm-thread">
        {/* 主楼（第 1 楼）由详情页作为 children 传入，与回复楼共用一套楼层结构，
            所以桌面端它也有左侧作者竖栏、移动端也是横排头 */}
        {children}

        <div className="lm-thread__bar">
          <h2 className="lm-section-title">全部回复（{comments.length}）</h2>
          <button
            type="button"
            className={`lm-chip${onlyOp ? " lm-chip--active" : ""}`}
            aria-pressed={onlyOp}
            onClick={() => setOnlyOp((v) => !v)}
          >
            只看楼主
          </button>
        </div>

        {visibleFloors.length ? (
          visibleFloors.map((f) => {
            const kids = childrenOf(f.id);
            const shown = expanded[f.id] ? kids : kids.slice(0, 3);
            return (
              <article key={f.id} className="lm-thread__floor">
                <div className="lm-thread__head">
                  {/* 楼层头像：与 AuthorName 同一个入口。楼中楼子项不渲染头像（只有名字），
                      所以全站评论里只有这一处头像落点 */}
                  <AvatarLink
                    handle={f.authorHandle}
                    name={f.authorName}
                    cover={f.authorAvatar}
                    size={32}
                    artSize={15}
                  />
                  <div className="lm-thread__author-col">
                    <div className="lm-thread__namerow">
                      <AuthorName c={f} />
                      {f.authorId === postAuthorId ? (
                        <span className="lm-badge lm-badge--op">楼主</span>
                      ) : null}
                    </div>
                    <span className="lm-meta" suppressHydrationWarning>{timeAgo(f.time)}</span>
                  </div>
                  <span className="lm-thread__no">{floorNo.get(f.id)}楼</span>
                </div>
                <div className="lm-thread__main">
                  <p className="lm-thread__text">{f.text}</p>
                  <div className="lm-thread__actions">
                    {actionButtons(f, () =>
                      setReplyTarget({ parentId: f.id, replyToHandle: f.authorHandle ?? "" })
                    )}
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
                      {kids.length > 3 && !expanded[f.id] ? (
                        <button
                          type="button"
                          className="lm-thread__more"
                          onClick={() => setExpanded((m) => ({ ...m, [f.id]: true }))}
                        >
                          查看全部 {kids.length} 条回复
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
