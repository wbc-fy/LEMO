"use client";

import { timeoutSignal } from "@/lib/timeoutSignal";
import { useCallback, useEffect, useRef, useState } from "react";
import MarketChart from "./MarketChart";
import DealerPrices from "./DealerPrices";
import type { Observation } from "@/lib/kitMarketBars";
import { pb } from "@/lib/pocketbase";
import { currentHour, dailyLowest, dailyPrices, dateLabel, dayStart, latestPlatformPrices, markets, platforms, type Quote } from "@/lib/kitPrices";
import type { Kit } from "@/lib/types";

const money = (cents: number) => cents ? "¥" + (cents / 100).toFixed(2) : "暂无报价";

// 对齐整五分钟导入，后台恢复时同步。日期仍按北京时间零点聚合。
export function usePriceWindow() {
  const read = () => Math.floor(Date.now() / 300000) * 300000;
  const [stamp, setStamp] = useState(read);
  useEffect(() => {
    const update = () => { if (!document.hidden) setStamp(read()); };
    const timer = setInterval(update, 30000);
    document.addEventListener("visibilitychange", update);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, []);
  return stamp;
}

async function readOrder() {
  const now = currentHour();
  const quotes = await pb().collection("kit_prices").getFullList<Quote>({
    filter: "hour >= " + dayStart(now), fields: "kit,hour,jd,taobao,pinduoduo",
    sort: "id", batch: 1000, requestKey: null, signal: timeoutSignal(12000),
  });
  const amounts: Record<string, number> = {};
  const labels: Record<string, string> = {};
  for (const [id, { cents, market }] of Object.entries(dailyLowest(quotes, now))) {
    amounts[id] = cents;
    labels[id] = money(cents) + " · " + markets[market] + "参考价";
  }
  return { amounts, labels };
}

export function usePriceOrder() {
  const cached = useRef<{ stamp: number; task: ReturnType<typeof readOrder> } | null>(null);
  return useCallback((stamp: number) => {
    if (cached.current?.stamp === stamp) return cached.current.task;
    const task = readOrder();
    cached.current = { stamp, task };
    task.catch(() => { if (cached.current?.task === task) cached.current = null; });
    return task;
  }, []);
}

export function useLatestPrices(rows: Kit[]) {
  type Loaded = { stamp: number; rows: Kit[]; prices: Record<string, string> };
  const loaded = useRef<Loaded | null>(null);
  const [prices, setPrices] = useState<Record<string, string>>({});
  const stamp = usePriceWindow();
  useEffect(() => {
    let active = true;
    // 只复用同一报价窗口中已成功加载的前缀。切换筛选、重试首屏或跨日均重新读取。
    const previous = loaded.current;
    const append = previous && previous.stamp === stamp && previous.rows.length < rows.length &&
      previous.rows.every((kit, index) => kit === rows[index]);
    const start = append ? previous.rows.length : 0;
    if (!append) {
      loaded.current = null;
      setPrices({});
    }
    if (!rows.length) return;
    async function load() {
      const db = pb();
      const result: Record<string, string> = append ? { ...previous.prices } : {};
      const now = currentHour();
      for (let i = start; i < rows.length && active; i += 40) {
        const filter = rows.slice(i, i + 40).map(k => db.filter("kit={:id}", { id: k.id })).join(" || ");
        const batch = await db.collection("kit_prices").getFullList<Quote>({
          filter: "hour >= " + dayStart(now) + " && (" + filter + ")", requestKey: null,
        });
        for (const [id, { cents, market }] of Object.entries(dailyLowest(batch, now))) {
          result[id] = money(cents) + " · " + markets[market] + "参考价";
        }
      }
      if (active) {
        loaded.current = { stamp, rows, prices: result };
        setPrices(result);
      }
    }
    void load().catch(() => { /* 续页失败不清空旧报价，下次追加从成功位置补查 */ });
    return () => { active = false; };
  }, [rows, stamp]);
  return prices;
}

export default function KitPrices({ id, onInspect }: { id: string; onInspect?: () => void }) {
  const stamp = usePriceWindow();
  const today = dayStart(Math.floor(stamp / 3600000));
  return <>
    <PricePanel key={id} id={id} stamp={stamp} today={today} onInspect={onInspect} />
    <DealerPrices id={id} today={today} stamp={stamp} />
  </>;
}

function PricePanel({ id, stamp, today, onInspect }: { id: string; stamp: number; today: number; onInspect?: () => void }) {
  const [snapshot, setSnapshot] = useState<{ id: string; data: Quote[]; failed: boolean }>();
  const [history, setHistory] = useState(false);
  const now = Math.floor(stamp / 3600000);
  const [range, setRange] = useState<number>();
  const [showLow, setShowLow] = useState(false);
  const [market, setMarket] = useState<{ days: Observation[]; reference?: boolean; failed?: boolean }>();
  useEffect(() => {
    let active = true;
    void pb().send<{ days: Observation[]; reference?: boolean }>("/api/lemo/kit-market", {
      method: "GET", query: { kit: id }, requestKey: null, signal: timeoutSignal(12000),
    }).then(data => {
      if (!Array.isArray(data.days)) throw new Error("行情格式异常");
      if (active) setMarket({ days: data.days.filter(d => d.cents > 0 && d.hour <= today), reference: data.reference });
    }).catch(() => {
      if (active) setMarket(prev => ({ days: prev?.days ?? [], reference: prev?.reference, failed: true }));
    });
    return () => { active = false; };
  }, [id, stamp, today]);
  useEffect(() => {
    let active = true;
    const db = pb();
    // 最近报价可能早于图表窗口，只取当前型号的报价字段。
    const filter = db.filter("kit={:id} && hour >= {:start}", { id, start: today - 90 * 24 });
    void db.collection("kit_prices").getFullList<Quote>({
      filter, fields: "kit,hour,jd,taobao,pinduoduo", sort: "-hour", requestKey: null,
      signal: timeoutSignal(12000),
    }).then(data => { if (active) setSnapshot({ id, data, failed: false }); })
      .catch(() => {
        if (active) setSnapshot(prev => ({ id, data: prev?.id === id ? prev.data : [], failed: true }));
      });
    return () => { active = false; };
  }, [id, stamp, today]);

  const current = snapshot?.id === id ? snapshot : undefined;
  const rows = dailyPrices(current?.data ?? [], now);
  const [archive, setArchive] = useState<{ key: string; data: Quote[] | null }>();
  const key = id + "/" + today;
  const older = archive?.key === key ? archive.data : undefined;
  const missing = platforms.some(m => !rows.some(row => row[m]));
  // 近期无记录也可能有长期未更新的型号。历史按型号及北京日期复用，不随每次轮询重复拉取。
  const longTrend = (showLow || !market?.days.length) && (range === 0 || range === 365);
  const needOlder = history || longTrend || (missing && current && (!current.failed || rows.length > 0));
  const loadOlder = Boolean(needOlder && older === undefined);
  useEffect(() => {
    if (!loadOlder) return;
    let active = true;
    const db = pb();
    const filter = db.filter("kit={:id} && hour < {:start}", { id, start: today - 90 * 24 });
    void db.collection("kit_prices").getFullList<Quote>({
      filter, fields: "kit,hour,jd,taobao,pinduoduo", sort: "-hour", requestKey: null,
      signal: timeoutSignal(12000),
    }).then(data => { if (active) setArchive({ key, data }); })
      .catch(() => { if (active) setArchive({ key, data: null }); });
    return () => { active = false; };
  }, [id, key, loadOlder, today]);
  useEffect(() => {
    setArchive(prev => prev?.data === null ? undefined : prev);
  }, [stamp]);
  const latest = latestPlatformPrices([...(current?.data ?? []), ...(older ?? [])], now);
  const hasPrice = latest.some(quote => quote.cents);
  const daily = [...rows, ...dailyPrices(older ?? [], today - 1)];
  const past = daily.filter(row => row.hour < today);
  const median = market?.days.at(-1);
  const low = daily[0];
  const lowest = !median || (showLow && hasPrice);
  const last = lowest ? low?.hour : median?.hour;
  const age = last === undefined ? 0 : (today - last) / 24;
  const days = range ?? (age < 30 ? 30 : age < 90 ? 90 : 0);
  const failed = current?.failed || market?.failed || older === null;
  if (!market || !current || (!hasPrice && !median)) {
    const loading = !market || !current || loadOlder;
    return <p id="kit-prices" className="lm-product-panel lm-prices" role="status">
      {loading ? "正在加载报价…" : failed ? "报价暂时无法加载" : "暂无价格数据"}
    </p>;
  }

  return <section className="lm-product-panel lm-prices" id="kit-prices" aria-label="价格行情"
    onClickCapture={event => {
      if ((event.target as Element).closest('button, [role="slider"]')) onInspect?.();
    }}
    onKeyDownCapture={event => {
      if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key) &&
          (event.target as Element).closest('[role="slider"]')) onInspect?.();
    }}>
    <div className="lm-library-head"><h2>价格行情</h2><span>仅供参考</span></div>
    {failed && <p role="status">部分报价加载失败，已保留可用数据。</p>}
    <div className="lm-price-options" role="group" aria-label="价格走势">
      {median && <button aria-pressed={!lowest} onClick={() => setShowLow(false)}>
        {market.reference ? "平台参考价" : "市场参考价"}
        <strong>{money(median.cents)}</strong>
        <time>{median.hour === today ? "今日" : dateLabel(median.hour)} · {median.count}{market.reference ? "个平台" : "家店"}</time>
      </button>}
      {low && <button aria-pressed={lowest} onClick={() => setShowLow(true)}>
        {low.hour === today ? "今日最低" : "最近单日最低"}
        <strong>{money(Math.min(...platforms.map(m => low[m]).filter(Boolean)))}</strong>
        <time>{dateLabel(low.hour)}</time>
      </button>}
    </div>
    {hasPrice && <dl aria-live="polite">{latest.map(({market, cents, date, status}) =>
      <div key={market}>
        <dt>{markets[market]}</dt>
        <dd>{cents ? money(cents) : loadOlder ? "查询中…" : older === null || current.failed ? "查询失败" : "暂无报价"}
          {date && <time dateTime={date}>{date}<br/>{status}</time>}
        </dd>
      </div>
    )}</dl>}
    <MarketChart key={String(lowest) + today} rows={market.days} daily={daily} lowest={lowest}
      reference={!!market.reference} today={today} range={days} setRange={setRange} pending={loadOlder} />
    <details>
      <summary>价格说明</summary>
      {median && <p>{market.reference ? "平台参考价取核验通过的平台标价中位数，不计算涨跌。" :
        "每店每天取最后一笔整盒现货标价，满 3 家取中位数。缺日或样本变化时不算涨跌。"}</p>}
      {median && <p>周一开周，周、月、年按自然周期内已有日价计算开高低收，边界周期保留整期记录。</p>}
      <p>人民币计价，按北京时间统计。各平台显示最近有效报价，超过 7 天标为已过期。最低价走势只统计实际采集日。</p>
      <p>数据来自拼多多、淘宝、京东的部分商品报价，可能延迟或有误。报价不代表全网最低价、实时库存或成交价。运费和个人优惠可能另计，请核对版本和规格，以商家结算页为准。</p>
    <aside className="lm-price-statement" aria-label="乐模消费倡议">
      <strong>本站反对价格炒作，倡导理性消费。</strong>
      <p>价格短期内快速上涨时，不建议追高买入。请结合实际需求和预算，在价格符合预期时购买。</p>
    </aside>
    </details>
    {hasPrice && <details onToggle={event => {
      setHistory(event.currentTarget.open);
      if (event.currentTarget.open) onInspect?.();
    }}>
        <summary>历史价格</summary>
        {past.length > 0 &&
          <div className="lm-prices-history"><table aria-label="历史价格">
            <thead><tr><th>日期</th>{platforms.map(m => <th key={m}>{markets[m]}</th>)}</tr></thead>
            <tbody>{past.map(row => <tr key={row.hour}><th scope="row">{dateLabel(row.hour)}</th>
              {platforms.map(m => <td key={m}>{row[m] ? money(row[m]) : "—"}</td>)}
            </tr>)}</tbody>
          </table></div>}
        {older === undefined ? <p>正在加载更早记录…</p> : older === null ? <p>更早的价格暂时无法加载</p> : !past.length && <p>暂无历史报价</p>}
    </details>}
  </section>;
}
