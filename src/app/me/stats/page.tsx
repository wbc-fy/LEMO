"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import Button from "@/components/ui/Button";
import Cover from "@/components/ui/Cover";
import { IconChevronRight } from "@/components/ui/Icons";
import { EmptyState } from "@/components/ui/States";
import TopBar from "@/components/ui/TopBar";
import { authoringCover } from "@/features/modparts/authoringPresentation";
import { fetchModStats, listMyModPartsResult, type ModStatsSummary } from "@/lib/api/modparts";
import { persistedUserId } from "@/lib/pocketbase";
import type { ModPart } from "@/lib/types";

type Range = "7" | "30" | "all";
const RANGES: Record<Range, string> = { "7": "近 7 天", "30": "近 30 天", all: "全部" };
const DAY_MS = 86_400_000;
const formatNumber = (number: number) => number.toLocaleString("zh-CN");

function rangeDates(range: Range) {
  const now = Date.now();
  const day = (time: number) => new Date(time).toISOString().slice(0, 10);
  return { from: range === "all" ? "" : day(now - (Number(range) - 1) * DAY_MS), to: day(now) };
}

function EventTrend({ summary }: { summary: ModStatsSummary }) {
  const days = summary.days ?? [];
  const counts = new Map(days.map((item) => [
    item.day, item.jumpTotal + item.downloadTotal + item.experienceOpenTotal,
  ]));
  if (!days.length || [...counts.values()].every((value) => value === 0)) return <p className="lm-v31-creator__notice lm-meta">暂无趋势</p>;

  const to = Date.parse(summary.to || days.at(-1)!.day);
  const first = days[0].day;
  const from = Date.parse((summary.from && summary.from >= first) ? summary.from : first);
  const length = Math.max(1, Math.round((to - from) / DAY_MS) + 1);
  const step = Math.max(1, Math.ceil(length / 30));
  const bins = Array.from({ length: Math.ceil(length / step) }, (_, index) => ({
    day: new Date(from + index * step * DAY_MS).toISOString().slice(0, 10),
    count: 0,
  }));
  for (const [day, count] of counts) {
    const index = Math.floor((Date.parse(day) - from) / DAY_MS / step);
    if (bins[index]) bins[index].count += count;
  }
  const peak = Math.max(1, ...bins.map((item) => item.count));
  const coordinates = bins.map((item, index) => [
    bins.length > 1 ? (index / (bins.length - 1)) * 300 : 150,
    110 - (item.count / peak) * 100,
  ]);
  const points = coordinates.map((point) => point.join(",")).join(" ");
  return (
    <figure className="lm-v31-stats__chart">
      <svg viewBox="-2 0 304 114" role="img" aria-label={bins.map((item) => `${item.day}${step > 1 ? `起 ${step} 天` : ""} ${item.count} 次`).join("；")}>
        {[10, 35, 60, 85, 110].map((y) => <line key={y} x1="0" x2="300" y1={y} y2={y} className="lm-v31-stats__chart-grid" />)}
        {coordinates.length > 1 ? (
          <>
            <polygon points={`0,110 ${points} 300,110`} className="lm-v31-stats__chart-fill" />
            <polyline points={points} className="lm-v31-stats__chart-line" />
          </>
        ) : <circle cx={coordinates[0][0]} cy={coordinates[0][1]} r="3" className="lm-v31-stats__chart-point" />}
      </svg>
      <figcaption className="lm-row lm-row--between lm-meta">
        <span>{bins[0].day}</span>
        <span>{step > 1 ? `每 ${step} 天合计` : "按日"}</span>
        <span>{summary.to || days.at(-1)!.day}</span>
      </figcaption>
    </figure>
  );
}

export default function MyStatsPage() {
  const [session, setSession] = useState<boolean | null>(null);
  const [parts, setParts] = useState<ModPart[] | null>(null);
  const [partsError, setPartsError] = useState(false);
  const [range, setRange] = useState<Range>("7");
  const [summary, setSummary] = useState<ModStatsSummary | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => { setSession(Boolean(persistedUserId())); }, []);
  useEffect(() => {
    if (!session) return;
    let active = true;
    void listMyModPartsResult().then((result) => {
      if (!active) return;
      setPartsError(!result.ok);
      if (result.ok && result.data) setParts(result.data);
    });
    return () => { active = false; };
  }, [session, attempt]);

  useEffect(() => {
    if (!session) return;
    let active = true;
    void fetchModStats(rangeDates(range)).then((result) => {
      if (active) {
        setSummary(result);
        setError(!result);
      }
    });
    return () => { active = false; };
  }, [session, range, attempt]);

  const selectRange = (next: Range) => {
    if (next === range) return;
    setSummary(null);
    setError(false);
    setRange(next);
  };
  const retry = () => {
    setError(false);
    setPartsError(false);
    setAttempt((value) => value + 1);
  };

  const { from, to } = rangeDates(range);
  const cohort = parts?.filter((part) => {
    const day = part.created?.slice(0, 10);
    return day ? (!from || day >= from) && day <= to : range === "all";
  });
  const metrics = [
    { label: "新增作品", total: cohort?.length, hint: "本期新建的投稿" },
    { label: "店铺跳转", total: summary?.kinds.jump.total, hint: summary && `${formatNumber(summary.kinds.jump.persons)} 累计日人次` },
    { label: "3D 体验", total: summary?.kinds.experience_open.total, hint: summary && `${formatNumber(summary.kinds.experience_open.persons)} 累计日人次` },
    { label: "文件下载", total: summary?.kinds.download.total, hint: summary && `${formatNumber(summary.kinds.download.persons)} 累计日人次` },
  ];
  const byPart = new Map(parts?.map((part) => [part.id, part]));
  const performances = [...(summary?.parts ?? [])].sort((a, b) => b.jumpTotal + b.dlTotal + b.expOpenPersons - (a.jumpTotal + a.dlTotal + a.expOpenPersons));

  return (
    <>
      <TopBar title="创作数据" showBack backHref="/me" />
      <div className="lm-page lm-task lm-v31-creator lm-v31-stats">
        {session === null ? <p className="lm-meta" role="status">正在读取…</p> : null}
        {session === false ? <EmptyState text="登录后才能查看自己的数据。" action={<Link href="/login" className="lm-btn lm-btn--primary">去登录</Link>} /> : null}
        {session ? (
          <>
            <div className="lm-v31-stats__ranges" aria-label="统计周期">
              {(Object.keys(RANGES) as Range[]).map((item) => (
                <button key={item} type="button" className="lm-chip" aria-pressed={range === item} onClick={() => selectRange(item)}>{RANGES[item]}</button>
              ))}
            </div>
            {(error || partsError) ? (
              <div className="lm-v31-creator__notice" role="alert">
                <p>{error ? "事件汇总读取失败。" : "部分作品信息读取失败。"}</p>
                <Button type="button" size="sm" variant="secondary" onClick={retry}>重试</Button>
              </div>
            ) : null}
            <dl className="lm-v31-stats__metrics" aria-busy={!error && !summary}>
              {metrics.map((metric) => (
                <div key={metric.label}>
                  <dt className="lm-meta">{metric.label}</dt>
                  <dd>{metric.total == null ? "—" : formatNumber(metric.total)}</dd>
                  {metric.hint ? <p className="lm-meta">{metric.hint}</p> : null}
                </div>
              ))}
            </dl>
            {!summary && !error ? <p className="lm-meta" role="status">正在汇总所选区间…</p> : null}
            {summary ? (
              <>
                <section className="lm-v31-stats__section">
                  <h2>事件趋势</h2>
                  <p className="lm-meta">店铺跳转、3D 体验打开和文件下载次数</p>
                  <EventTrend summary={summary} />
                </section>
                <section className="lm-v31-stats__section">
                  <h2>作品表现</h2>
                  {performances.length ? (
                    <ul className="lm-v31-creator__list">
                      {performances.map((item) => {
                        const part = byPart.get(item.partId);
                        const copy = (
                          <>
                            <Cover ratio="1-1" cover={authoringCover(part)} artSize={24} />
                            <span className="lm-v31-creator__copy">
                              <strong className="lm-ellipsis-1">{item.title}</strong>
                              <span className="lm-meta">跳店 {formatNumber(item.jumpTotal)} 次 · {formatNumber(item.jumpPersons)} 累计日人次</span>
                              {part?.glbKey ? (
                                <span className="lm-meta">
                                  下载 {formatNumber(item.dlTotal)} 次 · 体验完成 {formatNumber(item.expDonePersons)} / 打开 {formatNumber(item.expOpenPersons)} 人次
                                </span>
                              ) : null}
                            </span>
                          </>
                        );
                        return (
                          <li key={item.partId} className="lm-v31-creator__row">
                            {part ? <Link href={part.status === "published" ? `/mod-parts/${part.id}` : `/publish/mod-part?draftId=${encodeURIComponent(part.id)}`} className="lm-v31-creator__item">{copy}<IconChevronRight size={16} aria-hidden /></Link> : <div className="lm-v31-creator__item">{copy}</div>}
                          </li>
                        );
                      })}
                    </ul>
                  ) : <p className="lm-meta">{parts?.length === 0 ? "还没有投稿。" : "所选区间暂无作品事件。"}</p>}
                </section>
                <p className="lm-v31-creator__notice lm-meta">
                  累计日人次按 UTC 每日去重后求和。图文作品没有 3D 指标。
                  {summary.earliestDay && from && from < summary.earliestDay ? `较早日期尚无采集记录（${summary.earliestDay} 起）。` : ""}
                  {summary.truncated ? "该区间超出单次汇总上限，当前显示部分事件。" : ""}
                </p>
              </>
            ) : null}
          </>
        ) : null}
      </div>
    </>
  );
}
