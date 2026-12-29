"use client";

import { businessApi } from "@/lib/edition/business";
import { timeoutSignal } from "@/lib/timeoutSignal";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import Button from "@/components/ui/Button";
import { sharedAccount } from "@/lib/api/core/site-routing";
import { pb, toolPb } from "@/lib/pocketbase";
import type { SyncReport } from "@/lib/modelSync";

type CoverStatus = {at:number; status:"failed"} | {
  at:number; status:"completed"; total:number; missing:number; filled:number; reasons:Record<string,number>;
};
type State = {covers?:CoverStatus|null; running:boolean; queued:boolean; report:SyncReport|null};

export default function SyncPanel() {
  const [state,setState] = useState<State>();
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const load = useCallback(async (submit=false)=>{
    setBusy(true);
    try {
      const res = await fetch(businessApi("/api/model-sync/admin"), {method:submit?"POST":"GET",
        headers:{"X-Lemo-Sync":"1",Authorization:"Bearer "+(sharedAccount ? toolPb() : pb()).authStore.token},signal:timeoutSignal(8000)});
      if (!res.ok) throw Error(res.status===403?"请使用管理员账号重新登录":"采集服务暂时不可用");
      setState(await res.json());
      setError("");
    } catch(e) { setError(e instanceof Error ? e.message : "读取失败"); }
    finally { setBusy(false); }
  },[]);
  useEffect(()=>{ void load(); },[load]);
  const pending = state?.running || state?.queued;
  useEffect(()=>{
    if (!pending || busy) return;
    const timer=setTimeout(()=>void load(),10000);
    return ()=>clearTimeout(timer);
  },[pending,busy,load]);
  const covers = state?.covers;
  const rows = state?.report?.manufacturers ?? [];
  return <section className="lm-sync">
    <div className="lm-library-head">
      <div><h2>{rows.length} 家厂商 · {rows.reduce((n,r)=>n+r.total,0)} 款模型</h2>
        <p>{state?.report ? "上次采集 "+new Date(state.report.updated).toLocaleString("zh-CN",{hour12:false}) : "暂无采集报告"}</p>
      </div>
      <Button type="button" size="sm" variant="soft" disabled={busy || !!pending} onClick={()=>load(!error)}>
        {error?"重试":state?.running?"采集中":pending?"已排队":"立即采集"}
      </Button>
    </div>
    <p className="lm-meta" role="status">{error || (pending ? "等待常驻任务完成，每 10 秒刷新。长时间排队请检查采集进程。" :
      "每轮结束 6 小时后自动采集。展开厂商查看待核条目、异常与缺图型号。")}</p>
    {covers && <div className="lm-library-facts">
      <strong>全库自动补图 · {covers.status === "failed" ? "巡检失败" : "巡检完成"}</strong>
      <p className="lm-meta">{new Date(covers.at*1000).toLocaleString("zh-CN",{timeZone:"Asia/Shanghai",hour12:false})}（北京时间）</p>
      {covers.status === "completed" && <>
        <p>已检查 {covers.total} 款 · 缺图 {covers.missing} 款 · 当日已补 {covers.filled} 款</p>
        <p className="lm-meta">{Object.entries(covers.reasons).map(([reason,n])=>reason+" "+n).join(" · ")}</p>
      </>}
    </div>}
    <div className="lm-library-grid">
      {rows.map(row=><details key={row.brand} className="lm-library-facts">
        <summary><strong>{row.brand}</strong><span>{row.total} 款 · 新增 {row.added}</span>
          <small>缺图 {row.missing.length}　待核 {row.review.length}　异常 {row.errors.length}</small>
        </summary>
        {[...row.errors,...row.review].map((issue,i)=>
          <a key={i} href={issue.url} target="_blank" rel="noopener noreferrer">{issue.name || "来源页"} · {issue.reason} ↗</a>)}
        {row.missing.map(({id,name})=><Link key={id} href={"/kits/"+id}>待补首图 · {name} ›</Link>)}
        {!row.errors.length && !row.review.length && !row.missing.length && <p className="lm-meta">本轮没有待处理项</p>}
      </details>)}
    </div>
  </section>;
}
