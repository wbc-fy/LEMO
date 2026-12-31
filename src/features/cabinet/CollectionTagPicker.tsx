"use client";

import { useEffect, useRef, useState } from "react";
import SearchInput from "@/components/ui/SearchInput";
import Button from "@/components/ui/Button";
import { IconCheck, IconClose } from "@/components/ui/Icons";
import { listModPartsPage } from "@/lib/api/modparts";
import { brandCatalog, brandResults, KIT_PAGE_SIZE, searchKits } from "@/lib/api/kits/search";
import { changeBrand, changeLine, productTags, type ProductTags } from "@/lib/collectionTags";
import { collectionPartLimit } from "@/lib/config";
import { modelBrands } from "@/lib/modelBrands.mjs";
import { brandCategories } from "@/lib/brandCategories";
import { productLines } from "@/lib/kitLines";
import { matchesScope } from "@/lib/modPartFits";
import type { Kit } from "@/lib/types";
import { Picker as KitPicker } from "@/features/modparts/KitSelector";
import { sharedAccount } from "@/lib/api/core/site-routing";
import { withoutKit, partCountOf, unavailable } from "@lemo/cabinet/links";
import { siteKits } from "@/lib/api/cabinet/modTags";
import { useTagNames } from "./CollectionTagLinks";
import s from "./tags.module.css";

export type Tags = ProductTags & { modPartIds: string[]; marketPartIds: string[] };
type Row = { id: string; title: string; hint?: string; kit?: Kit; market?: boolean };
const tabs = ["品牌", "产品线", "具体型号", "改件"] as const;
type Tab = typeof tabs[number];
const sources = ["站内作品", "市场收录"] as const;
const brands = [...new Set<string>([...modelBrands, ...productLines.map(line => line.split(" · ")[0])])];
const batch = 24;

export default function CollectionTagPicker({ library, initial, allowParts, onSave, cancel }: {
  library?: { owned: Set<string>; selected?: Kit };
  initial: Tags; allowParts: boolean; onSave: (tags: Tags, kit?: Kit) => void; cancel: () => void;
}) {
  const [tags, setTags] = useState(initial);
  const [lastName, setLastName] = useState(library?.selected?.name ?? "");
  const [tab, setTab] = useState<Tab>("具体型号");
  const [category, setCategory] = useState("全部品牌");
  const [market, setMarket] = useState(!allowParts);
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<Row[]>([]);
  const [more, setMore] = useState(false);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [retry, setRetry] = useState(0);
  const cache = useRef<{ brand: string; data: Awaited<ReturnType<typeof brandCatalog>> } | null>(null);
  const { brand, productLine, kitId, modPartIds, marketPartIds } = tags;
  const names = useTagNames(kitId, modPartIds, marketPartIds, !!library);
  const count = partCountOf(modPartIds) + marketPartIds.length;
  const term = query.trim();
  const [extra, setExtra] = useState(false);
  const pairedCabinet = sharedAccount && !!library;
  const extraKits = sharedAccount && allowParts && tab === "具体型号" && extra;
  const browseKits = !!library && tab === "具体型号" && !extraKits;
  const browseBrands = !!library && tab === "品牌" && !term;
  const group = browseBrands ? brandCategories[category] : undefined;
  const line = productLine.split(" · ")[1];
  const start = () => { setQuery(""); setPage(1); };
  const switchTo = (value: Tab) => { start(); setTab(value); };

  useEffect(() => {
    if (browseKits) return;
    let active = true;
    setState("loading");
    if (page === 1) setRows([]);
    async function load(): Promise<{ items: Row[]; more: boolean }> {
      if (extraKits) return siteKits({ q:term, page });
      if (tab === "品牌") {
        const items: Row[] = brands.filter(b => matchesScope(b, term)).map(id => ({ id, title: id }));
        if (term && term.length <= 30 && !brands.includes(term)) items.push({ id: term, title: term, hint: "使用自填品牌" });
        return { items, more: false };
      }
      if (tab === "产品线") {
        const items = productLines.filter(id => (!brand || id.startsWith(brand + " · ")) && matchesScope(id, term))
          .map(id => ({ id, title: id.split(" · ")[1], hint: id.split(" · ")[0] }));
        return { items, more: false };
      }
      if (tab === "具体型号") {
        const q = { keyword: term, brand, grade: "", scale: "" };
        if (line && cache.current?.brand !== brand) {
          const data = await brandCatalog(brand);
          if (!active) return { items: [], more: false };
          cache.current = { brand, data };
        }
        const result = line && cache.current ? brandResults(cache.current.data.kits, { ...q, line }, page)
          : await searchKits(q, page);
        return { items: result.items.map(kit => ({ id: kit.id, title: kit.name, kit,
          hint: [kit.brand, kit.productNo, kit.scale].filter(Boolean).join(" · ") })), more: page * KIT_PAGE_SIZE < result.total };
      }
      if (market) {
        const { filterMarket, marketKey } = await import("@/features/modparts/MarketParts");
        const hits = filterMarket(term, []);
        return { items: hits.slice((page - 1) * batch, page * batch).map(p => ({
          id: marketKey(p), title: p.title, market: true,
          hint: ({ taobao: "淘宝", jd: "京东", xianyu: "闲鱼" })[p.platform] + (p.via ? " · 中转" : ""),
        })), more: hits.length > page * batch };
      }
      const result = await listModPartsPage({ page, perPage: batch, keyword: term, strict: true });
      return { items: result.parts.map(p => ({ id: pairedCabinet ? "part:" + p.id : p.id, title: p.title, hint: p.authorName })), more: page < result.totalPages };
    }
    const timer = setTimeout(() => {
      load().then(result => {
        if (!active) return;
        setRows(prev => page === 1 ? result.items : [...prev, ...result.items]);
        setMore(result.more);
        setState("ready");
      }).catch(() => { if (active) setState("error"); });
    }, term ? 200 : 0);
    return () => { active = false; clearTimeout(timer); };
  }, [tab, term, brand, line, page, market, retry, browseKits, extraKits]);

  const selected = (id: string) => tab === "品牌" ? id === brand : tab === "产品线" ? id === productLine
    : extraKits ? modPartIds.includes(id) : tab === "具体型号" ? id === kitId : (market ? marketPartIds : modPartIds).includes(id);
  function toggle(row: Row) {
    const id = row.id;
    const on = selected(id);
    if (tab === "品牌") {
      setTags(changeBrand(tags, on ? "" : id));
      if (!on) switchTo(productLines.some(l => l.startsWith(id + " · ")) ? "产品线" : "具体型号");
    } else if (tab === "产品线") {
      setTags(changeLine(tags, on ? "" : id));
      if (!on) switchTo("具体型号");
    } else if (extraKits) {
      const rest = withoutKit(modPartIds);
      setTags({ ...tags, kitId:"", modPartIds:on ? rest : [...rest,id] });
    } else if (row.kit) {
      setTags({ ...tags, modPartIds: withoutKit(modPartIds), ...(on ? { kitId: "" } : productTags(row.kit, tags.name, lastName || names[kitId], productLine)) });
      setLastName(row.kit.name);
      start();
    } else {
      const key = row.market ? "marketPartIds" : "modPartIds";
      setTags({ ...tags, [key]: on ? tags[key].filter(value => value !== id) : [...tags[key], id] });
    }
  }
  function remove(id: string) {
    setPage(1);
    if (id === brand) setTags(changeBrand(tags, ""));
    else if (id === productLine) setTags(changeLine(tags, ""));
    else if (id === kitId) setTags({ ...tags, kitId: "" });
    else setTags({ ...tags, modPartIds: modPartIds.filter(x => x !== id), marketPartIds: marketPartIds.filter(x => x !== id) });
  }
  const picked = [brand, productLine, kitId, ...modPartIds, ...marketPartIds].filter(Boolean);
  return <>
    <div className={s.picker}>
      <div className="lm-discovery__tabs">
        {tabs.map(t => <button key={t} type="button" aria-pressed={tab === t}
          className={"lm-discovery__tab" + (tab === t ? " lm-discovery__tab--active" : "")}
          onClick={() => switchTo(t)}>{t}</button>)}
      </div>
      {!!picked.length && <div className={s.picked}>
        {picked.map(id => {
          const label = id.startsWith("hidden-kit:") ? "型号 · " + unavailable : id.startsWith("hidden:") ? "改件 · " + unavailable : id.startsWith("local:") ? names[id] || "原站改件关联" : id === brand ? brand : id === productLine ? line : names[id] || (id === kitId || id.startsWith("kit:") ? "已选型号" : "已选改件");
          return <button type="button" key={id} onClick={() => remove(id)} aria-label={"移除" + label}>
            <span className="lm-ellipsis-1">{label}</span><IconClose size={13} />
          </button>;
        })}
      </div>}
      {tab === "改件" && <div className={s.sources}>
        {allowParts && sources.map((source, i) => <button type="button" key={source} aria-pressed={market === !!i}
          onClick={() => { setMarket(!!i); setPage(1); }}>{source}</button>)}
        <small>{count}/{collectionPartLimit}</small>
      </div>}
      {sharedAccount && allowParts && tab === "具体型号" && <div className={s.sources}>
        {["共享型号", "本站型号"].map((title,i) => <button key={title} type="button" aria-pressed={extra === !!i}
          onClick={() => { start(); setExtra(!!i); }}>{title}</button>)}
      </div>}
      {browseKits ? (
        <KitPicker library owned={library.owned} category={{ brand, line: line ?? "" }}
          value={kitId ? [kitId] : []}
          onPickKit={kit => onSave({ ...tags, modPartIds:withoutKit(modPartIds), ...productTags(kit, tags.name, lastName || names[initial.kitId], productLine) }, kit)}
        />
      ) : <>
      <SearchInput ariaLabel={"搜索" + tab} placeholder={tab === "具体型号" ? "搜索产品名称、型号或别名" : library && tab === "品牌" ? "搜索全部品牌" : "搜索" + tab}
        value={query} onChange={value => { setPage(1); setQuery(value.slice(0, 60)); }} />
      <div className={browseBrands ? s.brandBrowser : s.results}>
      {browseBrands && <div className={s.categories} role="group" aria-label="品牌分类">
        {["全部品牌", ...Object.keys(brandCategories)].map(item =>
          <button type="button" key={item} aria-pressed={category === item}
            onClick={() => setCategory(item)}>{item}</button>)}
      </div>}
      <div className="lm-kit-results" data-grid={library && (tab === "品牌" || tab === "产品线") ? tab : undefined}
        key={[tab, market, term, brand, line, category].join(":")}>
        {rows.filter(row => !group || group.includes(row.id)).map(row => <button type="button" className="lm-kit-result" key={row.id} aria-pressed={selected(row.id)}
          disabled={tab === "改件" && !selected(row.id) && count >= collectionPartLimit} onClick={() => toggle(row)}>
          <span className="lm-kit-copy"><strong>{row.title}</strong>{row.hint && <small>{row.hint}</small>}</span>
          {selected(row.id) && <IconCheck size={16} />}
        </button>)}
        {state === "loading" && <p role="status">加载中…</p>}
        {state === "error" && <Button variant="soft" onClick={() => setRetry(retry + 1)}>加载失败，重试</Button>}
        {state === "ready" && !rows.length && <p role="status">{brand && tab !== "改件" ? "没有匹配结果，可移除上方标签" : "没有匹配结果"}</p>}
        {state === "ready" && more && <Button block variant="soft" onClick={() => setPage(page + 1)}>加载更多</Button>}
      </div>
      </div>
      </>}
    </div>
    <footer className={s.actions}>
      <button type="button" onClick={cancel}>取消</button>
      <Button onClick={() => onSave(tags)}>完成{picked.length ? "（" + picked.length + "）" : ""}</Button>
    </footer>
  </>;
}
