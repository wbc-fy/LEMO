"use client";

import Link from "next/link";
import { useState } from "react";
import { IconBell, IconChevronRight } from "@/components/ui/Icons";
import { acknowledge, releaseDays, releaseLabel } from "@/lib/kitWatch";
import { modelBrands } from "@/lib/modelSync";
import type { KitPreviews } from "@/lib/kitPreviews";
import { useCabinetKits } from "@/features/modparts/KitMarket";
import { Card } from "./Library";
import { FollowBrand } from "./WatchActions";
import { useWatchUpdates } from "./useKitWatch";
import s from "./watch.module.css";

export default function WatchList({ previews }: { previews: KitPreviews }) {
  const state = useWatchUpdates();
  const { watch, updates, key, day, loading, failed, retry, save, toggle } = state;
  const owned = useCabinetKits();
  const [expanded, setExpanded] = useState(false);
  const [limit, setLimit] = useState(8);
  const { fresh, alerts, index } = updates;
  const wishes = watch.wishes.map(w => {
    const kit = index.get(w.id);
    const days = releaseDays(kit?.releaseDate, day);
    return { w, kit, scheduled: days !== null && days >= 0, order: days !== null && days >= 0 ? days : Infinity };
  }).sort((a,b) => a.order - b.order);
  return <main className={"lm-page lm-library " + s.page}>
    <section>
      <header className={s.head}><h2>新品追踪</h2><button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{expanded ? "收起" : "管理厂商"} · {watch.brands.length}</button></header>
      <div className={s.brands} aria-label="追踪厂商" role="group">
        {modelBrands.filter(brand => expanded || watch.brands.some(b => b.name === brand) || (!watch.brands.length && modelBrands.indexOf(brand) < 5)).map(brand => <FollowBrand key={key + brand} brand={brand} state={state} />)}
      </div>
      <p>追踪后，首页会提醒新收录的型号。清单与追踪仅保存在本机当前浏览器。</p>
    </section>
    {loading && <p role="status">正在更新型号资料…</p>}
    {failed && <div className={s.actions} role="alert">资料暂时无法更新<button type="button" onClick={retry}>重试</button></div>}
    {(!!alerts.length || !!fresh.length) && <section className={s.updates}>
      <header className={s.head}><h2>最新动态 · {alerts.length + fresh.length}</h2>
        <button type="button" onClick={() => save(prev => acknowledge(prev, updates))}>全部已读</button>
      </header>
      {alerts.map(({kit,label}) => <Link key={kit.id} className={s.notice} href={"/kits/" + encodeURIComponent(kit.id)}>
        <IconBell size={18} /><strong>{label}</strong><span className="lm-ellipsis-1">{kit.name}</span><IconChevronRight size={15} />
      </Link>)}
      {fresh.slice(0,limit).map(kit => <Link key={kit.id} className={s.notice} href={"/kits/" + encodeURIComponent(kit.id)}>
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
        <IconBell size={28} /><strong>先挑一款喜欢的模型</strong>
        <p>在型号详情点「想买」，就能在这里找到它。</p>
        <Link className="lm-btn lm-btn--soft" href="/kits">去挑模型</Link>
      </div>}
      {wishes.some(item => item.scheduled) && <p>开启提醒后，首页会在发售前 7 天内和发售当天提示。日期以厂商公告为准。</p>}
      {wishes.map(({ w, kit, scheduled }) => (
        <div key={w.id} className={s.wish}>
          {kit ? <Card showRelease={false} kit={kit} owned={owned.has(w.id)} preview={previews[w.id]} /> :
            <strong>{w.name}{!loading && !failed && " · 暂未收录"}</strong>}
          <div className={s.actions}>
            <span>{kit && releaseLabel(kit.releaseDate, day)}</span>
            {scheduled && <button type="button" aria-pressed={w.remind} onClick={() => save(prev => ({
              ...prev, wishes: prev.wishes.map(item => item.id === w.id ? { ...item, remind: !item.remind } : item),
            }))}><IconBell size={16} />{w.remind ? "提醒已开" : "开启提醒"}</button>}
            <button type="button" onClick={() => toggle(w)}>移出</button>
          </div>
        </div>
      ))}
    </section>
  </main>;
}
