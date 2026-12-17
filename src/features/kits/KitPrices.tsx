"use client";

import { useEffect, useState } from "react";
import DealerPrices from "./DealerPrices";
import PriceChart from "./PriceChart";
import { pb } from "@/lib/pocketbase";
import { currentHour, dailyPrices, dateLabel, dayStart, markets, platforms, type Quote } from "@/lib/kitPrices";
import type { Kit } from "@/lib/types";

const money = (cents: number) => cents ? "¥" + (cents / 100).toFixed(2) : "暂无报价";

// 跨日清掉昨天的报价，待采集和导入完成后再刷新。后台标签页重新可见时同步。
function usePriceWindow() {
  const read = () => {
    const start = dayStart(currentHour());
    return start * 3600000 + (Date.now() >= start * 3600000 + 900000 ? 900000 : 0);
  };
  const [stamp, setStamp] = useState(read);
  useEffect(() => {
    const update = () => setStamp(read());
    const midnight = dayStart(currentHour()) * 3600000;
    const next = Date.now() < midnight + 900000 ? midnight + 900000 : midnight + 86400000;
    const timer = setTimeout(update, next - Date.now() + 100);
    document.addEventListener("visibilitychange", update);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, [stamp]);
  return stamp;
}

export function useLatestPrices(rows: Kit[]) {
  const [prices, setPrices] = useState<Record<string, string>>({});
  const stamp = usePriceWindow();
  useEffect(() => {
    let active = true;
    const db = pb();
    async function load() {
      const result: Record<string, string> = {};
      const now = currentHour();
      for (let i = 0; i < rows.length && active; i += 40) {
        const filter = rows.slice(i, i + 40).map(k => db.filter("kit={:id}", { id: k.id })).join(" || ");
        const batch = await db.collection("kit_prices").getFullList<Quote>({
          filter: "hour >= " + dayStart(now) + " && (" + filter + ")", requestKey: null,
        });
        for (const row of dailyPrices(batch, now)) {
          const best = platforms.filter(m => row[m]).sort((a, b) => row[a] - row[b])[0];
          result[row.kit] = money(row[best]) + " · " + markets[best] + "参考价";
        }
      }
      if (active) setPrices(result);
    }
    setPrices({});
    void load().catch(() => { if (active) setPrices({}); });
    return () => { active = false; };
  }, [rows, stamp]);
  return prices;
}

export default function KitPrices({ id }: { id: string }) {
  const [rows, setRows] = useState<Quote[] | null>();
  const [history, setHistory] = useState(false);
  const [older, setOlder] = useState<Quote[] | null>();
  const stamp = usePriceWindow();
  const today = Math.floor(stamp / 3600000);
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
    <DealerPrices id={id} today={today} stamp={stamp} />
    <section className="lm-product-panel lm-prices" id="kit-prices">
    <div className="lm-library-head"><h2>平台参考价</h2><span>仅供参考</span></div>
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
