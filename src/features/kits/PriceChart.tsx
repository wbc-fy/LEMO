"use client";

import { useEffect, useState } from "react";
import { pb } from "@/lib/pocketbase";
import { currentHour, dayOf, markets, series, tick, type Market, type Quote } from "@/lib/kitPrices";
import type { Kit } from "@/lib/types";

const money = (n:number) => (n/100).toFixed(2);
const stamp = (h:number) => new Date((h+8)*3600000).toISOString().slice(5,16).replace("T"," ");

export function useLatestPrices(rows:Kit[]) {
  const [prices,setPrices] = useState<Record<string,string>>({});
  useEffect(()=>{
    let active = true;

    const db = pb();
    async function load() {
      const result:Record<string,string> = {};
      const now = currentHour();
      for (let i=0;i<rows.length && active;i+=40) {
        const filter = rows.slice(i,i+40).map(k=>db.filter("kit={:id}",{id:k.id})).join(" || ");
        const batch = await db.collection("kit_prices").getFullList<Quote>({
          filter:"hour >= "+(now-1)+" && ("+filter+")", sort:"hour", requestKey:null,
        });
        for (const row of batch) {
          const p = tick(row,"all");
          if (p) result[row.kit] = "¥"+money(p.price)+" 起 · "+p.source;
        }
      }
      if (active) setPrices(result);
    }
    const refresh = () => { void load().catch(()=>{ if (active) setPrices({}); }); };
    refresh();
    const timer = setInterval(refresh,3600000);
    return ()=>{active=false; clearInterval(timer);};
  },[rows]);
  return prices;
}

export default function PriceChart({id}:{id:string}) {
  const [market,setMarket] = useState<Market>("all");
  const [days,setDays] = useState(30);
  const [cursor,setCursor] = useState<number>();
  const [rows,setRows] = useState<Quote[] | null>();
  const [now,setNow] = useState(currentHour);
  useEffect(()=>{
    let active = true;
    async function load() {
      const hour = currentHour();
      const db = pb();
      try {
        const data = await db.collection("kit_prices").getFullList<Quote>({
          filter:db.filter("kit={:id} && hour >= {:start}",{id,start:hour-91*24}),
          sort:"hour",requestKey:null,
        });
        if (active) { setNow(hour); setRows(data); }
      } catch { if (active) setRows(null); }
    }
    void load();
    const timer = setInterval(load,3600000);
    return ()=>{active=false; clearInterval(timer);};
  },[id]);

  const points = series(rows || [],market,days,now);
  const valid = points.filter(p=>p !== null);
  const selected = valid[cursor ?? valid.length-1];
  const values = valid.map(p=>p.price);
  const high = Math.max(...values), low = Math.min(...values);
  const pad = Math.max(1,Math.ceil((high-low)*0.1));
  const x = (i:number) => points.length === 1 ? 50 : i*100/(points.length-1);
  const y = (price:number) => 100*(high+pad-price)/(high-low+2*pad);
  const label = (h:number) => days===1 ? stamp(h).slice(6) : stamp(h).slice(0,5);
  return <section className="lm-product-panel lm-prices" id="kit-prices">
    <div className="lm-library-head"><h2>最低价走势</h2><span>人民币 · 每小时采样</span></div>
    <div className="lm-prices-tabs">{(Object.keys(markets) as Market[]).map(m=>
      <button key={m} aria-pressed={market===m} onClick={()=>{setMarket(m);setCursor(undefined);}}>{markets[m]}</button>)}</div>
    {!rows?.some(r=>dayOf(r.hour)>dayOf(now)-90) ? <p role="status">{rows === undefined ? "正在加载报价…" : rows === null ? "报价暂时无法加载" : "近 90 天暂无已核实的同款报价"}</p> : <>
      <div className="lm-prices-tabs">{[1,7,30,90].map(d=>
        <button key={d} aria-pressed={days===d} onClick={()=>{setDays(d);setCursor(undefined);}}>{d===1?"今日":d+"日"}</button>)}</div>
      {!selected ? <p>所选时段暂无报价</p> : <>
        <div className="lm-prices-value" data-trend={selected.move?.trend}>
          <strong>¥{money(selected.price)}</strong>
          {selected.move ? <b>{selected.move.amount}　{selected.move.percent}</b> : "暂无昨收"}
        </div>
        <span>{stamp(selected.hour)} · {selected.source} · {now-selected.hour>1 ? "历史采样" : "近期采样"}</span>
        <div className="lm-prices-stats"><span>昨收 {selected.close ? money(selected.close) : "—"}</span>
          <span>区间高 {money(high)}</span><span>区间低 {money(low)}</span></div>
        <div className="lm-prices-plot" data-trend={selected.move?.trend}
          role="slider" tabIndex={0} aria-label="查看历史报价" aria-valuemin={0} aria-valuemax={valid.length-1}
          aria-valuenow={cursor ?? valid.length-1} aria-valuetext={stamp(selected.hour)+" "+money(selected.price)+"元"}
          onKeyDown={e=>{
            if (!["ArrowLeft","ArrowRight"].includes(e.key)) return;
            e.preventDefault();
            setCursor(Math.min(valid.length-1,Math.max(0,(cursor ?? valid.length-1)+(e.key==="ArrowLeft"?-1:1))));
          }}
          onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);}}
          onPointerMove={e=>{
            const rect=e.currentTarget.getBoundingClientRect();
            const at=(e.clientX-rect.left)*100/rect.width;
            setCursor(valid.reduce((best,p,i)=>Math.abs(x(p.i)-at)<Math.abs(x(valid[best].i)-at)?i:best,0));
          }} onPointerLeave={e=>{if(e.pointerType==="mouse") setCursor(undefined);}} onBlur={()=>setCursor(undefined)}>
          <span className="lm-price-axis">{money(high+pad)}</span>
          <span className="lm-price-axis lm-price-axis--low">{money(low-pad)}</span>
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
            {[10,30,50,70,90].map(n=><path key={n} d={"M0 "+n+"H100"} stroke="var(--lemo-border)"/>)}
            <path d={valid.map(p=>(points[p.i-1]?"L":"M")+x(p.i)+" "+y(p.price)).join(" ")} fill="none" stroke="currentColor" strokeWidth="2"/>
            <path d={"M0 "+y(selected.price)+"H100 M"+x(selected.i)+" 0V100"} stroke="currentColor" strokeDasharray="3 3"/>
          </svg>
          {valid.map(p=><i key={p.i} data-active={p===selected} style={{left:x(p.i)+"%",top:y(p.price)+"%"}} />)}
        </div>
        <div className="lm-prices-stats"><span>{label(days===1 ? now-(points.length-1) : now-(days-1)*24)}</span>
          <span>{valid.length===1?"仅一个采样点":"滑动查看"}</span><span>{label(now)}</span></div>
      </>}
      <p>仅统计已跟踪的同款在售规格，未计运费和个人优惠。日线取北京时间每日末次报价，涨跌相对前一日末次报价。缺失时段断线。</p>
    </>}
  </section>;
}
