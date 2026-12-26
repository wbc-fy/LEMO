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
import { formatMetric } from "./adminHomeModel";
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
      if (totals.status === "rejected" || detail.status === "rejected") setError("部分统计刷新失败");
    } catch (err) {
      setError(errText(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  if (loading && !stats && !community) return <SkeletonRows count={3} />;
  if (error && !stats && !community) {
    return <ErrorBox title="统计数据加载失败" desc={error} onRetry={() => void load()} />;
  }

  const max = Math.max(0, ...(trend ?? []).map((t) => t.count));

  return (
    <div className="lm-admin-overview">
      <div className="lm-admin-heading">
        <h2>全站统计</h2>
        <Button size="sm" variant="soft" loading={loading} onClick={() => void load()}>
          刷新数据
        </Button>
      </div>

      {error && <p className="lm-admin-caption" role="alert">{error}，可能显示上次数据。</p>}
      <div className="lm-admin-grid" role="group" aria-label="全站统计">
        {CARDS.map((c) => {
          const v = stats?.[c.key];
          const warn = c.key === "pendingReports" && !!v && v > 0;
          return (
            <div key={c.key} className="lm-card lm-admin-stat">
              <b className={warn ? "lm-admin-stat__num lm-admin-stat__num--warn" : "lm-admin-stat__num"}>
                {formatMetric(v)}
              </b>
              <span className="lm-meta">{c.label}</span>
            </div>
          );
        })}
      </div>

      {/* 近 14 天新增帖子趋势（CSS 自绘，无图表库） */}
      <section className="lm-admin-block">
        <div className="lm-admin-heading">
          <h3>近 14 天趋势</h3>
          <div className="lm-admin-trend-switch" role="group" aria-label="趋势指标">
            <button aria-pressed={!authors} onClick={() => setAuthors(false)}>公开笔记</button>
            <button aria-pressed={authors} onClick={() => setAuthors(true)}>发布作者</button>
          </div>
        </div>
        {!trend ? (
          <p className="lm-meta">暂时无法读取趋势。</p>
        ) : max === 0 ? (
          <p className="lm-admin-caption">近 14 天暂无公开作品。</p>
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
        <p className="lm-admin-caption">
          UTC 日统计，含今天。剔除推广及已知示例、测试账号。{authors && "作者按日去重。"}
        </p>
      </section>
      {community && (
        <div className="lm-admin-readouts">
          <Readout title="社区动态" rows={[
            ["近 7 天公开笔记", community.latest], ["前 7 天公开笔记", community.previous],
            ["今日举报", community.reports], ["今日限频拦截", community.blocked],
          ]} note="限频仅计发布笔记、评论和私信。"/>
          <Readout title="推送设备" rows={[
            ["订阅设备", community.subscriptions], ["待投递", community.queued], ["重试耗尽", community.failures],
          ]}/>
          {community.groups && (
            <Readout title="账号分布" rows={[
              ["已核普通账号", community.groups.find(g => g.category === "member")?.accounts],
              ["普通账号公开帖", community.groups.find(g => g.category === "member")?.posts],
              ["示例账号", community.groups.find(g => g.category === "sample")?.accounts],
              ["测试账号", community.groups.find(g => g.category === "test")?.accounts],
              ["待核账号", community.groups.find(g => g.category === "unknown")?.accounts],
            ]} />
          )}
        </div>
      )}
    </div>
  );
}

function Readout({ title, rows, note }: { title: string; rows: [string, number | undefined][]; note?: string }) {
  return (
    <section className="lm-admin-block">
      <h3>{title}</h3>
      <dl>
        {rows.map(([label, value]) => (
          <div key={label}><dt>{label}</dt><dd>{formatMetric(value)}</dd></div>
        ))}
      </dl>
      {note && <p className="lm-admin-caption">{note}</p>}
    </section>
  );
}
