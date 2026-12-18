"use client";

/**
 * 运营后台值班台（指南 35 首屏）：三指标 + 超时提醒 + 今天要处理 + 可展开的更多工具。
 *
 * 取数：getAdminHomeMetrics（5 路 count-only 并行）——只在挂载时取一次，无轮询；
 * 从面板「返回台账」会重挂本组件 → 自然刷新（概念图没有独立刷新按钮）。
 * 指标拿不到时数字显示「—」（未知不冒充 0）；整块取数失败时给可重试的说明，
 * 但**待办入口照常可点**——管理动作本身以服务端判定为准（指南原文）。
 *
 * 信息架构：首屏只保留每天真正要看四件事（举报/巡查/用户/组织），其余八个面板
 * 收进「更多工具」，默认折叠并按「内容与公告」「数据与运行」分组。能力不减，
 * 但入口不再十二条平铺——这是 2026-12 的用户「功能太多、搞不过来」反馈的收口。
 */
import { useCallback, useEffect, useRef, useState } from "react";
import {
  IconArchive,
  IconArrowDown,
  IconChevronRight,
  IconFileText,
  IconFlag,
  IconGallery,
  IconGlobe,
  IconGrid,
  IconMegaphone,
  IconShop,
  IconShield,
  IconSliders,
  IconTools,
  IconUser,
  IconWarn,
} from "@/components/ui/Icons";
import { getAdminHomeMetrics } from "@/lib/api";
import {
  ADMIN_HOME_NOTE,
  METRIC_CARDS,
  MORE_ENTRY_COUNT,
  TODO_ENTRIES,
  TOOL_GROUPS,
  formatMetric,
  isMetricAlert,
  isQueueClear,
  metricTarget,
  todoSubtitle,
  type AdminMetrics,
  type TodoEntry,
} from "./adminHomeModel";
import { errText } from "./shared";

const ICONS: Record<TodoEntry["icon"], typeof IconFlag> = {
  report: IconFlag,
  patrol: IconGallery,
  user: IconUser,
  org: IconGlobe,
};

/** 工具区图标：与待办图标保持同一套线性语言，避免有的行有图标、有的行没有 */
const TOOL_ICONS: Record<string, typeof IconFlag> = {
  announcements: IconMegaphone,
  words: IconShield,
  recycle: IconArchive,
  content: IconFileText,
  overview: IconGrid,
  jobs: IconTools,
  shops: IconShop,
  ops: IconSliders,
};

export default function AdminHome({ onOpen }: { onOpen: (tab: string) => void }) {
  const [metrics, setMetrics] = useState<AdminMetrics>({});
  const [stamp, setStamp] = useState("");
  const [extra, setExtra] = useState<{ overdue: number; rejected: number }>();
  const running = useRef(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [toolsOpen, setToolsOpen] = useState(false);

  const load = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    setLoading(true);
    setError("");
    try {
      const real = await getAdminHomeMetrics();
      setStamp(new Date().toLocaleTimeString("zh-CN"));
      setExtra({ overdue: real.overdue, rejected: real.rejected });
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

  const clear = !loading && !error && isQueueClear(metrics);

  return (
    <div className="lm-adminhome">
      <div className="lm-flow-row lm-adminhome__topline">
        <button disabled={loading} onClick={() => void load()}>{loading ? "更新中…" : "刷新"}</button>
        <span className="lm-meta" role="status">{stamp && `${stamp} 更新 · `}按 UTC 自然日统计</span>
      </div>

      {/* 三指标：待处理 / 待核实 / 今日已处置，移动端首屏可见 */}
      <div className="lm-adminhome__metrics" role="group" aria-label="运营指标">
        {METRIC_CARDS.map((card) => {
          const value = metrics[card.key];
          const alert = isMetricAlert(card, value);
          return (
            <button
              key={card.key}
              className="lm-adminhome__metric"
              onClick={() => onOpen(metricTarget(card.key))}
              aria-label={`${card.label} ${formatMetric(value)}，打开对应列表`}
            >
              <b className={alert ? "lm-adminhome__num lm-adminhome__num--alert" : "lm-adminhome__num"}>
                {loading && value === undefined ? "…" : formatMetric(value)}
              </b>
              <span className="lm-adminhome__metric-label">{card.label}</span>
            </button>
          );
        })}
      </div>

      {/* 超时提醒只在有数字时出现；没有就完全不占首屏 */}
      {extra && extra.overdue > 0 ? (
        <button type="button" className="lm-adminhome__alert" onClick={() => onOpen("overdue")}>
          <span className="lm-adminhome__alert-icon" aria-hidden>
            <IconWarn size={18} strokeWidth={1.8} />
          </span>
          <span className="lm-adminhome__alert-text">
            <b>{extra.overdue} 条举报已等待满 24 小时</b>
            <small>建议优先处理；点此只看看等待超时的举报</small>
          </span>
          <IconChevronRight size={16} strokeWidth={2} aria-hidden />
        </button>
      ) : null}

      {extra && extra.rejected > 0 ? (
        <p className="lm-adminhome__meta" role="status">今日未成立 {extra.rejected} 条，不计入今日完成</p>
      ) : null}

      {/* 取数失败：说明现状 + 可重试；入口仍可点（动作以服务端为准） */}
      {error ? (
        <p className="lm-adminhome__error" role="alert">
          <IconWarn size={15} strokeWidth={1.8} aria-hidden /> 指标暂不可用（{error}）。下面的入口仍可使用，处置动作以服务端判定为准。
        </p>
      ) : null}

      <div className="lm-adminhome__section-head">
        <h2 className="lm-adminhome__title">今天要处理</h2>
        {clear ? <span className="lm-adminhome__clear">举报与组织已清空</span> : null}
      </div>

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
                  <span className="lm-adminhome__desc">{todoSubtitle(entry, metrics)}</span>
                </span>
                {typeof badge === "number" && badge > 0 ? (
                  <span className="lm-adminhome__badge" aria-label={`${badge} ${entry.badgeSuffix ?? "条待处理"}`}>
                    {badge > 99 ? "99+" : badge}
                  </span>
                ) : null}
              </button>
            </li>
          );
        })}
      </ul>

      {/* 其余面板：默认折叠，避免十二条入口同时平铺；分组替代原来的「全部功能」长列表 */}
      <button
        type="button"
        className="lm-adminhome__tools-toggle"
        aria-expanded={toolsOpen}
        aria-controls="admin-more-tools"
        onClick={() => setToolsOpen((open) => !open)}
      >
        <span className="lm-adminhome__text">
          <span className="lm-adminhome__tools-label">更多工具</span>
          <span className="lm-adminhome__tools-desc">
            {toolsOpen ? "收起更多工具" : `公告、敏感词、回收站与系统工具等 ${MORE_ENTRY_COUNT} 项`}
          </span>
        </span>
        <IconArrowDown size={18} strokeWidth={2} aria-hidden className="lm-adminhome__chevron" />
      </button>

      {toolsOpen ? (
        <div id="admin-more-tools" className="lm-adminhome__tools">
          {TOOL_GROUPS.map((group) => (
            <section key={group.key} className="lm-adminhome__group" aria-labelledby={`admin-tool-group-${group.key}`}>
              <h3 id={`admin-tool-group-${group.key}`} className="lm-adminhome__group-title">{group.label}</h3>
              <ul className="lm-adminhome__list lm-adminhome__list--compact">
                {group.entries.map((entry) => {
                  const ToolIcon = TOOL_ICONS[entry.tab] ?? IconTools;
                  return (
                    <li key={entry.tab}>
                      <button
                        type="button"
                        className="lm-adminhome__row lm-adminhome__row--compact"
                        onClick={() => onOpen(entry.tab)}
                      >
                        <span className="lm-adminhome__icon lm-adminhome__icon--sm" aria-hidden>
                          <ToolIcon size={17} strokeWidth={1.7} />
                        </span>
                        <span className="lm-adminhome__text">
                          <span className="lm-adminhome__label">{entry.label}</span>
                          <span className="lm-adminhome__desc">{entry.desc}</span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      ) : null}

      <p className="lm-adminhome__note">{ADMIN_HOME_NOTE}</p>
    </div>
  );
}
