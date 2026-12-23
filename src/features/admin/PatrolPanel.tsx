"use client";

/**
 * 内容巡查面板（批次7）：直接浏览全站帖子/评论（-created 新在前，真分页）+
 * 删除任意内容（posts/comments deleteRule 的 ADMIN 分支，探针 P13 实证；
 * 普通用户删他人内容 → 404，P14 实证）。
 * 批次11 +帖子运营标记开关：置顶/取消置顶、加精/取消加精（admin.setPostFlag，
 * posts updateRule ADMIN 分支 = 迁移 1792873600；moderation 特权回滚对 admin 放行）。
 * 乐观更新 + 失败回滚 + toast（UsersPanel 标记开关同款交互）；400/404 一并当拒绝
 * （红线10 教义，isNotFound →「内容已不存在」提示）。
 *
 * 结构：ChipRow 帖子/评论切换，**两类各自独立分页状态**（来回切换不丢已加载页）；
 * 首访本页签只加载当前类型第一页（visited 挂载门 + 类型惰性加载双层节流）。
 * 「加载更多」= page+1 追加（items.length < totalItems 时显示）。
 *
 * 删除语义：不做级联清理（与作者自删同语义——删帖后其评论按现行产品逻辑处理）；
 * PB 记录级 404 =「目标已不存在」→ 本地移除 + info toast（探针定型的拒绝语义：
 * record 级越权/不存在统一 404，非 403）。
 */
import { confirmAction } from "@/components/ui/ActionDialog";
import { PatrolControls } from "./PatrolControls";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import Button from "@/components/ui/Button";
import ChipRow from "@/components/ui/Chips";
import { EmptyState, ErrorBox, SkeletonRows } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import {
  deleteAnyComment,
  listCommentsPaged,
  listPostsPaged,
  moderatePost,
  setPostFlag,
  type AdminCommentRow,
  type AdminPostRow,
  type PostFlag,
} from "@/lib/api";
import { timeAgo } from "@/lib/utils";
import { askReason, errText, isNotFound } from "./shared";

const PER_PAGE = 20;

const KINDS = [
  { key: "posts", label: "帖子" },
  { key: "comments", label: "评论" },
];

/** 每类内容独立的分页状态（null = 尚未首次加载） */
interface PostPage { items: AdminPostRow[]; totalItems: number; page: number; loading: boolean; error: string; }
interface CommentPage { items: AdminCommentRow[]; totalItems: number; page: number; loading: boolean; error: string; }

export default function PatrolPanel() {
  const toast = useToast();
  const [kind, setKind] = useState("posts");
  const [ps, setPs] = useState<PostPage | null>(null);
  const [cs, setCs] = useState<CommentPage | null>(null);

  const loadPosts = useCallback(async (page: number) => {
    setPs((s) => ({ items: s?.items ?? [], totalItems: s?.totalItems ?? 0, page: s?.page ?? 0, loading: true, error: "" }));
    try {
      const p = await listPostsPaged(page, PER_PAGE);
      setPs((s) => ({
        items: page === 1 ? p.items : [...(s?.items ?? []), ...p.items],
        totalItems: p.totalItems,
        page: p.page,
        loading: false,
        error: "",
      }));
    } catch (err) {
      setPs((s) => ({ items: s?.items ?? [], totalItems: s?.totalItems ?? 0, page: s?.page ?? 0, loading: false, error: errText(err) }));
    }
  }, []);

  const loadComments = useCallback(async (page: number) => {
    setCs((s) => ({ items: s?.items ?? [], totalItems: s?.totalItems ?? 0, page: s?.page ?? 0, loading: true, error: "" }));
    try {
      const p = await listCommentsPaged(page, PER_PAGE);
      setCs((s) => ({
        items: page === 1 ? p.items : [...(s?.items ?? []), ...p.items],
        totalItems: p.totalItems,
        page: p.page,
        loading: false,
        error: "",
      }));
    } catch (err) {
      setCs((s) => ({ items: s?.items ?? [], totalItems: s?.totalItems ?? 0, page: s?.page ?? 0, loading: false, error: errText(err) }));
    }
  }, []);

  /* 类型惰性首载：切到某类型且从未加载过 → 拉第一页（回切不重拉，状态保留） */
  useEffect(() => {
    if (kind === "posts" && ps === null) void loadPosts(1);
  }, [kind, ps, loadPosts]);
  useEffect(() => {
    if (kind === "comments" && cs === null) void loadComments(1);
  }, [kind, cs, loadComments]);

  const removePost = (id: string) =>
    setPs((s) => (s ? { ...s, items: s.items.filter((x) => x.id !== id), totalItems: Math.max(0, s.totalItems - 1) } : s));
  const removeComment = (id: string) =>
    setCs((s) => (s ? { ...s, items: s.items.filter((x) => x.id !== id), totalItems: Math.max(0, s.totalItems - 1) } : s));

  /**
   * 帖子处置：退回草稿箱 / 移入回收站（迁移 1793132800 状态机）。
   * 两者都**不是**硬删——巡查面板里不再有"删除后不可恢复"的帖子动作，
   * 彻底删除只存在于「稿件处置」面板的回收站页签（30 天内可恢复）。
   * 成功后从巡查列表移除：本列表只收 published（admin.listPostsPaged 已带过滤）。
   */
  const onModeratePost = async (row: AdminPostRow, action: "return" | "remove") => {
    const noun = action === "return" ? "退回草稿箱" : "移入回收站";
    const reason = await askReason(noun, row.title);
    if (!reason) return;
    try {
      await moderatePost(row.id, action, reason);
      removePost(row.id);
      toast.show(
        action === "return"
          ? "已退回作者草稿箱，作者已收到通知"
          : "已移入回收站（30 天内可恢复），作者已收到通知",
        "success"
      );
    } catch (err) {
      if (isNotFound(err)) {
        removePost(row.id);
        toast.show("内容已不存在，已从列表移除", "info");
      } else {
        toast.show(`${noun}失败：${errText(err)}`, "error", () => void onModeratePost(row, action));
      }
    }
  };

  /* 批次11：置顶/加精开关（乐观更新 + 失败回滚 + toast；按钮文案 = 即将执行的动作） */
  const patchPost = (id: string, patch: Partial<AdminPostRow>) =>
    setPs((s) => (s ? { ...s, items: s.items.map((x) => (x.id === id ? { ...x, ...patch } : x)) } : s));

  const onToggleFlag = async (row: AdminPostRow, flag: PostFlag) => {
    const next = !row[flag];
    const noun = flag === "pinned" ? "置顶" : "加精";
    const action = next ? noun : `取消${noun}`;
    patchPost(row.id, { [flag]: next });
    try {
      await setPostFlag(row.id, flag, next);
      toast.show(`已${action}`, "success");
    } catch (err) {
      patchPost(row.id, { [flag]: row[flag] }); // 回滚现值
      if (isNotFound(err)) toast.show("内容已不存在，请刷新列表", "info");
      else toast.show(`${action}失败：${errText(err)}`, "error");
    }
  };

  const onDeleteComment = async (row: AdminCommentRow) => {
    if (!await confirmAction("删除评论", `确认删除 @${row.authorName || "匿名"} 的这条评论？删除后不可恢复。`)) return;
    try {
      await deleteAnyComment(row.id);
      removeComment(row.id);
      toast.show("已删除评论", "success");
    } catch (err) {
      if (isNotFound(err)) {
        removeComment(row.id);
        toast.show("内容已不存在，已从列表移除", "info");
      } else {
        toast.show(`删除失败：${errText(err)}`, "error", () => void onDeleteComment(row));
      }
    }
  };

  const s = kind === "posts" ? ps : cs;

  return (
    <div className="lm-col" style={{ gap: 12 }}>
      <PatrolControls />
      <p className="lm-meta" style={{ margin: 0 }}>
        全站线上内容按发布时间倒序巡查（不含草稿与回收站）。帖子处置<b>均可逆</b>：退回 = 回作者草稿箱、
        移除 = 进回收站（30 天内可恢复），两者都要填原因；评论删除仍是最终操作，请谨慎。
      </p>
      <ChipRow items={KINDS} activeKey={kind} onChange={setKind} ariaLabel="巡查内容类型" />

      {s === null || (s.loading && s.items.length === 0) ? (
        <SkeletonRows count={5} />
      ) : s.error && s.items.length === 0 ? (
        <ErrorBox
          title={kind === "posts" ? "帖子列表加载失败" : "评论列表加载失败"}
          desc={s.error}
          onRetry={() => void (kind === "posts" ? loadPosts(1) : loadComments(1))}
        />
      ) : s.items.length === 0 ? (
        <EmptyState text={kind === "posts" ? "全站还没有帖子" : "全站还没有评论"} />
      ) : (
        <>
          <ul className="lm-col" style={{ gap: 10, listStyle: "none", margin: 0, padding: 0 }}>
            {kind === "posts"
              ? (ps?.items ?? []).map((row) => (
                  <li key={row.id} className="lm-card lm-card--pad lm-col" style={{ gap: 6 }}>
                    <div className="lm-row lm-row--between" style={{ gap: 8 }}>
                      <span className="lm-row" style={{ gap: 6, minWidth: 0, alignItems: "center" }}>
                        {/* 批次11：现值徽章（[顶][精] 与论坛列表 PostItem 同款语义色） */}
                        {row.pinned ? <span className="lm-badge lm-badge--danger" style={{ flex: "none" }}>顶</span> : null}
                        {row.essence ? <span className="lm-badge lm-badge--warning" style={{ flex: "none" }}>精</span> : null}
                        <b className="lm-ellipsis-1" style={{ fontSize: 14, minWidth: 0 }}>{row.title}</b>
                      </span>
                      {/* 迁移 1793132800：巡查面板不再有硬删——退回=回作者草稿箱，
                          移除=进回收站（30 天可恢复）。彻底删除只在「稿件处置」面板里 */}
                      <span className="lm-row" style={{ gap: 6, flex: "none", alignItems: "center" }}>
                        <Button
                          size="sm"
                          variant="soft"
                          title="退回作者草稿箱：作者可修改后重新发布（需管理员复审）"
                          onClick={() => void onModeratePost(row, "return")}
                        >
                          退回
                        </Button>
                        <Button
                          size="sm"
                          variant="danger"
                          title="移入回收站：30 天内可恢复，到期自动彻底删除"
                          onClick={() => void onModeratePost(row, "remove")}
                        >
                          移除
                        </Button>
                      </span>
                    </div>
                    <div className="lm-row lm-row--between" style={{ gap: 8, alignItems: "center" }}>
                      <span className="lm-meta lm-ellipsis-1" style={{ minWidth: 0 }}>
                        {row.board ? `${row.board} · ` : ""}
                        {row.authorName || "匿名"} · {timeAgo(row.created)}
                      </span>
                      <span className="lm-row" style={{ gap: 6, flex: "none", alignItems: "center" }}>
                        {/* 批次11：置顶/加精开关（按钮文案 = 即将执行的动作） */}
                        <button
                          type="button"
                          className="lm-btn lm-btn--soft lm-btn--sm"
                          onClick={() => void onToggleFlag(row, "pinned")}
                        >
                          {row.pinned ? "取消置顶" : "置顶"}
                        </button>
                        <button
                          type="button"
                          className="lm-btn lm-btn--soft lm-btn--sm"
                          onClick={() => void onToggleFlag(row, "essence")}
                        >
                          {row.essence ? "取消加精" : "加精"}
                        </button>
                        {row.legacyId ? (
                          <Link
                            href={`/posts/${row.legacyId}`}
                            className="lm-btn lm-btn--soft lm-btn--sm"
                          >
                            查看
                          </Link>
                        ) : null}
                      </span>
                    </div>
                  </li>
                ))
              : (cs?.items ?? []).map((row) => (
                  <li key={row.id} className="lm-card lm-card--pad lm-col" style={{ gap: 6 }}>
                    <div className="lm-row lm-row--between" style={{ gap: 8 }}>
                      <span className="lm-admin-clamp2" style={{ fontSize: 14, minWidth: 0 }}>
                        {row.text || "（空评论）"}
                      </span>
                      <Button size="sm" variant="danger" style={{ flex: "none" }} onClick={() => void onDeleteComment(row)}>
                        删除
                      </Button>
                    </div>
                    <div className="lm-row lm-row--between" style={{ gap: 8, alignItems: "center" }}>
                      <span className="lm-meta lm-ellipsis-1" style={{ minWidth: 0 }}>
                        {row.authorName || "匿名"} · {timeAgo(row.created)}
                      </span>
                      {row.postId ? (
                        <Link
                          href={`/posts/${row.postId}`}
                          className="lm-btn lm-btn--soft lm-btn--sm"
                          style={{ flex: "none" }}
                        >
                          查看所在帖
                        </Link>
                      ) : null}
                    </div>
                  </li>
                ))}
          </ul>

          {/* 加载更多（真分页追加；失败重试重新请求失败的下一页） */}
          {s.error && s.items.length > 0 ? (
            <ErrorBox
              title="加载更多失败"
              desc={s.error}
              onRetry={() => void (kind === "posts" ? loadPosts((ps?.page ?? 0) + 1) : loadComments((cs?.page ?? 0) + 1))}
            />
          ) : s.items.length < s.totalItems ? (
            <Button
              variant="soft"
              block
              loading={s.loading}
              onClick={() => void (kind === "posts" ? loadPosts((ps?.page ?? 0) + 1) : loadComments((cs?.page ?? 0) + 1))}
            >
              加载更多（已显示 {s.items.length} / {s.totalItems} 条）
            </Button>
          ) : (
            <p className="lm-meta" style={{ margin: 0, textAlign: "center" }}>
              已全部加载（共 {s.totalItems} 条）
            </p>
          )}
        </>
      )}
    </div>
  );
}
