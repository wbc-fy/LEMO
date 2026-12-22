"use client";

import { timeoutSignal } from "@/lib/timeoutSignal";
import { useCallback, useEffect, useRef, useState } from "react";
import MarketChart from "./MarketChart";
import DealerPrices from "./DealerPrices";
import PriceChart from "./PriceChart";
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

export default function KitPrices({ id }: { id: string }) {
  const [snapshot, setSnapshot] = useState<{ id: string; data: Quote[]; failed: boolean }>();
  const [history, setHistory] = useState(false);
  const stamp = usePriceWindow();
  const now = Math.floor(stamp / 3600000);
  const today = dayStart(now);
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
  const needOlder = history || (missing && current && (!current.failed || rows.length > 0));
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
  const past = history ? [...rows.filter(row => row.hour < today), ...dailyPrices(older ?? [], today - 1)] : [];

  return <>
    <MarketChart key={id} id={id} stamp={stamp} today={today} />
    <DealerPrices id={id} today={today} stamp={stamp} />
    <section className="lm-product-panel lm-prices" id="kit-prices">
    <div className="lm-library-head"><h2>平台低价参考</h2><span>仅供参考</span></div>
    <p>各平台独立显示最近一次有效报价，采集日期按北京时间计算。超过 7 天标为已过期。</p>
    {current?.failed && <p role="status">{hasPrice ? "刷新失败，暂时显示上次加载的报价。" : "报价暂时无法加载"}</p>}
    {!current ? <p role="status">正在加载报价…</p> : (!current.failed || hasPrice) && <>
      <dl aria-live="polite">{latest.map(({market, cents, date, status}) =>
        <div key={market}>
          <dt>{markets[market]}{date && <time dateTime={date}>{date} · {status}</time>}</dt>
          <dd>{cents ? money(cents) : older === undefined ? "查询中…" : older === null ? "查询失败" : "暂无报价"}</dd>
        </div>
      )}</dl>
      <p>数据来自拼多多、淘宝、京东的部分商品报价，可能延迟或有误。报价不代表全网最低价、实时库存或成交价。运费和个人优惠可能另计，请核对版本和规格，以商家结算页为准。历史曲线只显示实际采集日的低价。</p>
      <PriceChart key={today} rows={rows} today={today} />
      <details onToggle={event => { setHistory(event.currentTarget.open); }}>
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
