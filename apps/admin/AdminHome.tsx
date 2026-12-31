"use client";

import CaseBadge from "@/features/copyright/CaseBadge";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  IconArchive, IconBolt, IconChevronRight, IconEdit, IconFileText, IconFlag, IconGallery,
  IconGear, IconGrid, IconInbox, IconLock, IconMegaphone, IconShield, IconShop, IconSliders,
  IconTools, IconUser, IconUsers,
} from "@/components/ui/Icons";
import Button from "@/components/ui/Button";
import { getAdminHomeMetrics } from "@/lib/api";
import {
  ADMIN_SECTIONS, METRIC_CARDS, formatMetric, isMetricAlert, type AdminTarget,
} from "./adminHomeModel";
import DutyCenter from "./DutyCenter";

const icons = {
  flag: IconFlag, gallery: IconGallery, user: IconUser, megaphone: IconMegaphone, shield: IconShield,
  lock: IconLock, archive: IconArchive, inbox: IconInbox, users: IconUsers, shop: IconShop,
  edit: IconEdit, grid: IconGrid, gear: IconGear, tools: IconTools, bolt: IconBolt,
  file: IconFileText, sliders: IconSliders,
};

type Props = { visible: boolean; onOpen: (tab: AdminTarget) => void };

export default function AdminHome({ visible, onOpen }: Props) {
  const [metrics, setMetrics] = useState<Awaited<ReturnType<typeof getAdminHomeMetrics>>>();
  const [stamp, setStamp] = useState("");
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const refresh = useCallback(() => setRevision(n => n + 1), []);

  // 返回时原位更新，保留上次读数与滚动位置。离开后忽略在途请求。
  useEffect(() => {
    if (!visible) return;
    let live = true;
    const resume = () => { if (!document.hidden) refresh(); };
    setLoading(true);
    void getAdminHomeMetrics().then(result => {
      if (!live) return;
      setMetrics(result);
      setStamp(new Date().toLocaleTimeString("zh-CN", { hour12: false }));
      setError(result.tickets == null ? "工单数读取失败" : "");
    }).catch(() => { if (live) setError("更新失败，请重试"); })
      .finally(() => { if (live) setLoading(false); });
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("online", resume);
    return () => {
      live = false;
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("online", resume);
    };
  }, [visible, revision, refresh]);

  return (
    <div className="lm-adminhome">
      <CaseBadge />
      <div className="lm-adminhome__summary">
        <section className="lm-admin-block" aria-label="运营指标">
          <div className="lm-admin-heading">
            <h2>审核台账</h2>
            <Button variant="soft" onClick={refresh} disabled={loading}>
              {loading ? "更新中…" : "刷新台账"}
            </Button>
          </div>
          <div className="lm-adminhome__metrics">
            {METRIC_CARDS.map(card => {
              const value = metrics?.[card.key];
              return (
                <button type="button" key={card.key} className="lm-adminhome__metric"
                  onClick={() => onOpen(card.tab)}>
                  <b data-alert={isMetricAlert(card, value)}>{loading && !metrics ? "…" : formatMetric(value)}</b>
                  {card.label}
                </button>
              );
            })}
          </div>
          <div className="lm-adminhome__details">
            <button type="button" onClick={() => onOpen("overdue")}>
              举报满 24 小时 <b data-alert={!!metrics?.overdue}>{formatMetric(metrics?.overdue)}</b>
              <IconChevronRight size={14} aria-hidden />
            </button>
            <span>今日未成立 {formatMetric(metrics?.rejected)}</span>
          </div>
          <p className="lm-admin-caption" role="status">
            {error || (stamp ? stamp + " 更新" : "正在读取")} · 今日举报按 UTC 统计
          </p>
        </section>
        <DutyCenter onOpen={onOpen} active={visible} revision={revision} />
      </div>
      {ADMIN_SECTIONS.map(group => (
        <section key={group.title}>
          <h2>{group.title}</h2>
          <ul className="lm-adminhome__list">
            {group.items.map(item => {
              const Icon = icons[item.icon];
              const label = <><Icon size={19} aria-hidden /><span>{item.label}</span></>;
              return (
                <li key={item.tab}>
                  {"href" in item
                    ? <Link href={item.href} className="lm-adminhome__row">{label}</Link>
                    : <button className="lm-adminhome__row" type="button" onClick={() => onOpen(item.tab)}>{label}</button>}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
