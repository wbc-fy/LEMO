"use client";

import { useState, type PointerEvent } from "react";
import { dateLabel, markets, platforms, type Market, type Quote } from "@/lib/kitPrices";
import { bars, barLabel, periods, type Observation } from "@/lib/kitMarketBars";

const money = (cents: number) => "¥" + (cents / 100).toFixed(2);

type Props = {
  today: number;
  range: number;
  setRange: (days: number) => void;
  rows: Observation[];
  daily: Quote[];
  lowest: boolean;
  reference: boolean;
  pending: boolean;
};

export default function MarketChart({ today, range, setRange, rows, daily, lowest, reference, pending }: Props) {
  const [cycle, setPeriod] = useState<typeof periods[number]>("日线");
  const [market, setMarket] = useState<Market>("all");
  const [selected, select] = useState<number>();
  const period = lowest ? "日线" : cycle;
  const series = lowest ? daily.map(row => {
    const prices = platforms.filter(m => (market === "all" || m === market) && row[m] > 0).map(m => row[m]);
    return { hour: row.hour, cents: prices.length ? Math.min(...prices) : 0, count: prices.length, comparable: false };
  }).reverse() : rows;
  const {points, begin, end} = bars(series, period, today, range);
  const cursor = selected === undefined ? points.length - 1 : Math.min(selected, points.length - 1);
  const current = points[cursor];
  const high = Math.max(...points.map(p => p.high));
  const low = Math.min(...points.map(p => p.low));
  const pad = Math.max(1, Math.ceil((high - low) / 10));
  const x = (i:number) => (i - begin + .5) * 100 / (end - begin + 1);
  const y = (price:number) => 100 * (high + pad - price) / (high - low + 2 * pad);
  const width = Math.min(5, 65 / (end - begin + 1));
  function inspect(e: PointerEvent<HTMLDivElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const at = (e.clientX - rect.left) * 100 / rect.width;
    select(points.reduce((best,p,i) => Math.abs(x(p.index)-at) < Math.abs(x(points[best].index)-at) ? i : best, 0));
  }

  return <div className="lm-price-chart">
      {lowest ? <div className="lm-prices-tabs" role="group" aria-label="报价平台">
        {(["all", ...platforms] as const).map(m => <button key={m} aria-pressed={market === m}
          onClick={() => { setMarket(m); select(undefined); }}>{m === "all" ? "综合" : markets[m]}</button>)}
      </div> : <div className="lm-prices-tabs" role="group" aria-label="行情周期">
        {periods.map(p => <button key={p} aria-pressed={period === p}
          onClick={() => { setPeriod(p); select(undefined); }}>{p}</button>)}
      </div>}
      <div className="lm-price-toolbar" role="group" aria-label="行情范围">
        {[7,30,90,365,0].map(n => <button key={n} aria-pressed={range === n}
          onClick={() => { setRange(n); select(undefined); }}>{n === 365 ? "1年" : n ? n + "日" : "全部"}</button>)}
      </div>
      {!current ? <p className="lm-price-unavailable" role="status">{pending ? "正在加载历史报价…" : "所选范围暂无报价"}</p> : <>
        <div className="lm-price-value" data-trend={Math.sign(current.change ?? 0)}>
          <strong>{money(current.close)}</strong>
          {lowest || reference ? <span>{barLabel(current)}</span> : current.change === null ? <span>暂无可比涨跌</span> :
            <b>{current.change > 0 && "+"}{current.change.toFixed(2)}%</b>}
        </div>
        <div className="lm-price-row"><span>{lowest ? (market === "all" ? "当日最低" : markets[market]) : reference ? "平台中位价" : barLabel(current)}</span>
          <span>{current.days} 个报价日 · 最近报价日 {current.count} {reference || lowest ? "个平台" : "家"}</span></div>
        <div className="lm-price-row">
          {period === "日线" ? <><span>区间最低 {money(low)}</span><span>区间最高 {money(high)}</span></> : <>
            <span>开 {money(current.open)}</span><span>高 {money(current.high)}</span>
            <span>低 {money(current.low)}</span><span>收 {money(current.close)}</span></>}
        </div>
        <div className="lm-price-plot" tabIndex={0} role="slider" aria-label={lowest ? "查看最低价走势" : reference ? "查看平台参考行情" : "查看现货行情"}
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
                d={prev && (lowest || reference ? p.first === prev.last + 24 : p.change !== null) ? "M"+x(prev.index)+" "+y(prev.close)+"L"+mid+" "+y(p.close)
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
      </>}
    </div>;
}
