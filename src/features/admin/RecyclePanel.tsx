"use client";

/**
 * 稿件处置面板（迁移 1793132800 帖子状态机的管理员侧）—— 两条队列一个页签：
 *   - **回收站**（status=removed）：巡查/举报处置移进来的帖子，按 removedAt 升序
 *     （最早到期的排最前）。可**恢复**（回 published，评论点赞原样回来）或
 *     **彻底删除**（不可逆）。30 天到期由服务端 lifecycle.pb.js 的 cron 自动硬删，
 *     本面板的倒计时只是让人在到期前看得见。
 *   - **待审稿件**（status=pending）：作者把被退回的草稿重新发布后进这里，按 updated
 *     升序（先提交先审）。可**放行**（回 published）或**再退回**（回 draft，原因必填）。
 *
 * 为什么和巡查面板分开：巡查面对的是**线上可见**内容（只有 published），这里面对的是
 * **已下线**内容，两者的处置动作与可逆性完全不同，混在一个列表里迟早误点。
 *
 * 结构照 PatrolPanel：ChipRow 切队列 + 每队列独立分页状态（回切不重拉）+ 乐观移除 +
 * isNotFound 当"内容已不存在"优雅处理（404 语义见 shared.ts）+ 真分页「加载更多」。
 */
import { confirmAction } from "@/components/ui/ActionDialog";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import Button from "@/components/ui/Button";
import ChipRow from "@/components/ui/Chips";
import { EmptyState, ErrorBox, SkeletonRows } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import {
  listPostsByStatusPaged,
  moderatePost,
  purgePost,
  type AdminPostRow,
} from "@/lib/api";
import { recycleRetentionDays } from "@/lib/config";
import { timeAgo } from "@/lib/utils";
import { askReason, errText, isNotFound } from "./shared";

const PER_PAGE = 20;
const DAY_MS = 86_400_000;

const QUEUES = [
  { key: "removed", label: "回收站" },
  { key: "pending", label: "待审稿件" },
];

type QueueKey = "removed" | "pending";

/** 每队列独立的分页状态（null = 尚未首次加载，与 PatrolPanel 同款惰性语义） */
interface QueuePage {
  items: AdminPostRow[];
  totalItems: number;
  page: number;
  loading: boolean;
  error: string;
}

/**
 * 回收站剩余天数（removedAt + 保留期 − 现在，向上取整，下限 0）。
 * 返回 null = removedAt 缺失或解析不出——UI 显示「未记时」而不是瞎猜一个天数：
 * 服务端 cron 对这种行是**跳过不删**的（宁可留着等人工看，不可误删），
 * 界面若显示"剩 0 天"会让人以为它马上要消失。
 */
function daysLeft(removedAt?: string): number | null {
  if (!removedAt) return null;
  const t = new Date(removedAt).getTime();
  if (Number.isNaN(t)) return null;
  return Math.max(0, Math.ceil((t + recycleRetentionDays * DAY_MS - Date.now()) / DAY_MS));
}

export default function RecyclePanel() {
  const toast = useToast();
  const [queue, setQueue] = useState<QueueKey>("removed");
  const [removed, setRemoved] = useState<QueuePage | null>(null);
  const [pending, setPending] = useState<QueuePage | null>(null);

  const load = useCallback(async (q: QueueKey, page: number) => {
    const apply = q === "removed" ? setRemoved : setPending;
    apply((s) => ({
      items: s?.items ?? [],
      totalItems: s?.totalItems ?? 0,
      page: s?.page ?? 0,
      loading: true,
      error: "",
    }));
    try {
      const p = await listPostsByStatusPaged(q, page, PER_PAGE);
      apply((s) => ({
        items: page === 1 ? p.items : [...(s?.items ?? []), ...p.items],
        totalItems: p.totalItems,
        page: p.page,
        loading: false,
        error: "",
      }));
    } catch (err) {
      apply((s) => ({
        items: s?.items ?? [],
        totalItems: s?.totalItems ?? 0,
        page: s?.page ?? 0,
        loading: false,
        error: errText(err),
      }));
    }
  }, []);

  /* 队列惰性首载：切到某队列且从未加载过 → 拉第一页（回切不重拉，状态保留） */
  useEffect(() => {
    if (queue === "removed" && removed === null) void load("removed", 1);
  }, [queue, removed, load]);
  useEffect(() => {
    if (queue === "pending" && pending === null) void load("pending", 1);
  }, [queue, pending, load]);

  const drop = (q: QueueKey, id: string) => {
    const apply = q === "removed" ? setRemoved : setPending;
    apply((s) =>
      s
        ? { ...s, items: s.items.filter((x) => x.id !== id), totalItems: Math.max(0, s.totalItems - 1) }
        : s
    );
  };

  /** 状态转移（恢复 / 放行 / 再退回）；成功后离开当前队列 */
  const onAct = async (row: AdminPostRow, action: "restore" | "approve" | "return") => {
    const q = queue;
    let reason: string | undefined;
    if (action === "return") {
      const asked = await askReason("再退回草稿箱", row.title);
      if (!asked) return;
      reason = asked;
    }
    const noun = action === "restore" ? "恢复" : action === "approve" ? "放行" : "再退回";
    try {
      await moderatePost(row.id, action, reason);
      drop(q, row.id);
      toast.show(
        action === "restore"
          ? "已恢复为公开可见（评论与点赞原样回来）"
          : action === "approve"
            ? "已放行，稿件重新公开"
            : "已退回作者草稿箱，作者已收到通知",
        "success"
      );
    } catch (err) {
      if (isNotFound(err)) {
        drop(q, row.id);
        toast.show("内容已不存在，已从列表移除", "info");
      } else {
        toast.show(`${noun}失败：${errText(err)}`, "error", () => void onAct(row, action));
      }
    }
  };

  /** 彻底删除：唯一的不可逆动作，故二次确认文案把"不可恢复"说满 */
  const onPurge = async (row: AdminPostRow) => {
    if (
      !await confirmAction("彻底删除",
        `确认彻底删除「${row.title}」？\n\n此操作不可恢复，帖子及其回收站记录会立即消失（评论不级联，与作者自删同语义）。`
      )
    )
      return;
    try {
      await purgePost(row.id);
      drop("removed", row.id);
      toast.show("已彻底删除", "success");
    } catch (err) {
      if (isNotFound(err)) {
        drop("removed", row.id);
        toast.show("内容已不存在，已从列表移除", "info");
      } else {
        toast.show(`删除失败：${errText(err)}`, "error", () => void onPurge(row));
      }
    }
  };

  const s = queue === "removed" ? removed : pending;

  return (
    <div className="lm-col" style={{ gap: 12 }}>
      <p className="lm-meta" style={{ margin: 0 }}>
        {queue === "removed"
          ? `回收站保留 ${recycleRetentionDays} 天，到期由服务端自动彻底删除；期间恢复即回到公开可见，评论与点赞原样保留。`
          : "作者把被退回的草稿重新发布后进这里，放行才重新公开；先提交的排在前面。"}
      </p>
      <ChipRow
        items={QUEUES}
        activeKey={queue}
        onChange={(k) => setQueue(k as QueueKey)}
        ariaLabel="稿件处置队列"
      />

      {s === null || (s.loading && s.items.length === 0) ? (
        <SkeletonRows count={5} />
      ) : s.error && s.items.length === 0 ? (
        <ErrorBox
          title={queue === "removed" ? "回收站加载失败" : "待审稿件加载失败"}
          desc={s.error}
          onRetry={() => void load(queue, 1)}
        />
      ) : s.items.length === 0 ? (
        <EmptyState text={queue === "removed" ? "回收站是空的" : "没有待审稿件"} />
      ) : (
        <>
          <ul className="lm-col" style={{ gap: 10, listStyle: "none", margin: 0, padding: 0 }}>
            {s.items.map((row) => {
              const left = daysLeft(row.removedAt);
              return (
                <li key={row.id} className="lm-card lm-card--pad lm-col" style={{ gap: 6 }}>
                  <div className="lm-row lm-row--between" style={{ gap: 8 }}>
                    <b className="lm-ellipsis-1" style={{ fontSize: 14, minWidth: 0 }}>
                      {row.title}
                    </b>
                    <span className="lm-row" style={{ gap: 6, flex: "none", alignItems: "center" }}>
                      {queue === "removed" ? (
                        <>
                          <Button size="sm" variant="soft" onClick={() => void onAct(row, "restore")}>
                            恢复
                          </Button>
                          <Button size="sm" variant="danger" onClick={() => void onPurge(row)}>
                            彻底删除
                          </Button>
                        </>
                      ) : (
                        <>
                          <Button size="sm" variant="soft" onClick={() => void onAct(row, "return")}>
                            再退回
                          </Button>
                          <Button size="sm" variant="primary" onClick={() => void onAct(row, "approve")}>
                            放行
                          </Button>
                        </>
                      )}
                    </span>
                  </div>
                  <div className="lm-row lm-row--between" style={{ gap: 8, alignItems: "center" }}>
                    <span className="lm-meta lm-ellipsis-1" style={{ minWidth: 0 }}>
                      {row.board ? `${row.board} · ` : ""}
                      {row.authorName || "匿名"} ·{" "}
                      {queue === "removed"
                        ? `移除于 ${timeAgo(row.removedAt)}`
                        : `提交于 ${timeAgo(row.updated)}`}
                      {queue === "removed" ? (
                        left === null ? (
                          <b> · 未记时（不会自动删除）</b>
                        ) : (
                          <b> · 剩 {left} 天</b>
                        )
                      ) : null}
                    </span>
                    {row.legacyId ? (
                      <Link
                        href={`/posts/${row.legacyId}`}
                        className="lm-btn lm-btn--soft lm-btn--sm"
                        style={{ flex: "none" }}
                      >
                        查看
                      </Link>
                    ) : null}
                  </div>
                  {row.modNote ? (
                    <p className="lm-meta" style={{ margin: 0 }}>
                      处置原因：{row.modNote}
                    </p>
                  ) : null}
                </li>
              );
            })}
          </ul>

          {/* 加载更多（真分页追加；失败重试重新请求失败的下一页） */}
          {s.error && s.items.length > 0 ? (
            <ErrorBox
              title="加载更多失败"
              desc={s.error}
              onRetry={() => void load(queue, (s.page ?? 0) + 1)}
            />
          ) : s.items.length < s.totalItems ? (
            <Button variant="soft" block loading={s.loading} onClick={() => void load(queue, s.page + 1)}>
              加载更多（{s.items.length}/{s.totalItems}）
            </Button>
          ) : null}
        </>
      )}
    </div>
  );
}
