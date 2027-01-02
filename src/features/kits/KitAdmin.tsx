"use client";

import { catalogAccess } from "@/lib/edition/access";
import ChoiceMenu from "@/components/ui/ChoiceMenu";
import { useState } from "react";
import { z } from "zod";
import { listKitRequests, reviewKitRequest, type Suggestion } from "@/lib/api/kits/requests";
import { saveKit, type KitInput } from "@/lib/api/admin/content";
import { kitInputSchema } from "@/lib/formSchemas";
import { kitCodes } from "@/lib/kitProduct";
import { kitFields } from "@/lib/config";
import type { Kit } from "@/lib/types";
import Button from "@/components/ui/Button";

export function KitFields({ details, change }: { details: Partial<KitInput>; change: (data: Partial<KitInput>) => void }) {
  return <details className="lm-publish__detail" open>
    <summary>商品版本与来源</summary>
    <div className="lm-library-fields">
      {(Object.keys(kitFields) as (keyof typeof kitFields)[]).map(key =>
        <label key={key} className="lm-field">{kitFields[key]}
          {key === "productType" ? <ChoiceMenu label="商品类型" value={details[key] ?? ""}
            options={[{value:"",label:"待核对"},"拼装","成品"]} onChange={productType => change({ ...details, productType })} /> : <input className="lm-input" value={details[key] ?? ""} type={key === "releaseDate" ? "date" : key.endsWith("Url") ? "url" : "text"}
            onChange={e => change({ ...details, [key]: e.target.value })} />}
        </label>)}
    </div>
  </details>;
}

export function LibraryOperations({ list, refresh, site }: {
  list: (Kit & { siteRetired?: boolean })[]; refresh: () => void; site: boolean;
}) {
  // 申请归当前站。切换到共享目录时仅保留有权限的导入操作。
  const reviewHere = catalogAccess.reviewsHere(site);
  const [input, setInput] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [matches, setMatches] = useState<Record<string,string>>({});
  const [requests, setRequests] = useState<Suggestion[]>();
  async function load() {
    try {
      const rows = await listKitRequests();
      setRequests(rows.items);
    } catch { setMessage("申请加载失败，请重试"); }
  }
  function matched(row: Suggestion) {
    return list.find(k => !k.siteRetired && k.name === (matches[row.id] ?? row.title));
  }
  async function review(row: Suggestion, status: "accepted" | "rejected") {
    setBusy(true);
    try {
      const kit = status === "accepted" ? matched(row) : undefined;
      await reviewKitRequest(row.id, status, kit && {id:kit.id,name:kit.name});
      setMessage("已处理");
      await load();
    } catch { setMessage("处理失败，请刷新并重新核对目录及申请状态"); refresh(); } finally { setBusy(false); }
  }
  async function run() {
    setBusy(true);
    let inserted = 0, skipped = 0;
    try {
      const rows = z.array(kitInputSchema).min(1).max(100).parse(JSON.parse(input));
      const names = new Set(list.map(k => k.name));
      const codes = new Set(list.filter(k => k.productNo).map(k => JSON.stringify([k.brand,k.productNo])));
      const barcodes = new Set(list.flatMap(kitCodes));
      for (const row of rows) {
        const code = JSON.stringify([row.brand,row.productNo]);
        if (names.has(row.name) || (row.productNo && codes.has(code)) || kitCodes(row).some(value => barcodes.has(value))) {
          skipped++;
          continue;
        }
        await saveKit(null, row, site);
        inserted++;
        names.add(row.name);
        if (row.productNo) codes.add(code);
        for (const value of kitCodes(row)) barcodes.add(value);
      }
      setMessage("新增 " + inserted + " 款，跳过重复 " + skipped + " 款");
    } catch (error) {
      const reason = error instanceof z.ZodError ? error.issues[0].path.join(".") + " " + error.issues[0].message : error instanceof Error ? error.message : "导入失败";
      setMessage("已新增 " + inserted + " 款，停止导入。" + reason);
    } finally { if (inserted) refresh(); setBusy(false); }
  }
  return <details className="lm-publish__detail">
    <summary>{reviewHere ? "批量导入与收录申请" : "批量导入共享型号"}</summary>
    {catalogAccess.siteCatalog && <p className="lm-meta">{site ? "导入到本站目录，仅本站可见。" : "导入到共享目录，国内版也可见。请勿粘贴本站专属资料。"}</p>}
    <p className="lm-meta">粘贴 JSON 数组，每批最多 100 款。仅新增，重名、同厂同品番或相同条码会跳过。</p>
    <textarea className="lm-textarea" aria-label="商品资料 JSON" value={input} onChange={e => setInput(e.target.value)}
      placeholder={'[{"name":"示例机体","brand":"示例厂商","productNo":"001","grade":"MG","scale":"1/100"}]'} />
    <Button type="button" disabled={busy || !input.trim()} onClick={run}>校验并导入</Button>
    {reviewHere && <Button type="button" variant="soft" disabled={busy} onClick={load}>查看待处理申请</Button>}
    <p role="status">{message}</p>
    {reviewHere && requests && <p className="lm-meta">请先核实来源并录入商品，再标记已收录。每次显示前 30 条待处理申请。</p>}
    {reviewHere && requests?.map(row => <div key={row.id} className="lm-kit-row">
      <label>{row.title}
        <input className="lm-input" aria-label="核对标准商品名" placeholder="填写对应的标准商品名"
          value={matches[row.id] ?? row.title} onChange={e => setMatches({ ...matches, [row.id]: e.target.value })} />
      </label>
      <Button disabled={busy || !matched(row)} onClick={() => review(row,"accepted")}>已收录</Button>
      <Button disabled={busy} variant="soft" onClick={() => review(row,"rejected")}>驳回</Button>
    </div>)}
  </details>;
}
