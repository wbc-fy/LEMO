"use client";
import DutyCenter from "./DutyCenter";
import Link from "next/link";

/**
 * 运营后台台账（指南 35 首屏）：三指标 + 待办事项 + 全部功能 + 免责句。
 *
 * 取数：getAdminHomeMetrics（3 路 count-only 并行）——只在挂载时取一次，无轮询；
 * 从面板「返回台账」会重挂本组件 → 自然刷新（概念图没有独立刷新按钮）。
 * 指标拿不到时数字显示「—」（未知不冒充 0）；整块取数失败时给可重试的说明，
 * 但**待办入口照常可点**——管理动作本身以服务端判定为准（指南原文）。
 */
import { useCallback, useEffect, useRef, useState } from "react";
import {
  IconFlag,
  IconGallery,
  IconMegaphone,
  IconShield,
  IconUser,
  IconWarn,
} from "@/components/ui/Icons";
import { getAdminHomeMetrics } from "@/lib/api";
import {
  ADMIN_HOME_NOTE,
  MORE_ENTRIES,
  METRIC_CARDS,
  TODO_ENTRIES,
  formatMetric,
  todoSubtitle,
  type AdminMetrics,
  type TodoEntry,
} from "./adminHomeModel";
import { errText } from "./shared";

const ICONS: Record<TodoEntry["icon"], typeof IconFlag> = {
  report: IconFlag,
  patrol: IconGallery,
  user: IconUser,
  announcement: IconMegaphone,
  word: IconShield,
};

export default function AdminHome({ onOpen }: { onOpen: (tab: string) => void }) {
  const [metrics, setMetrics] = useState<AdminMetrics>({});
  const [stamp, setStamp] = useState("");
  const [extra, setExtra] = useState<{ overdue: number; rejected: number; tickets?:number }>();
  const running = useRef(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    setLoading(true);
    setError("");
    try {
      const real = await getAdminHomeMetrics();
      setStamp(new Date().toLocaleTimeString("zh-CN"));
      setExtra({ tickets:real.tickets, overdue: real.overdue, rejected: real.rejected });
      setMetrics({ pending: real.pending, verify: real.verify, doneToday: real.doneToday });
    } catch (err) {
      setError(errText(err));
      setMetrics({});
      setExtra(undefined);
      setStamp("");
    } finally {
      running.current = false;
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const resume = () => { if (!document.hidden) void load(); };
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("online", resume);
    return () => {
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("online", resume);
    };
  }, [load]);

  return (
    <div className="lm-adminhome">
      <div className="lm-flow-row">
        <button disabled={loading} onClick={() => void load()}>{loading ? "更新中…" : "刷新台账"}</button>
        <span className="lm-meta" role="status">{stamp && stamp + " 更新 · "}按 UTC 自然日统计</span>
      </div>
      {/* 三指标：原先的统计卡压成一行，移动端首屏可见 */}
      <div className="lm-adminhome__metrics" role="group" aria-label="运营指标">
        {METRIC_CARDS.map((card) => {
          const value = metrics[card.key];
          return (
            <button key={card.key} className="lm-adminhome__metric" onClick={() => onOpen(card.key === "verify" ? "orgs" : card.key === "doneToday" ? "resolved" : "reports")}>
              <b className="lm-adminhome__num" aria-label={`${card.label} ${formatMetric(value)}`}>
                {loading && value === undefined ? "…" : formatMetric(value)}
              </b>
              <span className="lm-adminhome__metric-label">{card.label}</span>
            </button>
          );
        })}
      </div>

      {extra && <div className="lm-flow-row">
        <button onClick={() => onOpen("overdue")}>等待满 24 小时 · {extra.overdue}</button>
        <span className="lm-meta">今日未成立 {extra.rejected} 条，不计入今日完成</span>
      </div>}
      <DutyCenter onOpen={onOpen} />
      <h2 className="lm-adminhome__title">待办事项</h2>

      {/* 取数失败：说明现状 + 可重试；入口仍可点（动作以服务端为准） */}
      {error ? (
        <p className="lm-adminhome__error" role="alert">
          <IconWarn size={15} strokeWidth={1.8} aria-hidden /> 指标暂不可用（{error}）。下面的入口仍可使用，处置动作以服务端判定为准。
        </p>
      ) : null}

      <ul className="lm-adminhome__list">
        {TODO_ENTRIES.map((entry) => {
          const Icon = ICONS[entry.icon];
          const badge = entry.badgeFrom ? metrics[entry.badgeFrom] : undefined;
          return (
            <li key={entry.tab}>
              <button type="button" className="lm-adminhome__row" onClick={() => onOpen(entry.tab)}>
                <span className="lm-adminhome__icon" aria-hidden>
                  <Icon size={20} strokeWidth={1.7} />
                </span>
                <span className="lm-adminhome__text">
                  <span className="lm-adminhome__label">{entry.label}</span>
                  <span className="lm-adminhome__desc">{todoSubtitle(entry, metrics)}{entry.tab === "reports" && <> · 帮助中心待办 {extra?.tickets ?? "—"}</>}</span>
                </span>
                {typeof badge === "number" && badge > 0 ? (
                  <span className="lm-adminhome__badge" aria-label={`${badge} 条待处理`}>
                    {badge > 99 ? "99+" : badge}
                  </span>
                ) : null}
              </button>
            </li>
          );
        })}
      </ul>

      {/* 能力不减：其余既有面板收进「全部功能」 */}
      <h2 className="lm-adminhome__title">全部功能</h2>
      <ul className="lm-adminhome__list lm-adminhome__list--compact">
        <li><Link className="lm-adminhome__row lm-adminhome__row--compact" href="/admin/kit-tags"><span className="lm-adminhome__text"><span className="lm-adminhome__label">模型标签管理</span><span className="lm-adminhome__desc">核对图片、处理纠错与追溯操作</span></span></Link></li>
        {MORE_ENTRIES.map((entry) => (
          <li key={entry.tab}>
            <button type="button" className="lm-adminhome__row lm-adminhome__row--compact" onClick={() => onOpen(entry.tab)}>
              <span className="lm-adminhome__text">
                <span className="lm-adminhome__label">{entry.label}</span>
                <span className="lm-adminhome__desc">{entry.desc}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>

      <p className="lm-adminhome__note">{ADMIN_HOME_NOTE}</p>
    </div>
  );
}
