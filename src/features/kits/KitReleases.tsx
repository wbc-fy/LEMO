"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { IconHeart, IconChevronRight } from "@/components/ui/Icons";
import { today, wishFor } from "@/lib/kitWatch";
import { releaseKey, releaseLink, formatPlan, planChange, type Release } from "@/lib/kitReleases";
import { useKitWatch, useReleases } from "./useKitWatch";
import s from "./releases.module.css";

export default function KitReleases() {
  const { key, watch, toggle } = useKitWatch();
  const { entries, failed, retry } = useReleases();
  const [filter,setFilter]=useState("全部");
  const [month,setMonth]=useState("");
  const [day,setDay]=useState(()=>today());
  const [target,setTarget]=useState("");
  useEffect(()=>{
    const update=()=>setDay(today());
    const hash=()=>setTarget(location.hash.slice(1));
    hash();
    const timer=setInterval(update,60000);
    window.addEventListener("hashchange",hash);
    return ()=>{clearInterval(timer);window.removeEventListener("hashchange",hash);};
  },[]);
  const loaded=!!entries;
  useEffect(()=>{
    if (loaded && target) document.getElementById(target)?.scrollIntoView({block:"center"});
  },[loaded,target]);
  const current=day.slice(0,7);
  const tracked=(row:Release)=>wishFor(watch,row.kitId ?? releaseKey(row),releaseKey(row));
  const available=(entries ?? []).filter(row=>row.date.slice(0,7)>=current || tracked(row) || releaseKey(row)===target);
  const months=Array.from(new Set(available.map(row=>row.date.slice(0,7))));
  const rows=available.filter(row=>(!month || row.date.startsWith(month)) &&
    (filter==="全部" || filter===row.group || (filter==="想买" && tracked(row))));
  const check=available.map(row=>row.checked).sort().at(-1);
  return <main className={"lm-page lm-library "+s.page}>
    <header className={s.head}>
      <h1>发售日历</h1>
      <Link href="/kits/watch">想买清单 <IconChevronRight size={16}/></Link>
    </header>
    <p>日本厂商公布的计划档期，可能包含再版。加入想买后，可在本机追踪变更。{check && "最近核对 "+check}</p>
    <div className={s.tabs} role="group" aria-label="新品分类">
      {["全部","机娘","机甲","其他模型","想买"].map(x=>
        <button key={x} type="button" aria-pressed={filter===x} onClick={()=>setFilter(x)}>{x}</button>)}
    </div>
    {!!months.length && <div className={s.months} role="group" aria-label="选择月份">
      {["",...months].map(m=><button type="button" key={m} onClick={()=>setMonth(m)} aria-pressed={month===m}>
        {m ? formatPlan(m) : "全部月份"}
      </button>)}
    </div>}
    {failed && <div role="alert">档期刷新失败，已有记录保留。<button type="button" className="lm-product-link" onClick={retry}>重试</button></div>}
    {!loaded && !failed && <p role="status">正在加载新品…</p>}
    {loaded && !rows.length && <p role="status">{filter==="想买"?"当前没有符合条件的想买新品。":"当前筛选没有已核实的档期。"}</p>}
    {months.map(m=>{
      const group=rows.filter(row=>row.date.startsWith(m));
      if(!group.length)return null;
      return <section key={m}>
        <h2>{formatPlan(m)} <small>{group.length} 款</small></h2>
        <div className={s.grid}>{group.map(row=>{
          const ref=releaseKey(row);
          const added=!!tracked(row);
          return <article key={ref} id={ref}>
            <div className={s.meta}>
              <span>{row.brand} · {row.group}</span>
              <time dateTime={row.date}>{row.date.length===7?"日期待定":row.date===day?"计划今日发售":Number(row.date.slice(8))+" 日"+(row.date<day?" · 计划日已过":"")}</time>
            </div>
            <h3>{row.name}</h3>
            {row.previous && <p>{planChange(row.previous,row.date)} · 原定 {formatPlan(row.previous)}</p>}
            <small>核对于 {row.checked}</small>
            <footer>
              <a href={releaseLink(row)} target="_blank" rel="noopener noreferrer">厂商官网 ↗</a>
              {row.kitId && <Link href={"/kits/"+row.kitId}>模型档案</Link>}
              <button type="button" disabled={!key} aria-pressed={added}
                onClick={()=>toggle({id:row.kitId ?? ref,name:row.name},row)}>
                <IconHeart size={16} filled={added} />{added?"已加入":"想要"}
              </button>
            </footer>
          </article>;
        })}</div>
      </section>;
    })}
  </main>;
}
