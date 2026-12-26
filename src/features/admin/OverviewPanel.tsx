"use client";

/**
 * 概览面板（批次7）：全站统计卡 ×4 + 近 14 天新增帖子 CSS 柱形图。
 *
 * 取数：总量和社区聚合分别读取，趋势由服务端按日分组，失败保留上一次快照。
 *
 * 柱形图无障碍（「视觉+文字并行」先例）：每柱 role=progressbar +
 * aria-valuenow，且柱顶**明写数值**（不只靠柱高/颜色表达）；max=0 时不画图，
 * 改文字图注「暂无新增」。
 */
import { useCallback, useEffect, useState } from "react";
import Button from "@/components/ui/Button";
import { ErrorBox, SkeletonRows } from "@/components/ui/States";
import { getCommunityData } from "@/lib/api/admin/community";
import { getAdminStats, type AdminStats } from "@/lib/api";
import { errText } from "./shared";

/** 统计卡定义（键序 = 展示序；待处理举报居末以便高亮收尾） */
const CARDS: { key: keyof AdminStats; label: string }[] = [
  { key: "users", label: "账号总数（含示例）" },
  { key: "posts", label: "帖子总数" },
  { key: "comments", label: "评论总数" },
  { key: "pendingReports", label: "待处理举报" },
];

export default function OverviewPanel() {
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [community, setCommunity] = useState<Awaited<ReturnType<typeof getCommunityData>>>();
  const [authors, setAuthors] = useState(false);
  const showLatest = useCallback((node: HTMLOListElement | null) => {
    if (node) node.scrollLeft = node.scrollWidth;
  }, []);
  const trend = community?.trend.map(day => ({ ...day, count: authors ? day.authors : day.count }));
  const unit = authors ? "发布作者" : "公开笔记";
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [totals, detail] = await Promise.allSettled([getAdminStats(), getCommunityData()]);
      if (totals.status === "fulfilled") setStats(totals.value);
      if (detail.status === "fulfilled") setCommunity(detail.value);
      if (totals.status === "rejected" || detail.status === "rejected") setError("部分统计未能刷新，请检查服务后重试");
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
      <div className="lm-row lm-row--between" style={{ gap: 8 }}>
        <h2 className="lm-section-title" style={{ margin: 0 }}>全站概览</h2>
        <Button size="sm" variant="soft" loading={loading} onClick={() => void load()}>
          刷新数据
        </Button>
      </div>

      {error && <p role="alert">{error}，已保留上次读取的数据。</p>}
      {community && <section className="lm-card lm-card--pad lm-flow-tools">
        <h3 className="lm-section-title">社区运行概况</h3>
        <p>近 7 天新增公开笔记 {community.latest} 篇 · 前 7 天 {community.previous} 篇</p>
        <p>今日举报 {community.reports} 条 · 触发限频 {community.blocked} 次</p>
        <p>推送设备 {community.subscriptions} 台 · 待投递 {community.queued} 台 · 重试耗尽 {community.failures} 台</p>
        {community.groups && <p>已核普通账号 {community.groups.find(g=>g.category==="member")?.accounts??0} 个 · 公开帖 {community.groups.find(g=>g.category==="member")?.posts??0} 篇 · 示例账号 {community.groups.find(g=>g.category==="sample")?.accounts??0} 个 · 测试账号 {community.groups.find(g=>g.category==="test")?.accounts??0} 个 · 待核 {community.groups.find(g=>g.category==="unknown")?.accounts??0} 个</p>}
        <span className="lm-meta">趋势排除已确认的示例、测试账号，仍包含官方与待核账号。总量卡包含所有类别。按 UTC 自然日统计，含今天。限频仅统计创建笔记、评论和私信时的拦截。推送数为当前设备状态。</span>
      </section>}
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
        <h3 className="lm-section-title">近 14 天发布趋势</h3>
        <div className="lm-flow-row">
          <button aria-pressed={!authors} onClick={() => setAuthors(false)}>公开笔记</button>
          <button aria-pressed={authors} onClick={() => setAuthors(true)}>发布作者</button>
        </div>
        {!trend ? (
          <p className="lm-meta">暂时无法读取趋势。</p>
        ) : max === 0 ? (
          <p className="lm-meta" style={{ margin: 0 }}>近 14 天暂无公开作品。</p>
        ) : (
          <ol ref={showLatest} className="lm-admin-trend" aria-label={"近 14 天每日" + unit}>
            {trend.map((t) => (
              <li
                key={t.day}
                className="lm-admin-trend__col"
                role="progressbar"
                aria-label={`${t.day} ${unit} ${t.count}`}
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
          仅统计仍公开的非推广笔记，作者按日去重。
        </p>
      </section>
    </div>
  );
}
