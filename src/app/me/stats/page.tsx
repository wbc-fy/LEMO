"use client";

import ChoiceMenu from "@/components/ui/ChoiceMenu";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import Button from "@/components/ui/Button";
import Cover from "@/components/ui/Cover";
import TopBar from "@/components/ui/TopBar";
import { EmptyState } from "@/components/ui/States";
import { modPartCover } from "@/features/modparts/ModPartCard";
import { buildTrendLine } from "@/features/modparts/creatorTrendLine";
import {
  fetchModStats, loadMyModParts, loadMyUploadJobs,
  type ModEventKind, type ModJobBrief, type ModStatsPartRow, type ModStatsSummary,
} from "@/lib/api/modparts";
import { featureFlags, modPartLicenseMeta } from "@/lib/config";
import { persistedUserId, pb } from "@/lib/pocketbase";
import type { ModPart } from "@/lib/types";

const ranges = [
  { key: "7", label: "近 7 天" },
  { key: "30", label: "近 30 天" },
  { key: "all", label: "全部" },
] as const;
type Range = typeof ranges[number]["key"];
type Measure = "total" | "persons";
type ChartStyle = "line" | "bar";

const metrics: { key: ModEventKind; label: string }[] = [
  { key: "jump", label: "店铺跳转" },
  { key: "experience_open", label: "打开 3D 体验" },
  { key: "experience", label: "完成 3D 体验" },
  { key: "download", label: "文件下载点击" },
];

const count = new Intl.NumberFormat("zh-CN");

function getRange(range: Range) {
  const now = Date.now();
  const to = new Date(now).toISOString().slice(0, 10);
  const from = range === "all" ? "" : new Date(now - (Number(range) - 1) * 86_400_000).toISOString().slice(0, 10);
  return { from, to };
}

type Report = {
  summary: ModStatsSummary;
  works: ModPart[];
  jobs: ModJobBrief[] | null;
};
type RequestResult = { key: string; report: Report | null };
const zeroStats: ModStatsPartRow = {
  partId: "", title: "", jumpPersons: 0, jumpTotal: 0, dlPersons: 0, dlTotal: 0, expOpenPersons: 0, expDonePersons: 0,
};

export default function MyStatsPage() {
  const [uid, setUid] = useState<string | null>(null);
  const [loggedIn, setLoggedIn] = useState<boolean | null>(null);
  const [range, setRange] = useState<Range>("7");
  const [kind, setKind] = useState<ModEventKind>("jump");
  const [measure, setMeasure] = useState<Measure>("total");
  const [chartStyle, setChartStyle] = useState<ChartStyle>("line");
  const [result, setResult] = useState<RequestResult | null>(null);
  const [attempt, setAttempt] = useState(0);
  /* 身份进请求键：换号/登出后旧账号的在途结果与旧报告都必须失效（缓存隔离） */
  const requestKey = (uid ?? "") + ":" + range + ":" + attempt;

  useEffect(() => {
    let active = true;
    const read = () => {
      if (!active) return;
      const next = persistedUserId();
      setUid(next);
      setLoggedIn(next !== null);
      setResult(null);
    };
    read();
    let unsub: (() => void) | undefined;
    try {
      unsub = pb().authStore.onChange(read);
    } catch {
      /* pb 不可用时忽略订阅（read 已跑一次） */
    }
    return () => {
      active = false;
      if (unsub) unsub();
    };
  }, []);

  useEffect(() => {
    if (!uid) return;
    let live = true;
    const owner = uid;
    const dates = getRange(range);
    void Promise.all([fetchModStats(dates), loadMyModParts({ all: true }), loadMyUploadJobs()]).then(([summary, works, jobs]) => {
      /* 在途期间已换号/登出：丢弃上一账号的结果 */
      if (!live || persistedUserId() !== owner) return;
      setResult({ key: requestKey, report: summary && works.data ? { summary, works: works.data, jobs } : null });
    });
    return () => { live = false; };
  }, [uid, range, requestKey]);

  const current = result?.key === requestKey ? result : null;
  const loading = loggedIn === null || (loggedIn && !current);
  return (
    <>
      <TopBar title="创作数据" showBack backHref="/me" />
      <div className="lm-page lm-creator-stats" aria-busy={loading}>
        {loggedIn ? (
          <div className="lm-creator-stats__filters" role="group" aria-label="统计时间范围">
            {ranges.map(({ key, label }) => (
              <button type="button" key={key} aria-pressed={range === key} onClick={() => {
                if (range === key) return;
                setRange(key);
                setAttempt((value) => value + 1);
              }}>{label}</button>
            ))}
          </div>
        ) : null}
        {loggedIn === false ? (
          <EmptyState text="登录后可以查看自己的创作数据。"
            action={<Link className="lm-btn lm-btn--primary" href="/login?returnTo=%2Fme%2Fstats">去登录</Link>} />
        ) : loading ? (
          <p className="lm-meta" role="status">正在读取创作数据…</p>
        ) : current?.report ? (
          <Dashboard report={current.report} range={range} trend={<Trend summary={current.report.summary}
            range={range} kind={kind} measure={measure} setKind={setKind} setMeasure={setMeasure}
            chartStyle={chartStyle} setChartStyle={setChartStyle} />} />
        ) : (
          <div role="alert">
            <EmptyState text="创作数据读取失败，请重试。"
              action={<Button type="button" onClick={() => setAttempt((value) => value + 1)}>重试</Button>} />
          </div>
        )}
      </div>
    </>
  );
}

function Dashboard({ report, range, trend }: { report: Report; range: Range; trend: ReactNode }) {
  const { summary, works, jobs } = report;
  const [order, setOrder] = useState<"jumpTotal" | "dlTotal" | "expOpenPersons" | "expDonePersons">("jumpTotal");
  const [status, setStatus] = useState("");
  const [word, setWord] = useState("");
  const needle = word.trim().toLowerCase();
  const drafts = works.filter(part => part.status === "draft").length;
  const hidden = works.filter(part => part.status === "hidden").length;
  const failures = jobs?.filter(job => job.status === "failed").length;
  const cohort = works.filter((part) => {
    if (range === "all") return true;
    const day = part.created?.slice(0, 10);
    return day && day >= summary.from && day <= summary.to;
  });
  const published = cohort.filter((part) => part.status === "published").length;
  const withModel = works.filter((part) => part.glbKey);
  const publishedWithModel = withModel.filter((part) => part.status === "published").length;
  const statById = new Map(summary.parts.map((row) => [row.partId, row]));
  const currentIds = new Set(works.map((part) => part.id));
  const rows = works.filter(part => (!status || part.status === status) && part.title.toLowerCase().includes(needle))
    .map(part => ({ part, stats: statById.get(part.id) }))
    .sort((a, b) => (b.stats?.[order] ?? -1) - (a.stats?.[order] ?? -1));
  const history = summary.parts.filter(row => !status && !currentIds.has(row.partId) && row.title.toLowerCase().includes(needle));
  const best = rows[0];
  const labels = { jumpTotal: "跳店次数", dlTotal: "下载点击次数", expOpenPersons: "3D 打开日人次", expDonePersons: "3D 完成日人次" };
  const licenses = new Map<ModPart["license"], number>();
  for (const part of works) licenses.set(part.license, (licenses.get(part.license) ?? 0) + 1);
  const startsBeforeRecords = summary.from && summary.earliestDay && summary.from < summary.earliestDay;
  const coverage = summary.truncated ? "已读取 " : "";

  return (
    <>
      {summary.truncated ? <p className="lm-meta lm-creator-stats__definition">事件超出汇总上限，事件总览、趋势和作品表现只显示已读取的记录。</p> : null}
      <section className="lm-creator-stats__metrics" aria-label="数据总览">
        <div className="lm-creator-stats__metric">
          <span>{range === "all" ? "当前作品" : "新增作品"}</span>
          <strong>{count.format(cohort.length)}</strong>
          <span className="lm-meta">其中已发布 {count.format(published)} 件{cohort.length && range !== "all" ? " · 同期投稿发布 " + Math.round(published / cohort.length * 100) + "%" : ""}</span>
        </div>
        {metrics.map(({ key, label }) => {
          const value = summary.kinds[key];
          return (
            <div className="lm-creator-stats__metric" key={key}>
              <span>{label}</span>
              <strong>{coverage}{count.format(value.total)}<small> 次</small></strong>
              <span className="lm-meta">{count.format(value.persons)} 累计日人次</span>
            </div>
          );
        })}
      </section>
      <p className="lm-meta lm-creator-stats__definition">
        累计日人次在 UTC 自然日内，按作品、事件、IP、浏览器标识和链接去重后求和。次数包含重复操作。
        {summary.earliestDay ? " 最早记录 " + summary.earliestDay + "。" : ""}
        {startsBeforeRecords ? " 所选区间包含首条事件之前的日期，该段暂无采集记录。" : ""}
      </p>
      <section className="lm-creator-stats__section">
        <h2>创作工作台</h2>
        <div className="lm-flow-row">
          <Link href="/me/parts">管理作品 · {works.length}</Link>
          <Link href="/me/parts?status=draft">继续草稿 · {drafts}</Link>
          {hidden > 0 && <Link href="/me/parts?status=hidden">查看下架 · {hidden}</Link>}
          <Link href="/me/posts">我的笔记</Link>
          <Link href="/me/drafts">笔记草稿箱</Link>
          {featureFlags.modPartsUpload && <Link href="/publish/mod-part">上传改件</Link>}
        </div>
        {!!failures && <p className="lm-meta">最近最多 500 条加工记录中有 {failures} 次失败，当前状态请在「管理作品」核对。</p>}
      </section>
      {trend}

      <section className="lm-creator-stats__section" aria-labelledby="creator-works-heading">
        <h2 id="creator-works-heading">作品表现</h2>
        {(works.length > 0 || summary.parts.length > 0) && <div className="lm-flow-tools">
          <input type="search" className="lm-input" aria-label="搜索我的作品" placeholder="搜索作品标题" value={word} onChange={event => setWord(event.target.value)} />
          <div className="lm-flow-row">
            <ChoiceMenu label="作品状态" value={status} onChange={setStatus} options={[
              { value: "", label: "全部状态" }, { value: "published", label: "已发布" },
              { value: "draft", label: "草稿" }, { value: "hidden", label: "已下架" },
            ]} />
            <ChoiceMenu label="作品排名依据" value={order} onChange={value => setOrder(value as typeof order)}
              options={Object.entries(labels).map(([value, label]) => ({ value, label: label + "优先" }))} />
          </div>
          <p role="status" className="lm-meta lm-flow-wrap">
            当前作品 {rows.length} 件{history.length ? " · 历史记录另列 " + history.length + " 件" : ""}
            {!summary.truncated && best?.stats && best.stats[order] > 0 ?
              " · " + labels[order] + "最高的作品之一为「" + best.part.title + "」，共 " + count.format(best.stats[order]) : ""}
          </p>
          {!rows.length && !history.length && <div className="lm-flow-row"><button onClick={() => { setStatus(""); setWord(""); }}>清除筛选</button></div>}
        </div>}
        {!works.length && !summary.parts.length ? (
          <EmptyState text="还没有投稿。" action={featureFlags.modPartsUpload ? (
            <Link href="/publish/mod-part" className="lm-btn lm-btn--soft">新建作品</Link>
          ) : undefined} />
        ) : (
          <ul className="lm-creator-stats__works">
            {rows.map(({ part, stats }) => (
              <li key={part.id} className="lm-creator-stats__work">
                <Cover cover={modPartCover(part)} height={64} artSize={25} className="lm-creator-stats__cover" />
                <div>
                  <Link className="lm-creator-stats__work-link" href={workHref(part)}>{part.title}</Link>
                  <p className="lm-meta">{part.status === "published" ? "已发布" : part.status === "hidden" ? "下架" : "草稿"}{part.glbKey ? " · 3D" : " · 无 3D 文件"}</p>
                  {summary.truncated && !stats ? <p className="lm-meta">已读取的记录中没有这条作品。</p> : (
                    <WorkEvents stats={stats ?? zeroStats} show3D={Boolean(part.glbKey)} partial={summary.truncated} />
                  )}
                </div>
              </li>
            ))}
            {history.map((row) =>
              <li key={row.partId} className="lm-creator-stats__history">
                <strong>{row.title}</strong>
                <WorkEvents stats={row} show3D={Boolean(row.dlTotal || row.expOpenPersons || row.expDonePersons)} partial={summary.truncated} />
              </li>
            )}
          </ul>
        )}
      </section>

      <details className="lm-creator-stats__details">
        <summary>作品与加工概况</summary>
        <p>当前附模型的作品 {withModel.length} 件 · 其中已发布 {publishedWithModel} 件{withModel.length ? "（" + Math.round(publishedWithModel / withModel.length * 100) + "%）" : ""}</p>
        {jobs ? <p>最近最多 500 条加工记录中，成功 {jobs.filter((job) => job.status === "succeeded").length} 次 · 失败 {jobs.filter((job) => job.status === "failed").length} 次</p> : <p>暂时无法读取加工历史。</p>}
        {licenses.size ? <p>授权分布 {Array.from(licenses, ([license, total]) => modPartLicenseMeta[license].label + " " + total).join(" · ")}</p> : null}
      </details>
    </>
  );
}

function WorkEvents({ stats, show3D, partial }: { stats: ModStatsPartRow; show3D: boolean; partial: boolean }) {
  const ratio = !partial && stats.expOpenPersons > 0 && stats.expDonePersons <= stats.expOpenPersons
    ? "（完成与打开日人次比 " + Math.round(stats.expDonePersons / stats.expOpenPersons * 100) + "%）" : "";
  return (
    <>
      <p className="lm-meta">跳店 {count.format(stats.jumpTotal)} 次 · {count.format(stats.jumpPersons)} 累计日人次</p>
      {show3D ? (
        <>
          <p className="lm-meta">下载点击 {count.format(stats.dlTotal)} 次 · {count.format(stats.dlPersons)} 累计日人次</p>
          <p className="lm-meta">3D 体验打开 {count.format(stats.expOpenPersons)} · 完成 {count.format(stats.expDonePersons)} 累计日人次{ratio}</p>
        </>
      ) : null}
    </>
  );
}

function workHref(part: ModPart) {
  const id = encodeURIComponent(part.id);
  if (part.status === "published") return "/mod-parts/" + id;
  if (featureFlags.modPartsUpload) return "/publish/mod-part?draftId=" + id;
  return "/me/parts?status=" + (part.status ?? "draft");
}

function Trend({ summary, range, kind, measure, setKind, setMeasure, chartStyle, setChartStyle }: {
  summary: ModStatsSummary;
  range: Range;
  kind: ModEventKind;
  measure: Measure;
  setKind: (kind: ModEventKind) => void;
  setMeasure: (measure: Measure) => void;
  chartStyle: ChartStyle;
  setChartStyle: (style: ChartStyle) => void;
}) {
  const buckets = new Map<string, number>();
  const periodLength = range !== "all" ? 10
    : new Set(summary.daily?.map(({ dayKey }) => dayKey.slice(0, 7))).size > 24 ? 4 : 7;
  for (const day of summary.daily ?? []) {
    const value = day.kinds[kind]?.[measure] ?? 0;
    if (value > 0) {
      const period = day.dayKey.slice(0, periodLength);
      buckets.set(period, (buckets.get(period) ?? 0) + value);
    }
  }
  const fillDates = periodLength === 10 && !summary.truncated && Boolean(summary.earliestDay);
  if (fillDates && buckets.size) {
    const start = summary.earliestDay > summary.from ? summary.earliestDay : summary.from;
    const dayMs = 86_400_000;
    const stop = Date.parse(summary.to);
    for (let time = Math.max(Date.parse(start), stop - 29 * dayMs); time <= stop; time += dayMs) {
      const day = new Date(time).toISOString().slice(0, 10);
      if (!buckets.has(day)) buckets.set(day, 0);
    }
  }
  const points = [...buckets].sort(([a], [b]) => a.localeCompare(b));
  const max = Math.max(1, ...points.map(([, value]) => value));
  const label = measure === "total" ? "次数" : "累计日人次";
  return (
    <section className="lm-creator-stats__section" aria-labelledby="creator-trend-heading">
      <h2 id="creator-trend-heading">事件趋势</h2>
      {summary.daily === undefined ? <p className="lm-meta">当前后端未返回趋势数据。</p> : (
        <>
          <div className="lm-creator-stats__chart-controls">
            <ChoiceMenu label="趋势指标" value={kind} onChange={v => setKind(v as ModEventKind)}
              options={metrics.map(({key,label}) => ({value:key,label}))} />
            <ChoiceMenu label="趋势统计口径" value={measure} onChange={v => setMeasure(v as Measure)}
              options={[{value:"total",label:"次数"},{value:"persons",label:"累计日人次"}]} />
            <label className="lm-creator-stats__chart-style">
              <span className="lm-meta">显示样式</span>
              <ChoiceMenu label="显示样式" value={chartStyle} onChange={v => setChartStyle(v as ChartStyle)}
                options={[{value:"line",label:"折线图"},{value:"bar",label:"柱状图"}]} />
            </label>
          </div>
          {points.length ? (
            <>
              {chartStyle === "line" ? <TrendLine points={points} max={max} /> : (
                <div className="lm-creator-stats__chart" role="img" aria-label="趋势柱状图">
                  {points.map(([period, value]) => (
                    <div key={period} title={period + " · " + label + " " + count.format(value)}
                      style={{ height: (value ? Math.max(2, value / max * 100) : 0) + "%" }} />
                  ))}
                </div>
              )}
              <div className="lm-meta lm-creator-stats__axis" aria-hidden="true">
                <span>{points[0][0]}</span>
                {points.length > 1 ? <span>{points[points.length - 1][0]}</span> : null}
              </div>
              <p className="lm-meta lm-creator-stats__definition">{fillDates ? "从首条事件日期起按 UTC 自然日展示。" : "仅显示该指标有事件的" + (periodLength === 10 ? "日期" : periodLength === 7 ? "月份" : "年份") + "，按 UTC 汇总。"}</p>
              <details className="lm-creator-stats__details">
                <summary>查看趋势明细</summary>
                <dl className="lm-creator-stats__points">
                  {points.map(([period, value]) => <div key={period}><dt>{period}</dt><dd>{count.format(value)} {label}</dd></div>)}
                </dl>
              </details>
            </>
          ) : <p className="lm-meta" role="status">{summary.truncated ? "已读取的记录中没有该指标。" : "该指标暂无趋势。"}</p>}
        </>
      )}
    </section>
  );
}

function TrendLine({ points, max }: { points: [string, number][]; max: number }) {
  const { dots, path } = buildTrendLine(points, max);
  return (
    <div className="lm-creator-stats__line" role="img" aria-label="趋势折线图">
      <div className="lm-meta lm-creator-stats__line-scale" aria-hidden="true">
        <span>{count.format(max)}</span>
        <span>0</span>
      </div>
      <svg viewBox="0 0 600 152" preserveAspectRatio="none" aria-hidden="true">
        <path className="lm-creator-stats__line-grid" d="M 4 4 H 596 M 4 76 H 596 M 4 148 H 596" vectorEffect="non-scaling-stroke" />
        <path className="lm-creator-stats__line-path" d={path} vectorEffect="non-scaling-stroke" />
        {dots.map(({ x, y }, index) => (
          <circle key={points[index][0]} cx={x} cy={y} r={2} vectorEffect="non-scaling-stroke">
            <title>{points[index][0]} · {count.format(points[index][1])}</title>
          </circle>
        ))}
      </svg>
    </div>
  );
}
