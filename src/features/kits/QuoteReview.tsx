"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { siteKit } from "@lemo/cabinet/links";
import { z } from "zod";
import { submitQuoteReview } from "@/lib/api/kits/prices";
import { isUniqueConflict } from "@/lib/api/core";
import { currentHour, dayStart, markets } from "@/lib/kitPrices";
import { useAuth } from "@/features/auth/useAuth";

const labels = { stock: "整盒现货", deposit: "预订定金", balance: "预订尾款", total: "预订全款" };
const number = z.string().regex(/^[1-9]\d{0,19}$/);
const quote = z.object({
  kit: z.string().regex(/^(?:kit:)?[a-z0-9]{15}$/), platform: z.enum(["taobao","jd","pinduoduo"]),
  title: z.string().trim().min(1).max(180), shop: z.string().trim().min(1).max(80),
  variant: z.string().trim().min(1).max(100), sku: z.union([number,z.literal("")]),
  item: number, tmall: z.boolean(), cents: z.number().int().min(1).max(99999999),
  kind: z.enum(["stock","deposit","balance","total"]), ship: z.string().max(32),
  captured: z.number().int().positive(),
});
type Draft = z.infer<typeof quote>;

function fresh(d: Draft) {
  return d.captured <= Date.now()+60000 && d.captured >= dayStart(currentHour())*3600000;
}

export default function QuoteReview({ id, name }: { id: string; name: string }) {
  const { user, ready, isRemote } = useAuth();
  const local = siteKit(id);
  const account = local ? user?.id : undefined;
  const [pending,setDraft] = useState<(Draft & { account?: string })>();
  const draft = pending?.kit === id && pending.account === account ? pending : undefined;
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState("");
  const key = "lemo.quote."+id;
  useEffect(()=>{
    const read = () => {
      if (!location.hash.startsWith("#quote=") || (local && !account)) return;
      setDraft(undefined);
      try {
        const raw = location.hash==="#quote=resume" ? sessionStorage.getItem(key) :
          decodeURIComponent(location.hash.slice(7,12007));
        const d = quote.parse(JSON.parse(raw || ""));
        if (d.kit!==id || !fresh(d)) throw Error();
        if (local) history.replaceState(history.state,"",location.pathname+location.search);
        setDraft({...d,account});
        setMessage("");
      } catch { setMessage("报价已过期或字段不完整，请回商品页重新采集。"); }
    };
    read();
    window.addEventListener("hashchange",read);
    return ()=>window.removeEventListener("hashchange",read);
  },[id,key,account,local]);

  function clear() {
    setDraft(undefined);
    sessionStorage.removeItem(key);
    history.replaceState(history.state,"",location.pathname+location.search);
  }

  async function submit() {
    if (!draft || busy || !user || !isRemote) return;
    if (!fresh(draft)) { clear(); setMessage("报价已跨日，请重新采集。"); return; }
    setBusy(true);
    try {
      const { account: expected, ...quote } = draft;
      await submitQuoteReview(expected ?? user.id, quote);
      clear();
      setMessage("已提交审核。只有审核通过的整盒现货价会计入走势。");
    } catch (error) {
      setMessage(isUniqueConflict(error) ? "同款同规格已有待审核报价。" : "提交未成功，请检查登录状态、商品规格和款项，稍后重试。");
    } finally { setBusy(false); }
  }

  if (!draft && !message) return null;
  return <section className="lm-product-panel lm-quote-review">
    <h2>核对采集报价</h2>
    {draft && <>
      <strong>{name} · {labels[draft.kind]} ¥{(draft.cents/100).toFixed(2)}</strong>
      <p>{draft.title}</p>
      <p>{draft.tmall ? "天猫" : markets[draft.platform]} · {draft.shop} · {draft.variant}</p>
      <p>商品编号 {draft.item}{draft.sku && " · 规格编号 "+draft.sku}</p>
      {draft.kind!=="stock" && <p>预计出货 · {draft.ship || "未公布"}</p>}
      <p>请确认是同一版本。审核通过后会公开店铺、商品链接、规格、金额和出货信息。</p>
      <div>
        <button className="lm-btn lm-btn--soft" disabled={busy} onClick={()=>{clear();setMessage("");}}>取消</button>
        {!local && ready && isRemote && !user ?
          <Link className="lm-btn lm-btn--primary" href={"/login?returnTo="+encodeURIComponent("/kits/"+id+"#quote=resume")}
            onClick={()=>sessionStorage.setItem(key,JSON.stringify(draft))}>登录后核对</Link> :
          <button className="lm-btn lm-btn--primary" disabled={busy || !ready || !user || !isRemote} onClick={submit}>
            {busy ? "正在提交…" : "确认提交审核"}
          </button>}
      </div>
      {ready && !isRemote && <p>离线模式下无法提交，请在扩展中导出报价。</p>}
    </>}
    {message && <p role="status">{message}</p>}
  </section>;
}
