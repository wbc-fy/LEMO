"use client";

/**
 * 我的举报记录（路由 /me/reports，批次6③）
 * 当前登录身份提交过的举报列表 —— reports 集合 listRule reporterId=@request.auth.id
 * （服务端只放行本人行），-created 新在前。
 * 处置状态（待处理/已处置/未成立）由超管在 PocketBase /_/ 后台流转，本页只读展示；
 * 每行可跳转举报现场（postId 存父帖 legacyId，帖子/评论举报都可直达详情页）。
 * 离线/未登录/查询失败 → 空列表（getMyReports 内部兜底不抛），页面按空态渲染。
 */
import { useEffect, useState } from "react";
import Link from "next/link";
import TopBar from "@/components/ui/TopBar";
import { EmptyState, SkeletonRows } from "@/components/ui/States";
import { IconChevronRight, IconFlag } from "@/components/ui/Icons";
import LoginPrompt from "@/features/auth/LoginPrompt";
import { useAuth } from "@/features/auth/useAuth";
import { getMyReports } from "@/lib/api";
import { reportReasonLabel, reportStatusMeta } from "@/lib/config";
import type { ReportRecord } from "@/lib/types";
import { timeAgo } from "@/lib/utils";

export default function MyReportsPage() {
  const { user, loggedOut, ready } = useAuth();
  const [reports, setReports] = useState<ReportRecord[] | null>(null);
  const myId = user?.id ?? null;

  /* 身份就绪后拉取；authStore 变化（登录/登出）→ myId 变化 → 自动重取
   *（me/posts 同款约定） */
  useEffect(() => {
    if (!myId) {
      setReports(null);
      return;
    }
    let alive = true;
    getMyReports()
      .then((list) => {
        if (alive) setReports(list);
      })
      .catch(() => {
        if (alive) setReports([]); // 兜底不炸页（getMyReports 本身已 catch，双保险）
      });
    return () => {
      alive = false;
    };
  }, [myId]);

  return (
    <>
      <TopBar title="举报记录" showBack backHref="/me" />
      <div className="lm-page lm-col" style={{ gap: 16, maxWidth: 720 }}>
        <p className="lm-meta">
          你提交的内容举报会进入平台核查流程；处理结果（待处理 / 已处置 / 未成立）会更新在下方列表中。
        </p>

        {loggedOut ? (
          <LoginPrompt title="登录后查看「举报记录」" />
        ) : !ready || !reports ? (
          <SkeletonRows count={3} />
        ) : reports.length === 0 ? (
          <EmptyState
            icon={<IconFlag size={40} strokeWidth={1.5} />}
            text="还没有提交过举报"
          />
        ) : (
          <section className="lm-col" style={{ gap: 8 }}>
            <div className="lm-panel">
              {reports.map((r, i) => {
                const status = reportStatusMeta[r.status] ?? reportStatusMeta.pending;
                return (
                  <div key={r.id}>
                    {i > 0 ? <div className="lm-panel__divider" /> : null}
                    <Link
                      href={`/posts/${r.postId}`}
                      className="lm-list-item"
                      aria-label={`查看举报现场（${r.targetKind === "post" ? "帖子" : "评论"}）`}
                    >
                      <span className="lm-list-item__icon" aria-hidden>
                        <IconFlag size={19} strokeWidth={1.7} />
                      </span>
                      <span className="lm-list-item__main">
                        <span className="lm-row" style={{ gap: 6, flexWrap: "wrap" }}>
                          <b style={{ fontSize: 14 }}>
                            {r.targetKind === "post" ? "举报帖子" : "举报评论"}
                            ：{reportReasonLabel(r.reason)}
                          </b>
                          {/* 处置状态徽章（不只靠颜色，均带文字标签，§04） */}
                          <span className={`lm-badge lm-badge--${status.tone}`}>{status.label}</span>
                        </span>
                        <span className="lm-meta lm-ellipsis-1" style={{ display: "block", fontSize: 12 }}>
                          {r.created ? `${timeAgo(r.created)} · ` : ""}
                          {r.detail?.trim() ? r.detail.trim() : "未填写补充说明"}
                        </span>
                      </span>
                      <span className="lm-list-item__arrow" aria-hidden style={{ display: "inline-flex" }}>
                        <IconChevronRight size={15} strokeWidth={2} />
                      </span>
                    </Link>
                  </div>
                );
              })}
            </div>
          </section>
        )}
      </div>
    </>
  );
}
