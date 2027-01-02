"use client";

import { kitHref } from "@/lib/siteTags";
import Link from "next/link";
import { useState } from "react";
import { IconBell, IconChevronRight } from "@/components/ui/Icons";
import { formatPlan, releaseLink } from "@/lib/kitReleases";
import { acknowledge, releaseDays, releaseLabel } from "@/lib/kitWatch";
import { useBrandOptions } from "./useBrandOptions";
import { useCabinetKits } from "@/features/cabinet/useCabinetKits";
import { Card } from "./KitCard";
import { FollowBrand } from "./WatchActions";
import { useWatchUpdates } from "./useKitWatch";
import s from "./watch.module.css";

export default function WatchList() {
  const [expanded, setExpanded] = useState(false);
  const state = useWatchUpdates(expanded);
  const directory = useBrandOptions(expanded, state.siteRows);
  const { watch, updates, key, day, loading, failed, retry, save, toggle } = state;
  const owned = useCabinetKits();
  const [limit, setLimit] = useState(8);
  const { fresh, alerts, index, plans, changes } = updates;
  const wishes = watch.wishes.map(w => {
    const kit = index.get(w.id);
    const plan=plans.get(w.id);
    const days = releaseDays(plan?.date ?? kit?.releaseDate, day);
    return { w, kit, plan, order:plan?.date ?? (days !== null && days >= 0 ? kit?.releaseDate : undefined) ?? "~" };
  }).sort((a,b) => a.order.localeCompare(b.order));
  return <main className={"lm-page lm-library " + s.page}>
    <section>
      <header className={s.head}><h2>新品追踪</h2><Link href="/kits/new">新品区 <IconChevronRight size={15}/></Link><button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{expanded ? "收起" : "管理厂商"} · {watch.brands.length}</button></header>
      <div className={s.brands} aria-label="追踪厂商" role="group">
        {[...new Set([...directory.options,...watch.brands.map(b=>b.name)])].filter((brand,i) => expanded || watch.brands.some(b => b.name === brand) || (!watch.brands.length && i < 5)).map(brand => <FollowBrand key={key + brand} brand={brand} state={state} />)}
      </div>
      {directory.loading && <p role="status">正在更新公开厂商…</p>}
      {directory.failed && <div className={s.actions} role="alert">公开厂商列表暂时无法更新<button type="button" onClick={directory.retry}>重试</button></div>}
      <p>追踪后，首页会提醒新收录的型号。清单与追踪仅保存在本机当前浏览器。</p>
    </section>
    {loading && <p role="status">正在更新型号资料…</p>}
    {failed && <div className={s.actions} role="alert">资料暂时无法更新<button type="button" onClick={retry}>重试</button></div>}
    {(!!alerts.length || !!fresh.length || !!changes.length) && <section className={s.updates}>
      <header className={s.head}><h2>最新动态 · {alerts.length + fresh.length + changes.length}</h2>
        <button type="button" onClick={() => save(prev => acknowledge(prev, updates))}>全部已读</button>
      </header>
      {changes.map(item=><Link key={"plan"+item.id} className={s.notice} href={item.href}><IconBell size={16}/><span>{item.name}<br/>{item.label}</span><IconChevronRight size={15}/></Link>)}
      {alerts.map(({kit,label,href}) => <Link key={"alert"+kit.id} className={s.notice} href={href}>
        <IconBell size={18} /><strong>{label}</strong><span className="lm-ellipsis-1">{kit.name}</span><IconChevronRight size={15} />
      </Link>)}
      {fresh.slice(0,limit).map(kit => <Link key={kit.id} className={s.notice} href={kitHref(kit.id)}>
        <strong>新收录</strong><span className="lm-ellipsis-1">{kit.brand} · {kit.name}</span><IconChevronRight size={15} />
      </Link>)}
      {fresh.length > limit && <button type="button" className="lm-product-link" onClick={() => setLimit(n=>n+8)}>加载更多</button>}
    </section>}
    <section>
      <header className={s.head}>
        <h2>想买 · {wishes.length}</h2>
        <Link href="/kits">逛资料库 <IconChevronRight size={15} /></Link>
      </header>
      {!wishes.length && key && <div className={s.empty}>
        <IconBell size={28} /><strong>暂无想买的模型</strong>
        <Link className="lm-btn lm-btn--soft" href="/kits">去挑模型</Link>
      </div>}
      {wishes.length > 0 && <p>开启提醒后，首页会提示档期变化。已明确日期的型号，还会在发售前 7 天内和计划发售当天提示。</p>}
      {wishes.map(({ w, kit, plan }) => (
        <div key={w.id} className={s.wish}>
          {kit ? <Card label={kit.name} showRelease={false} kit={kit} owned={owned.has(kit.id)} /> :
            <strong>{w.name}{!loading && !failed && !plan && " · 暂未收录"}</strong>}
          {plan && <div className={s.actions}>
            <a href={releaseLink(plan)} target="_blank" rel="noreferrer">厂商官网 ↗</a>
            {plan.kitId && !kit && <Link href={"/kits/"+plan.kitId}>模型档案</Link>}
          </div>}
          <div className={s.actions}>
            <span>{plan ? "计划 "+formatPlan(plan.date) : kit && releaseLabel(kit.releaseDate, day)}</span>
            <button type="button" aria-pressed={w.remind} onClick={() => save(prev => ({
              ...prev, wishes: prev.wishes.map(item => item.id === w.id ? { ...item, remind: !item.remind } : item),
            }))}><IconBell size={16} />{w.remind ? "提醒已开" : "开启提醒"}</button>
            <button type="button" onClick={() => toggle(w)}>移出</button>
          </div>
        </div>
      ))}
    </section>
  </main>;
}
