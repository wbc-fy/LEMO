"use client";

import { timeoutSignal } from "@/lib/timeoutSignal";
import { useCallback, useEffect, useRef, useState } from "react";
import MarketChart from "./MarketChart";
import DealerPrices from "./DealerPrices";
import PriceChart from "./PriceChart";
import { pb } from "@/lib/pocketbase";
import { currentHour, dailyLowest, dailyPrices, dateLabel, dayStart, markets, platforms, type Quote } from "@/lib/kitPrices";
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

export default function KitPrices({ id }: { id: string }) {
  const [rows, setRows] = useState<Quote[] | null>();
  const [history, setHistory] = useState(false);
  const [older, setOlder] = useState<Quote[] | null>();
  const stamp = usePriceWindow();
  const today = dayStart(Math.floor(stamp / 3600000));
  useEffect(() => {
    let active = true;
    const db = pb();
    // 额外读取一天，供 90 日线首个样本计算涨跌。
    const filter = db.filter("kit={:id} && hour >= {:start}", { id, start: today - 90 * 24 });
    void db.collection("kit_prices").getFullList<Quote>({ filter, requestKey: null })
      .then(data => { if (active) setRows(dailyPrices(data, currentHour())); })
      .catch(() => { if (active) setRows(null); });
    return () => { active = false; };
  }, [id, stamp, today]);
  useEffect(() => {
    if (!history) return;
    let active = true;
    const db = pb();
    setOlder(undefined);
    const filter = db.filter("kit={:id} && hour < {:start}", { id, start: today - 90 * 24 });
    void db.collection("kit_prices").getFullList<Quote>({ filter, requestKey: null })
      .then(data => { if (active) setOlder(dailyPrices(data, today - 1)); })
      .catch(() => { if (active) setOlder(null); });
    return () => { active = false; };
  }, [id, today, history]);

  const current = rows?.find(row => row.hour === today);
  const recent = rows?.filter(row => row.hour < today) ?? [];
  const past = [...recent, ...(older ?? [])];

  return <>
    <MarketChart key={id} id={id} stamp={stamp} today={today} />
    <DealerPrices id={id} today={today} stamp={stamp} />
    <section className="lm-product-panel lm-prices" id="kit-prices">
    <div className="lm-library-head"><h2>平台低价参考</h2><span>仅供参考</span></div>
    <p>数据来自拼多多、淘宝、京东的部分商品报价，可能有遗漏、延迟或误差。请核对款式和优惠条件，以实际结算价为准。</p>
    {rows == null ? <p role="status">{rows === null ? "报价暂时无法加载" : "正在加载报价…"}</p> : <>
      <dl>{platforms.map(m => <div key={m}>
        <dt>{markets[m]}</dt><dd>{money(current?.[m] ?? 0)}</dd>
      </div>)}</dl>
      <p>{dateLabel(today)} · 北京时间，按各平台当日已收录的同款报价取低，不含运费和个人优惠。</p>
      <PriceChart key={today} rows={rows} today={today} />
      <details onToggle={event => { if (event.currentTarget.open) setHistory(true); }}>
        <summary>历史价格</summary>
        {past.length > 0 &&
          <div className="lm-prices-history"><table aria-label="历史价格">
            <thead><tr><th>日期</th>{platforms.map(m => <th key={m}>{markets[m]}</th>)}</tr></thead>
            <tbody>{past.map(row => <tr key={row.hour}><th scope="row">{dateLabel(row.hour)}</th>
              {platforms.map(m => <td key={m}>{row[m] ? money(row[m]) : "—"}</td>)}
            </tr>)}</tbody>
          </table></div>}
        {older === undefined ? <p>正在加载更早记录…</p> : older === null ? <p>更早的价格暂时无法加载</p> : !past.length && <p>暂无历史报价</p>}
      </details>
    </>}
    </section>
  </>;
}
