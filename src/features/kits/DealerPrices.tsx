"use client";

import { useEffect, useState } from "react";
import { pb } from "@/lib/pocketbase";
import { dateLabel, markets } from "@/lib/kitPrices";

type Dealer = {
  platform: keyof typeof markets;
  shop: string;
  guide: boolean;
  variant?: string;
  label: string;
  url: string;
  referenceCents: number;
  preorder: null | { total: number; deposit: number; balance: number; ship: string };
};

const price = (cents: number) => "¥" + (cents / 100).toFixed(2);

function Offer({ row }: { row: Dealer }) {
  const p = row.preorder;
  return <li>
    <a href={row.url} target="_blank" rel="noopener noreferrer nofollow">
      <span>{markets[row.platform]} · {row.shop}</span>
      <span>{row.guide ? "导购页" : "商品页"} ↗</span>
    </a>
    {row.variant && <p>已审核 · {row.variant}</p>}
    {p ? <>
      <div>
        <strong>{p.total ? "预订全款 " + price(p.total) : "全款未公布"}</strong>
        {p.deposit > 0 && <span>定金 {price(p.deposit)}</span>}
        {p.balance > 0 && <span>尾款 {price(p.balance)}</span>}
        {!p.total && !p.deposit && !p.balance && <span>页面标价 {price(row.referenceCents)}（款项待确认）</span>}
      </div>
      <p>预计出货 · {p.ship || "未公布"}</p>
    </> : <div><strong>{price(row.referenceCents)}</strong><span>页面{row.label}</span></div>}
  </li>;
}

export default function DealerPrices({ id, today, stamp }: { id: string; today: number; stamp: number }) {
  const [rows, setRows] = useState<Dealer[]>([]);
  useEffect(() => {
    let active = true;
    setRows([]);
    void pb().send<{ hour: number; rows: Dealer[] }>("/api/lemo/kit-dealers", {
      method: "GET", query: { kit: id }, requestKey: null,
    }).then(data => {
      if (active && data.hour === today && Array.isArray(data.rows)) setRows(data.rows);
    }).catch(() => { if (active) setRows([]); });
    return () => { active = false; };
  }, [id, today, stamp]);
  if (!rows.length) return null;
  const orders = rows.filter(row => row.preorder);
  const other = rows.filter(row => !row.preorder);
  return <section className="lm-product-panel lm-dealers" aria-label="店铺报价与预订">
    <div className="lm-library-head"><h2>店铺报价与预订</h2><span>{dateLabel(today)}</span></div>
    {orders.length > 0 && <>
      <h3>预订信息</h3>
      <ul>{orders.map(row => <Offer row={row} key={JSON.stringify([row.url,row.variant,row.label,row.referenceCents,row.preorder])} />)}</ul>
      <p>定金和尾款不代表全款。出货时间以店铺通知为准。</p>
    </>}
    {other.length > 0 && <details open={!orders.length}>
      <summary>店铺参考价 · {other.length} 条</summary>
      <ul>{other.map(row => <Offer row={row} key={JSON.stringify([row.url,row.variant,row.label,row.referenceCents,row.preorder])} />)}</ul>
    </details>}
    <p>仅经核实的现货价计入走势。请在下单前核对版本、库存和优惠条件。</p>
  </section>;
}
