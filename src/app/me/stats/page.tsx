"use client";

/**
 * 设计师数据看板（M1-h → B4 服务端汇总，路由 /me/stats）。
 * 权限隔离在服务端路由（本人恒只读自己；isAdmin/超管可代读）+ PB 规则双保险。
 * 口径（B4 定，标可推翻）：
 *   - 自然日 = UTC（dayKey 自 ISO 串切片，历史不劈裂）；区间 = dayKey 闭区间。
 *   - 人次列 = **累计日人次**（当日去重后跨日求和，不是区间去重人数）；次数 = 总点击。
 *   - 上传→发布转化 = 已发布件 / 传过文件的件（全历史，沿用件数口径）；
 *     **同期投稿转化** = 区间内建稿且现已发布 / 区间内建稿（另名不混口径）。
 *   - earliestDay = 全局最早事件日：区间早于它 → 标「更早未采集」，不当零活跃。
 * 零事件显示 0；读取失败显示重试（不静默空表）。
 */
import { useEffect, useMemo, useState } from "react";

import TopBar from "@/components/ui/TopBar";
import Button from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/States";
import { fetchModStats, listMyModParts, listMyUploadJobs } from "@/lib/api/modparts";
import type { ModStatsSummary } from "@/lib/api/modparts";
import { persistedUserId } from "@/lib/pocketbase";
import { modPartLicenseMeta } from "@/lib/config";
import type { ModPart } from "@/lib/types";
import type { ModJobBrief } from "@/lib/api/modparts";
import { cn } from "@/lib/utils";

type Range = "7" | "30" | "all";
const RANGE_LABEL: Record<Range, string> = { "7": "近 7 天", "30": "近 30 天", all: "全历史" };

function rangeDates(range: Range): { from: string; to: string } {
  const to = new Date().toISOString().slice(0, 10);
  if (range === "all") return { from: "", to };
  const days = range === "7" ? 6 : 29;
  const from = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
  return { from, to };
}

export default function MyStatsPage() {
  const [loggedIn, setLoggedIn] = useState<boolean | null>(null);
  const [parts, setParts] = useState<ModPart[]>([]);
  const [jobs, setJobs] = useState<ModJobBrief[]>([]);
  const [range, setRange] = useState<Range>("7");
  const [summary, setSummary] = useState<ModStatsSummary | null>(null);
  const [statsErr, setStatsErr] = useState(false);
  const [statsLoading, setStatsLoading] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    setLoggedIn(Boolean(persistedUserId()));
  }, []);
  useEffect(() => {
    if (!loggedIn) return;
    listMyModParts().then(setParts);
    listMyUploadJobs().then(setJobs);
  }, [loggedIn]);
  useEffect(() => {
    if (!loggedIn) return;
    let alive = true;
    setStatsLoading(true);
    setStatsErr(false);
    const { from, to } = rangeDates(range);
    fetchModStats({ from, to }).then((s) => {
      if (!alive) return;
      setStatsLoading(false);
      if (s) setSummary(s);
      else setStatsErr(true);
    });
    return () => { alive = false; };
  }, [loggedIn, range, reloadKey]);

  const base = useMemo(() => {
    const uploaded = parts.filter((p) => p.glbKey).length;
    const published = parts.filter((p) => p.status === "published").length;
    const licenseDist = parts.reduce<Record<string, number>>((acc, p) => {
      acc[p.license] = (acc[p.license] ?? 0) + 1;
      return acc;
    }, {});
    const { from, to } = rangeDates(range);
    const inRange = parts.filter((p) => {
      const d = (p.created ?? "").slice(0, 10);
      if (!d) return range === "all";
      return (!from || d >= from) && d <= to;
    });
    const cohortPublished = inRange.filter((p) => p.status === "published").length;
    return {
      uploaded,
      published,
      conversion: uploaded ? Math.round((published / uploaded) * 100) : 0,
      licenseDist,
      cohort: inRange.length,
      cohortPublished,
      cohortConversion: inRange.length ? Math.round((cohortPublished / inRange.length) * 100) : 0,
      succeededJobs: jobs.filter((j) => j.status === "succeeded").length,
      failedJobs: jobs.filter((j) => j.status === "failed").length,
    };
  }, [parts, jobs, range]);

  if (loggedIn === null) return <p className="lm-meta">正在读取…</p>;
  if (!loggedIn) {
    return (
      <>
        <TopBar title="我的数据" showBack backHref="/me" />
        <div className="lm-page">
          <EmptyState text="登录后才能看自己的数据。" />
        </div>
      </>
    );
  }

  const { from } = rangeDates(range);
  const uncollectedBefore = Boolean(summary?.earliestDay && from && from < summary.earliestDay);

  return (
    <>
      <TopBar title="我的数据" showBack backHref="/me" />
      <div className="lm-page lm-col" style={{ gap: 20 }}>
        <section className="lm-card lm-card--pad">
          <p className="lm-card__title">总览（全历史）</p>
          <p className="lm-card__sub">
            传过文件 {base.uploaded} 件 · 已发布 {base.published} 件 · 上传→发布转化 {base.conversion}% ·
            加工成功 {base.succeededJobs} 次 · 加工失败 {base.failedJobs} 次
          </p>
          <p className="lm-meta" style={{ marginTop: 8 }}>
            授权档分布：
            {Object.entries(base.licenseDist)
              .map(([k, v]) => `${modPartLicenseMeta[k as keyof typeof modPartLicenseMeta]?.label ?? k} ${v}`)
              .join(" · ") || "（还没有投稿）"}
          </p>
        </section>

        <div className="lm-row" style={{ gap: 8, flexWrap: "wrap" }}>
          {(Object.keys(RANGE_LABEL) as Range[]).map((r) => (
            <button
              key={r}
              type="button"
              className={cn("lm-chip", range === r && "lm-chip--active")}
              aria-pressed={range === r}
              onClick={() => setRange(r)}
            >
              {RANGE_LABEL[r]}
            </button>
          ))}
        </div>

        <section className="lm-card lm-card--pad">
          <p className="lm-card__title">{RANGE_LABEL[range]}事件</p>
          <p className="lm-meta" style={{ marginTop: 4 }}>
            同期投稿转化：区间内建稿 {base.cohort} 件、其中现已发布 {base.cohortPublished} 件（{base.cohortConversion}%）——与全历史「上传→发布」口径分开。
          </p>
          {statsLoading ? (
            <p className="lm-meta" style={{ marginTop: 8 }}>汇总中…</p>
          ) : statsErr ? (
            <div className="lm-col" style={{ gap: 8, marginTop: 8 }}>
              <EmptyState text="事件汇总读取失败（网络或服务暂不可用）。" />
              <Button variant="soft" onClick={() => setReloadKey((k) => k + 1)}>重试</Button>
            </div>
          ) : summary ? (
            <>
              <p className="lm-card__sub" style={{ marginTop: 8 }}>
                跳店 {summary.kinds.jump.persons} 累计日人次 / {summary.kinds.jump.total} 次 ·
                下载 {summary.kinds.download.persons} 累计日人次 / {summary.kinds.download.total} 次 ·
                体验打开 {summary.kinds.experience_open.persons} · 体验完成 {summary.kinds.experience.persons}
              </p>
              <p className="lm-meta" style={{ marginTop: 8 }}>
                口径：自然日按 UTC；「累计日人次」= 每日去重后跨日求和（不是区间去重人数）；次数 = 总点击。
                {summary.earliestDay ? ` 统计自 ${summary.earliestDay} 起。` : " 还没有采集到事件，0 是诚实零。"}
                {uncollectedBefore ? ` 区间早于统计起始日的部分未采集，不代表零活跃。` : ""}
                {summary.truncated ? " 事件行超单次汇总上限，本区间口径受限。" : ""}
              </p>
            </>
          ) : null}
        </section>

        <section>
          <p className="lm-card__title">按改件（{RANGE_LABEL[range]}）</p>
          {statsErr ? null : !summary || summary.parts.length === 0 ? (
            <p className="lm-meta">{parts.length === 0 ? "还没有投稿。" : "该区间没有事件。"}</p>
          ) : (
            <div className="lm-panel">
              {summary.parts.map((r, i) => (
                <div key={r.partId}>
                  {i > 0 ? <div className="lm-panel__divider" /> : null}
                  <div className="lm-list-item lm-col" style={{ gap: 4 }}>
                    <span className="lm-ellipsis-1">{r.title}</span>
                    <span className="lm-meta">
                      跳转 {r.jumpPersons} 累计日人次 / {r.jumpTotal} 次 · 下载 {r.dlPersons} 累计日人次 / {r.dlTotal} 次
                    </span>
                    <span className="lm-meta">
                      体验完成 {r.expDonePersons} / 打开 {r.expOpenPersons}
                      {r.expOpenPersons > 0 ? `（完成率 ${Math.round((r.expDonePersons / r.expOpenPersons) * 100)}%）` : ""}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
          <p className="lm-meta" style={{ marginTop: 8 }}>
            去重按「同设备同链接当日计 1」（钩子侧哈希，客户端影响不了）；玩家侧只看到量级（10+ 起显），真值只有你看得到。
          </p>
        </section>
      </div>
    </>
  );
}