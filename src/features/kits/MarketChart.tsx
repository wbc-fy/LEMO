"use client";

import { useEffect, useState, type PointerEvent } from "react";
import { pb } from "@/lib/pocketbase";
import { dateLabel } from "@/lib/kitPrices";
import { bars, barLabel, periods, type Observation } from "@/lib/kitMarketBars";

const money = (cents: number) => "¥" + (cents / 100).toFixed(2);

export default function MarketChart({ id, stamp, today }: { id:string; stamp:number; today:number }) {
  const [rows, setRows] = useState<Observation[] | null>();
  const [reference, setReference] = useState(false);
  const [period, setPeriod] = useState<typeof periods[number]>("日线");
  const [range, setRange] = useState(365);
  const [selected, select] = useState<number>();
  useEffect(() => {
    let active = true;
    void pb().send<{days:Observation[];reference?:boolean}>("/api/lemo/kit-market", {
      method:"GET", query:{kit:id}, requestKey:null,
    }).then(data => {
      if (active) { setReference(data.reference === true); setRows(Array.isArray(data.days) ? data.days : null); }
    }).catch(() => { if (active) setRows(null); });
    return () => { active = false; };
  }, [id, stamp]);

  const {points, begin, end} = bars(rows ?? [], period, today, range);
  const cursor = selected === undefined ? points.length - 1 : Math.min(selected, points.length - 1);
  const current = points[cursor];
  const high = Math.max(...points.map(p => p.high));
  const low = Math.min(...points.map(p => p.low));
  const pad = Math.max(1, Math.ceil((high - low) / 10));
  const x = (i:number) => (i - begin + .5) * 100 / (end - begin + 1);
  const y = (price:number) => 100 * (high + pad - price) / (high - low + 2 * pad);
  const width = Math.min(5, 65 / (end - begin + 1));
  const last = rows?.at(-1);
  const count = last?.hour === today ? last.count : 0;
  function inspect(e: PointerEvent<HTMLDivElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const at = (e.clientX - rect.left) * 100 / rect.width;
    select(points.reduce((best,p,i) => Math.abs(x(p.index)-at) < Math.abs(x(points[best].index)-at) ? i : best, 0));
  }

  return <section className="lm-product-panel lm-prices" aria-label={reference ? "平台参考行情" : "固定店铺行情"}>
    <div className="lm-library-head"><h2>{reference ? "平台参考行情" : "现货行情"}</h2><span>人民币 · 北京时间</span></div>
    {reference ? <p>取通过核验的平台标价中位数，仅供参考。店铺、优惠和库存可能变化，非成交价，不计算涨跌。</p> : <p>每店每天取最后一笔整盒现货标价，满 3 家取中位数。缺报留空，样本变动或缺日时不算涨跌。</p>}
    <div className="lm-price-chart">
      <div className="lm-prices-tabs" role="group" aria-label="行情周期">
        {periods.map(p => <button key={p} aria-pressed={period === p}
          onClick={() => { setPeriod(p); select(undefined); }}>{p}</button>)}
      </div>
      <div className="lm-price-toolbar">
        <span>{rows ? "今日 " + count + (reference ? " 个平台" : " 家" + (count < 3 ? " · 样本不足" : "")) : "今日样本待确认"}</span>
        <div role="group" aria-label="行情范围">
          {[30,90,365,0].map(n => <button key={n} aria-pressed={range === n}
            onClick={() => { setRange(n); select(undefined); }}>{n ? n + "日" : "全部"}</button>)}
        </div>
      </div>
      {!current ? <p role="status">{rows === null ? "行情暂时无法加载" : !rows ? "正在读取行情…" :
        reference ? "所选范围暂无平台参考价" : "所选范围暂无足够的同款现货报价"}</p> : <>
        <div className="lm-price-value" data-trend={Math.sign(current.change ?? 0)}>
          <strong>{money(current.close)}</strong>
          {current.change === null ? <span>暂无可比涨跌</span> :
            <b>{current.change > 0 && "+"}{current.change.toFixed(2)}%</b>}
        </div>
        <div className="lm-price-row"><span>{barLabel(current)}</span>
          <span>{current.days} 个报价日 · 最近报价日 {current.count} {reference ? "个平台" : "家"}</span></div>
        <div className="lm-price-row">
          <span>开 {money(current.open)}</span><span>高 {money(current.high)}</span>
          <span>低 {money(current.low)}</span><span>收 {money(current.close)}</span>
        </div>
        <div className="lm-price-plot" tabIndex={0} role="slider" aria-label={reference ? "查看平台参考行情" : "查看现货行情"}
          aria-valuemin={0} aria-valuemax={points.length-1} aria-valuenow={cursor}
          aria-valuetext={barLabel(current) + " " + money(current.close)}
          onKeyDown={e => {
            if (!["ArrowLeft","ArrowRight","Home","End"].includes(e.key)) return;
            e.preventDefault();
            select(e.key === "Home" ? 0 : e.key === "End" ? points.length-1 :
              Math.min(points.length-1, Math.max(0, cursor + (e.key === "ArrowLeft" ? -1 : 1))));
          }}
          onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); inspect(e); }}
          onPointerMove={inspect} onPointerLeave={e => { if (e.pointerType === "mouse") select(undefined); }}>
          {(high === low ? [high] : [high,low]).map(v =>
            <span key={v} className="lm-price-axis" style={{top:y(v)+"%"}}>{money(v)}</span>)}
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
            {[0,25,50,75,100].map(n => <path key={n} d={"M0 "+n+"H100"} stroke="var(--lemo-border)" />)}
            {points.map((p,i) => {
              const mid = x(p.index);
              const prev = points[i-1];
              if (period === "日线") return <path key={p.index} stroke="currentColor" strokeWidth="2"
                d={prev && p.change !== null ? "M"+x(prev.index)+" "+y(prev.close)+"L"+mid+" "+y(p.close)
                  : "M"+mid+" "+y(p.close)+"h0.1"} strokeLinecap="round" />;
              return <g key={p.index} data-trend={Math.sign(p.close-p.open)}>
                <path d={"M"+mid+" "+y(p.high)+"V"+y(p.low)} stroke="currentColor"/>
                <rect x={mid-width/2} width={width} y={Math.min(y(p.open),y(p.close))}
                  height={Math.max(1,Math.abs(y(p.open)-y(p.close)))} fill="currentColor"/>
              </g>;
            })}
            <path d={"M"+x(current.index)+" 0V100"} stroke="currentColor" strokeDasharray="3 3"/>
          </svg>
          <i data-active="true" style={{left:x(current.index)+"%",top:y(current.close)+"%"}}/>
        </div>
        <div className="lm-price-row">
          <span>{dateLabel(range ? today-(range-1)*24 : points[0].first)}</span>
          <span>滑动查看</span><span>{dateLabel(today)}</span>
        </div>
        <p>日线每天一个观测值。周一开周，周、月、年按自然周期内已有日价计算开高低收，边界周期保留整期记录。</p>
      </>}
    </div>
  </section>;
}
