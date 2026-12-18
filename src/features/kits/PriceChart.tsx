"use client";

import { useState, type PointerEvent } from "react";
import { dateLabel, markets, platforms, priceSeries, type Market, type Quote } from "@/lib/kitPrices";

const money = (n: number) => (n / 100).toFixed(2);

export default function PriceChart({ rows, today }: { rows: Quote[]; today: number }) {
  const [market, setMarket] = useState<Market>("all");
  const [period, setDays] = useState<number>();
  // rows 已逐日去重并倒序排列，默认窗口应能看到最近一段真实折线。
  const pair = rows.find((p,i) => rows[i+1]?.hour === p.hour-24);
  const days = period ?? (pair && pair.hour < today-28*24 && pair.hour >= today-88*24 ? 90 : 30);
  const [cursor, setCursor] = useState<number>();
  const points = priceSeries(rows, today, days, market);
  const latest = points.at(-1);
  const active = cursor === undefined ? undefined : points[cursor];
  const current = active ?? latest;
  const high = Math.max(...points.map(p => p.price));
  const low = Math.min(...points.map(p => p.price));
  const pad = Math.max(1, Math.ceil((high - low) * 0.1));
  const top = high + pad;
  const bottom = Math.max(0, low - pad);
  const start = points[0]?.hour ?? today;
  const x = (hour: number) => start === today ? 50 : (hour - start) * 100 / (today - start);
  const y = (price: number) => (top - price) * 100 / (top - bottom);

  function inspect(event: PointerEvent<HTMLDivElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    const at = (event.clientX - rect.left) * 100 / rect.width;
    setCursor(points.reduce((best, p, i) =>
      Math.abs(x(p.hour) - at) < Math.abs(x(points[best].hour) - at) ? i : best, 0));
  }

  return <div className="lm-price-chart">
    <div className="lm-price-toolbar">
      <h3>参考价走势</h3>
      <div role="group" aria-label="走势周期">
        {[7, 30, 90].map(n => <button key={n} aria-pressed={days === n}
          onClick={() => { setDays(n); setCursor(undefined); }}>{n}日</button>)}
      </div>
    </div>
    <aside className="lm-price-statement" aria-label="乐模消费倡议">
      <strong>本站反对价格炒作，倡导理性消费。</strong>
      <p>价格短期内快速上涨时，不建议追高买入。请结合实际需求和预算，在价格符合预期时购买。</p>
    </aside>
    <div className="lm-prices-tabs" role="group" aria-label="报价平台">
      {(["all", ...platforms] as const).map(m =>
        <button key={m} aria-pressed={market === m} onClick={() => { setMarket(m); setCursor(undefined); }}>
          {m === "all" ? "综合" : markets[m]}
        </button>)}
    </div>
    {!current ? <p role="status">近 {days} 天暂无对应报价</p> : <>
      <div className="lm-price-value" data-trend={current.move?.trend}>
        <strong>¥{money(current.price)}</strong>
        {current.move ? <b>{current.move.amount}　{current.move.percent}</b> : <span>暂无前日报价</span>}
      </div>
      <div className="lm-price-row">
        <span>{dateLabel(current.hour)} · {markets[current.source]}</span>
        <span>{current.hour === today ? "今日样本最低" : "历史报价"}</span>
      </div>
      <div className="lm-price-row">
        <span>前一日 {current.previous ? money(current.previous) : "—"}</span>
        <span>最高 {money(high)}</span><span>最低 {money(low)}</span>
      </div>
      <div className="lm-price-plot" data-trend={latest?.move?.trend}
        role="slider" tabIndex={0} aria-label="查看每日参考价"
        aria-valuemin={0} aria-valuemax={points.length - 1}
        aria-valuenow={active ? cursor : points.length - 1}
        aria-valuetext={dateLabel(current.hour) + " " + markets[current.source] + " " + money(current.price) + "元"}
        onKeyDown={e => {
          if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
          e.preventDefault();
          const next = (cursor ?? points.length - 1) + (e.key === "ArrowLeft" ? -1 : 1);
          setCursor(e.key === "Home" ? 0 : e.key === "End" ? points.length - 1 : Math.min(points.length - 1, Math.max(0, next)));
        }}
        onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); inspect(e); }}
        onPointerMove={inspect}
        onPointerLeave={e => { if (e.pointerType === "mouse") setCursor(undefined); }}
        onBlur={() => setCursor(undefined)}>
        {[0, 50, 100].map(n => <span className="lm-price-axis" key={n} style={{ top: n + "%" }}>
          {money(Math.round(top - (top - bottom) * n / 100))}
        </span>)}
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
          {[0, 25, 50, 75, 100].map(n => <path key={n} d={"M0 " + n + "H100"} stroke="var(--lemo-border)" />)}
          {points.map((p,i) => {
            const prev = points[i-1];
            if (!prev || prev.hour !== p.hour-24) return null;
            return <path key={p.hour} fill="currentColor" opacity="0.08"
              d={`M${x(prev.hour)} 100 V${y(prev.price)} L${x(p.hour)} ${y(p.price)} V100 Z`} />;
          })}
          <path d={points.map((p, i) => (points[i-1]?.hour === p.hour-24 ? "L" : "M") + x(p.hour) + " " + y(p.price)).join(" ")}
            fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
          <path d={"M0 " + y(current.price) + "H100 M" + x(current.hour) + " 0V100"} stroke="currentColor" strokeDasharray="3 3" />
        </svg>
        {points.map(p => <i key={p.hour} data-active={p === current} style={{ left: x(p.hour) + "%", top: y(p.price) + "%" }} />)}
      </div>
      <div className="lm-price-row"><span>{dateLabel(start).slice(5)}</span>
        <span>{points.length === 1 ? "仅一天报价" : "滑动查看"}</span>
        <span>{dateLabel(today).slice(5)}</span>
      </div>
      {points.length === 1 && <p>目前仅有一天报价，连续两天有报价后显示折线和涨跌幅。</p>}
      <p>综合价取当日已收录报价的最低值，不代表全网最低价。涨跌与前一日相比，缺报日断线。</p>
    </>}
  </div>;
}
