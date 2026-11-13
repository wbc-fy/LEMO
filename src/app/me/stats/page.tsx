"use client";

/**
 * 设计师数据看板（M1-h，路由 /me/stats）。
 * 权限隔离靠 PB 规则不靠前端：mod_event_days / upload_jobs 的 listRule = 本人||超管，
 * 读端拿到的天然只有自己（超管看全员是治理面，v1 不做筛选器）。
 * 口径（PLAN §6 供给面）：
 *   - 上传→发布转化率 = 已发布件 / 传过文件的件（分母=有 glbKey 的行，不是任务行——
 *     任务行含失败重传，会重复计同一件；PLAN 要的是"传了又发"的转化）。
 *   - 跳转/下载各显 人次（D2 去重）与 次数（总）两列，按改件汇总全历史。
 *   - 三档分布 = 自己件的 license 计数（D1 默认档的健康度一眼可见）。
 * 真值只在这里；玩家侧只有 D3 量级（详情页 10+/100+）。
 */
import { useEffect, useMemo, useState } from "react";

import TopBar from "@/components/ui/TopBar";
import { EmptyState } from "@/components/ui/States";
import { listMyEventDays, listMyModParts, listMyUploadJobs } from "@/lib/api/modparts";
import { persistedUserId } from "@/lib/pocketbase";
import { modPartLicenseMeta } from "@/lib/config";
import type { ModPart } from "@/lib/types";
import type { ModEventDay, ModJobBrief } from "@/lib/api/modparts";

interface PartStat {
  id: string;
  title: string;
  jumpPersons: number;
  jumpTotal: number;
  dlPersons: number;
  dlTotal: number;
  expOpen: number;
  expDone: number;
}

export default function MyStatsPage() {
  const [loggedIn, setLoggedIn] = useState<boolean | null>(null);
  const [parts, setParts] = useState<ModPart[]>([]);
  const [events, setEvents] = useState<ModEventDay[]>([]);
  const [jobs, setJobs] = useState<ModJobBrief[]>([]);

  useEffect(() => {
    setLoggedIn(Boolean(persistedUserId()));
  }, []);
  useEffect(() => {
    if (!loggedIn) return;
    listMyModParts().then(setParts);
    listMyEventDays().then(setEvents);
    listMyUploadJobs().then(setJobs);
  }, [loggedIn]);

  const stats = useMemo(() => {
    const byPart = new Map<string, PartStat>();
    for (const p of parts) {
      byPart.set(p.id, { id: p.id, title: p.title, jumpPersons: 0, jumpTotal: 0, dlPersons: 0, dlTotal: 0, expOpen: 0, expDone: 0 });
    }
    for (const ev of events) {
      const row = byPart.get(ev.partId);
      if (!row) continue; // 已删改件的事件行仍在（转化率分母教义），看板不显孤儿
      if (ev.kind === "jump") {
        row.jumpPersons += ev.persons;
        row.jumpTotal += ev.total;
      } else if (ev.kind === "download") {
        row.dlPersons += ev.persons;
        row.dlTotal += ev.total;
      } else if (ev.kind === "experience_open") {
        row.expOpen += ev.persons;
      } else if (ev.kind === "experience") {
        row.expDone += ev.persons;
      }
    }
    const uploaded = parts.filter((p) => p.glbKey).length;
    const published = parts.filter((p) => p.status === "published").length;
    const licenseDist = parts.reduce<Record<string, number>>((acc, p) => {
      acc[p.license] = (acc[p.license] ?? 0) + 1;
      return acc;
    }, {});
    const succeededJobs = jobs.filter((j) => j.status === "succeeded").length;
    return {
      rows: [...byPart.values()],
      uploaded,
      published,
      conversion: uploaded ? Math.round((published / uploaded) * 100) : 0,
      licenseDist,
      succeededJobs,
      failedJobs: jobs.filter((j) => j.status === "failed").length,
    };
  }, [parts, events, jobs]);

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

  return (
    <>
      <TopBar title="我的数据" showBack backHref="/me/parts" />
      <div className="lm-page lm-col" style={{ gap: 20 }}>
        <section className="lm-card lm-card--pad">
          <p className="lm-card__title">总览</p>
          <p className="lm-card__sub">
            传过文件 {stats.uploaded} 件 · 已发布 {stats.published} 件 · 上传→发布转化 {stats.conversion}% ·
            加工成功 {stats.succeededJobs} 次 · 加工失败 {stats.failedJobs} 次
          </p>
          <p className="lm-meta" style={{ marginTop: 8 }}>
            授权档分布：
            {Object.entries(stats.licenseDist)
              .map(([k, v]) => `${modPartLicenseMeta[k as keyof typeof modPartLicenseMeta]?.label ?? k} ${v}`)
              .join(" · ") || "（还没有投稿）"}
          </p>
        </section>

        <section>
          <p className="lm-card__title">按改件</p>
          {stats.rows.length === 0 ? (
            <p className="lm-meta">还没有投稿。</p>
          ) : (
            <div className="lm-panel">
              {stats.rows.map((r, i) => (
                <div key={r.id}>
                  {i > 0 ? <div className="lm-panel__divider" /> : null}
                  <div className="lm-list-item lm-col" style={{ gap: 4 }}>
                    <span className="lm-ellipsis-1">{r.title}</span>
                    <span className="lm-meta">
                      跳转 {r.jumpPersons} 人次 / {r.jumpTotal} 次 · 下载 {r.dlPersons} 人次 / {r.dlTotal} 次
                    </span>
                    <span className="lm-meta">
                      体验完成 {r.expDone} / 打开 {r.expOpen}
                      {r.expOpen > 0 ? `（完成率 ${Math.round((r.expDone / r.expOpen) * 100)}%）` : ""}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
          <p className="lm-meta" style={{ marginTop: 8 }}>
            人次按「同设备同链接 24h 计 1」去重；次数为总点击。玩家侧只看到量级（10+ 起显），真值只有你看得到。
          </p>
        </section>
      </div>
    </>
  );
}
