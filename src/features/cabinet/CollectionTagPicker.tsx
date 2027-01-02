"use client";

import { useEffect, useMemo, useState } from "react";
import SearchInput from "@/components/ui/SearchInput";
import Button from "@/components/ui/Button";
import { IconCheck, IconClose } from "@/components/ui/Icons";
import { listModPartsPage } from "@/lib/api/modparts";
import { changeBrand, changeLine, detachProduct, editProduct, productTags, type ProductTags } from "@/lib/collectionTags";
import { collectionPartLimit } from "@/lib/config";
import { useBrandOptions } from "@/features/kits/useBrandOptions";
import { brandCategories } from "@/lib/brandCategories";
import { productLines } from "@/lib/kitLines";
import { matchesScope } from "@/lib/modPartFits";
import type { Kit } from "@/lib/types";
import { Picker as KitPicker } from "@/features/kits/KitSelector";
import { catalogAccess } from "@/lib/edition/access";
import { siteKit, selectSiteKit, withoutKit, partCountOf, unavailable } from "@lemo/cabinet/links";
import { useTagNames } from "./CollectionTagLinks";
import s from "./tags.module.css";

export type Tags = ProductTags & { modPartIds: string[]; marketPartIds: string[] };
type Row = { id: string; title: string; hint?: string; market?: boolean };
const tabs = ["品牌", "产品线", "具体型号", "改件"] as const;
type Tab = typeof tabs[number];
const sources = ["站内作品", "市场收录"] as const;
const publicOnly: Kit[] = [];
const batch = 24;

export default function CollectionTagPicker({ library, initial, allowParts, onSave, cancel }: {
  library?: { owned: Set<string>; selected?: Kit; keepName?: boolean; existing?: boolean };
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
  const { brand, productLine, kitId, modPartIds, marketPartIds } = tags;
  const names = useTagNames(kitId, modPartIds, marketPartIds, !!library);
  const count = partCountOf(modPartIds) + marketPartIds.length;
  const term = query.trim();
  const [extra, setExtra] = useState(false);
  const pairedCabinet = catalogAccess.siteCatalog && !!library;
  const extraKits = catalogAccess.siteCatalog && allowParts && tab === "具体型号" && extra;
  const browseKits = tab === "具体型号";
  const browseBrands = !!library && tab === "品牌" && !term;
  // 品牌在展柜中是可同步的文字字段，候选只能来自公开目录。
  const directory = useBrandOptions(tab === "品牌", publicOnly);
  const brands = useMemo(() => [...new Set([...directory.options, ...productLines.map(line => line.split(" · ")[0])])], [directory.options]);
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
  }, [tab, term, brand, page, market, retry, browseKits, pairedCabinet, brands]);

  const selected = (id: string) => tab === "品牌" ? id === brand : tab === "产品线" ? id === productLine
    : extraKits ? modPartIds.includes(id) : tab === "具体型号" ? id === kitId : (market ? marketPartIds : modPartIds).includes(id);
  function detached() {
    return library?.existing ? editProduct(tags) : detachProduct(tags, library?.selected, library?.keepName);
  }
  function toggle(row: Row) {
    const id = row.id;
    const on = selected(id);
    if (tab === "品牌") {
      setTags(changeBrand(detached(), on ? "" : id));
      if (!on) switchTo(productLines.some(l => l.startsWith(id + " · ")) ? "产品线" : "具体型号");
    } else if (tab === "产品线") {
      setTags(changeLine(on ? tags : detached(), on ? "" : id));
      if (!on) switchTo("具体型号");
    } else {
      const key = row.market ? "marketPartIds" : "modPartIds";
      setTags({ ...tags, [key]: on ? tags[key].filter(value => value !== id) : [...tags[key], id] });
    }
  }
  function pickKit(kit: Kit) {
    if (siteKit(kit.id)) {
      if (!catalogAccess.siteCatalog || !allowParts) return;
      const next = { ...detached(), ...selectSiteKit(modPartIds, (extraKits || !library) && modPartIds.includes(kit.id) ? "" : kit.id) };
      if (extraKits || !library) setTags(next);
      else onSave(next);
      return;
    }
    const next = { ...tags, modPartIds:withoutKit(modPartIds) };
    const product = library?.existing ? editProduct({name: tags.name, brand, kitId, productLine}, kit) : productTags(kit, tags.name, library?.keepName ? "" : lastName || names[kitId], productLine);
    if (library) onSave({ ...next, ...product }, kit);
    else {
      setTags({ ...next, ...(selected(kit.id) ? { kitId:"" } : product) });
      setLastName(kit.name);
    }
  }
  function remove(id: string) {
    setPage(1);
    if (id === brand) setTags(changeBrand(detached(), ""));
    else if (id === productLine) setTags(changeLine(tags, ""));
    else if (id === kitId) setTags(detached());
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
      {catalogAccess.siteCatalog && allowParts && tab === "具体型号" && <div className={s.sources}>
        {["全部型号", "本站型号"].map((title,i) => <button key={title} type="button" aria-pressed={extra === !!i}
          onClick={() => { start(); setExtra(!!i); }}>{title}</button>)}
      </div>}
      {browseKits ? (
        <KitPicker key={extraKits ? "site" : "library"} library={!!library}
          fixedScope={extraKits ? "本站型号" : library ? undefined : "全部机体"}
          owned={library?.owned ?? new Set()} category={extraKits && !brand && !line ? undefined : { brand, line: line ?? "" }}
          includeSiteHistory={catalogAccess.siteCatalog && allowParts}
          value={kitId && !extraKits ? [kitId] : modPartIds.filter(siteKit)}
          onPickKit={pickKit}
        />
      ) : <>
      <SearchInput ariaLabel={"搜索" + tab} placeholder={library && tab === "品牌" ? "搜索全部品牌" : "搜索" + tab}
        value={query} onChange={value => { setPage(1); setQuery(value.slice(0, 60)); }} />
      <div className={browseBrands ? s.brandBrowser : s.results}>
      {browseBrands && <div className={s.categories} role="group" aria-label="品牌分类">
        {["全部品牌", ...Object.keys(brandCategories)].map(item =>
          <button type="button" key={item} aria-pressed={category === item}
            onClick={() => setCategory(item)}>{item}</button>)}
      </div>}
      <div className="lm-kit-results" data-grid={library && (tab === "品牌" || tab === "产品线") ? tab : undefined}
        key={[tab, market, term, brand, line, category].join(":")}>
        {directory.failed && <Button variant="soft" onClick={directory.retry}>公开厂商加载失败，重试</Button>}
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
