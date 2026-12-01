"use client";

/**
 * 概览面板（批次7）：全站统计卡 ×4 + 近 14 天新增帖子 CSS 柱形图。
 *
 * 取数：getAdminStats（4 路 count-only 并行）+ getPostTrend(14)（14 路 count-only
 * 并行）——挂载时取一次 + 右上角手动刷新，**无轮询**（管理面板无需实时，省 18 路
 * 全表扫；posts.created 无索引，量级大了先降级 7 天再补索引，见计划风险#6）。
 *
 * 柱形图无障碍（「视觉+文字并行」先例）：每柱 role=progressbar +
 * aria-valuenow，且柱顶**明写数值**（不只靠柱高/颜色表达）；max=0 时不画图，
 * 改文字图注「暂无新增」。
 */
import { useCallback, useEffect, useState } from "react";
import Button from "@/components/ui/Button";
import { IconFlag, IconMegaphone, IconSearch, IconShield, IconUsers } from "@/components/ui/Icons";
import { ErrorBox, SkeletonRows } from "@/components/ui/States";
import { getAdminStats, getPostTrend, type AdminStats, type TrendPoint } from "@/lib/api";
import { errText } from "./shared";

/** 统计卡定义（键序 = 展示序；待处理举报居末以便高亮收尾） */
const CARDS: { key: keyof AdminStats; label: string }[] = [
  { key: "users", label: "注册用户" },
  { key: "posts", label: "帖子总数" },
  { key: "comments", label: "评论总数" },
  { key: "pendingReports", label: "待处理举报" },
];

export default function OverviewPanel({ onTask }: { onTask: (key: string) => void }) {
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [trend, setTrend] = useState<TrendPoint[] | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [s, t] = await Promise.all([getAdminStats(), getPostTrend(14)]);
      setStats(s);
      setTrend(t);
    } catch (err) {
      setError(errText(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  if (loading && !stats) return <SkeletonRows count={3} />;
  if (error && !stats) {
    return <ErrorBox title="统计数据加载失败" desc={error} onRetry={() => void load()} />;
  }

  const max = Math.max(0, ...(trend ?? []).map((t) => t.count));

  return (
    <div className="lm-col" style={{ gap: 16 }}>
      <section className="lm-v31-admin-home" aria-label="待办事项">
        <div className="lm-v31-admin-home__metrics">
          {([
            ["待处理举报", stats?.pendingReports],
            ["待审稿件", stats?.pendingReview],
            ["今日已处置", stats?.resolvedToday],
          ] as const).map(([label, value]) => <div key={label}><b>{value ?? "—"}</b><span>{label}</span></div>)}
        </div>
        <h2 className="lm-section-title">待办事项</h2>
        {([
          ["reports", "举报审核", `${stats?.pendingReports ?? "—"} 条待处理`, IconFlag],
          ["patrol", "内容巡查", "检查社区内容", IconSearch],
          ["users", "用户管理", "账号、认证与封禁", IconUsers],
          ["announcements", "公告管理", "管理官方公告", IconMegaphone],
          ["words", "敏感词管理", "治理规则", IconShield],
        ] as const).map(([key, title, subtitle, Icon]) => (
          <button type="button" key={key} className="lm-list-item" onClick={() => onTask(key)}>
            <span className="lm-list-item__icon" aria-hidden><Icon size={18} /></span>
            <span className="lm-list-item__main"><strong>{title}</strong><span className="lm-meta">{subtitle}</span></span>
            <span aria-hidden>›</span>
          </button>
        ))}
      </section>
      <div className="lm-row lm-row--between" style={{ gap: 8 }}>
        <h2 className="lm-section-title" style={{ margin: 0 }}>全站概览</h2>
        <Button size="sm" variant="soft" loading={loading} onClick={() => void load()}>
          刷新数据
        </Button>
      </div>

      {/* 统计卡 ×4：待处理举报 > 0 时数字变警示色**且**文字标注（不只靠颜色） */}
      <div className="lm-admin-grid" role="group" aria-label="全站统计">
        {CARDS.map((c) => {
          const v = stats?.[c.key] ?? 0;
          const warn = c.key === "pendingReports" && v > 0;
          return (
            <div key={c.key} className="lm-card lm-admin-stat">
              <b className={warn ? "lm-admin-stat__num lm-admin-stat__num--warn" : "lm-admin-stat__num"}>
                {v.toLocaleString("zh-CN")}
              </b>
              <span className="lm-meta">{warn ? `${c.label}（需尽快处理）` : c.label}</span>
            </div>
          );
        })}
      </div>

      {/* 近 14 天新增帖子趋势（CSS 自绘，无图表库） */}
      <section className="lm-card lm-col" style={{ gap: 10, padding: 14 }}>
        <h3 className="lm-section-title" style={{ margin: 0 }}>近 14 天新增帖子</h3>
        {!trend ? (
          <SkeletonRows count={1} />
        ) : max === 0 ? (
          <p className="lm-meta" style={{ margin: 0 }}>近 14 天暂无新增帖子。</p>
        ) : (
          <ol className="lm-admin-trend" aria-label="近 14 天每日新增帖子数">
            {trend.map((t) => (
              <li
                key={t.day}
                className="lm-admin-trend__col"
                role="progressbar"
                aria-label={`${t.day} 新增 ${t.count} 帖`}
                aria-valuenow={t.count}
                aria-valuemin={0}
                aria-valuemax={max}
              >
                <span className="lm-admin-trend__num">{t.count}</span>
                <span className="lm-admin-trend__track" aria-hidden>
                  <span
                    className="lm-admin-trend__bar"
                    style={{
                      height:
                        t.count > 0
                          ? `max(3px, ${Math.round((t.count / max) * 100)}%)`
                          : "0%",
                    }}
                  />
                </span>
                <span className="lm-admin-trend__day">{t.day}</span>
              </li>
            ))}
          </ol>
        )}
        <p className="lm-meta" style={{ margin: 0 }}>
          数字为当日新增帖数（按 UTC 日界统计）；柱高按本期最大值归一，仅作视觉参考。
        </p>
      </section>
    </div>
  );
}
