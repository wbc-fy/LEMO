"use client";

import { sharedAccount } from "@/lib/api/core/site-routing";
import { useCatalogState, useSiteCatalog } from "@/features/kits/useSiteCatalog";
import { siteKit } from "@lemo/cabinet/links";
import { createSiteCatalogReader } from "@/lib/api/cabinet/modTags";
import { fitLabel, fitOptions, isFitScope, matchesScope } from "@/lib/modPartFits";
import { useKitCover } from "@/features/kits/KitCovers";
import ReviewImage from "@/components/ui/ReviewImage";
import ChoiceMenu from "@/components/ui/ChoiceMenu";
import ScanCode from "@/features/kits/ScanCode";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type Ref } from "react";
import Button from "@/components/ui/Button";
import SearchInput from "@/components/ui/SearchInput";
import { IconBuild, IconCheck, IconChevronRight, IconClose, IconSearch, IconSliders } from "@/components/ui/Icons";
import Sheet from "@/components/ui/Sheet";
import { useAuth } from "@/features/auth/useAuth";
import { kitLines } from "@/lib/kitLines";
import { combinedCandidates, filterBrandKits, KIT_PAGE_SIZE, kitsByIds, matchesKit, searchKits } from "@/lib/api/kits/search";
import type { Kit } from "@/lib/types";

const blank = { keyword: "", grade: "", brand: "", scale: "" };
const scopes = ["全部机体", "本站型号", "产品线", "我的展柜", "最近使用", "已选"] as const;

function matchHistory(list: Kit[], filters: typeof blank, line: string) {
  return list.filter(k => matchesKit(k, filters) && (!line || kitLines(k).includes(line)));
}

function recentIds(key: string): string[] {
  try {
    const ids = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(ids) ? ids.filter(id => typeof id === "string").slice(0, 20) : [];
  } catch { return []; }
}

export function useKitRecords(ids: string[]) {
  const key = JSON.stringify([...new Set(ids.filter(Boolean))]);
  const [rows, setRows] = useState<Kit[]>([]);
  const common = JSON.stringify(ids.filter(id => id && !siteKit(id)));
  const loadSite = useCallback(() => kitsByIds((JSON.parse(key) as string[]).filter(siteKit)),[key]);
  const current = useSiteCatalog(sharedAccount && ids.some(siteKit) ? loadSite : null);
  useEffect(() => {
    let active = true;
    setRows([]);
    if (common !== "[]") kitsByIds(JSON.parse(common)).then(result => { if (active) setRows(result); })
      .catch(() => { if (active) setRows([]); });
    return () => { active = false; };
  }, [common]);
  return current ? [...rows,...current] : rows;
}

interface Props {
  value: string[];
  onChange: (ids: string[]) => void;
  owned: Set<string>;
  label: string;
  toolbar?: boolean;
  multiple?: boolean;
  allowLines?: boolean;
  allowSiteKits?: boolean;
  selected?: Kit;
  library?: boolean;
  triggerRef?: Ref<HTMLButtonElement>;
  hint?: string;
  onOpenLibrary?: () => void;
}

function LibraryImage({ kit }: { kit: Kit }) {
  const preview = useKitCover(kit);
  const src = kit.imageUrl || kit.photos?.[0]?.url || preview?.image;
  const [broken, setBroken] = useState<string>();
  return src && broken !== src
    ? <ReviewImage className="lm-kit-grade" src={src} alt="" loading="lazy" onError={() => setBroken(src)} />
    : <span className="lm-kit-grade">暂无图</span>;
}

export default function KitSelector(props: Props) {
  const [open, setOpen] = useState(false);
  const { value, label, multiple, selected, onChange } = props;
  const first = props.allowLines && isFitScope(value[0]) ? fitLabel(value[0]).replace(/^[^·]+ · /, "") : "";
  const name = first ? first + (value.length > 1 ? " 等 " + value.length + " 项" : "")
    : multiple ? "已选 " + value.length + " 款" : selected ? selected.name : value.length ? "查看已选机体" : "搜索机体";
  return (
    <div className="lm-kit-trigger" data-library={props.library || undefined}>
      <button ref={props.triggerRef} type="button" className="lm-kit-open" aria-haspopup="dialog" onClick={props.onOpenLibrary ?? (() => setOpen(true))}>
        <IconBuild size={18} /><strong>{label}</strong>
        <span className="lm-ellipsis-1">{props.hint || name}</span>
        {!value.length || multiple ? <IconChevronRight size={16} /> : null}
      </button>
      {!!value.length && !multiple && (
        <button type="button" className={props.toolbar ? "lm-discovery__clear-kit" : "lm-icon-btn"} aria-label="清除机体" onClick={() => onChange([])}>
          {props.toolbar && <span className="lm-ellipsis-1">{name}</span>}
          <IconClose size={16} />
        </button>
      )}
      <Sheet className="lm-kit-sheet"
        title={props.library ? "从模型库选择" : multiple ? "选择适配机体" : "选择机体"} open={open} onClose={() => setOpen(false)}>
        {open && <Picker {...props} close={() => setOpen(false)} />}
      </Sheet>
    </div>
  );
}

type PickerProps = Pick<Props, "owned" | "value" | "library" | "allowSiteKits" | "allowLines" | "multiple"> & {
  close?: () => void;
  onChange?: Props["onChange"];
  category?: { brand: string; line: string };
  fixedScope?: "本站型号" | "全部机体";
  includeSiteHistory?: boolean;
  onPickKit?: (kit: Kit) => void;
};

export function Picker({ fixedScope, includeSiteHistory, onPickKit, library, category, allowSiteKits, allowLines, value, onChange, owned, multiple, close }: PickerProps) {
  const { user } = useAuth();
  const brand = category?.brand ?? "";
  const line = category?.line ?? "";
  const snapshot = useRef<{ids:string[]; partial?:boolean} | null>(null);
  const recentKey = "lemo.kit.recents." + (user?.id ?? "guest");
  const [scope, setScope] = useState<typeof scopes[number]>(fixedScope ?? (allowLines && isFitScope(value[0]) ? "产品线" : "全部机体"));
  const [draft, setDraft] = useState(value);
  const [expanded, setExpanded] = useState(false);
  const [query, setQuery] = useState(blank);
  const [page, setPage] = useState(1);
  const [retry, setRetry] = useState(0);
  const [loadedRows, setRows] = useState<Kit[]>([]);
  const [loadedTotal, setTotal] = useState(0);
  const [loadState, setState] = useState<"loading" | "ready" | "error">("loading");
  const source = scope === "我的展柜" ? JSON.stringify([...owned]) :
    scope === "已选" ? JSON.stringify(draft.filter(id => !isFitScope(id))) : "";
  const bySite = scope === "本站型号";
  const byLine = scope === "产品线";
  // 同一选择器、匹配器、分页和扫码交互。仅目录读取与认证取决于数据来源。
  const canReadSite = sharedAccount && !!(fixedScope === "本站型号" || includeSiteHistory || allowLines || allowSiteKits);
  const [readCatalog] = useState(createSiteCatalogReader);
  const history = useMemo(() => {
    const ids: string[] = scope === "最近使用" ? recentIds(recentKey) : source ? JSON.parse(source) : [];
    return [...new Set(canReadSite ? ids : ids.filter(id => !siteKit(id)))];
  }, [scope, recentKey, source, canReadSite]);
  const readHistory = useCallback(() => kitsByIds(history.filter(siteKit)), [history]);
  const personal = history.some(siteKit);
  const historyView = !bySite && !byLine && scope !== "全部机体";
  const mixed = canReadSite && scope === "全部机体";
  const catalogState = useCatalogState(mixed || bySite && canReadSite ? readCatalog : personal ? readHistory : null);
  const site = mixed ? catalogState.value : undefined;
  const [partial, setPartial] = useState(false);
  const incomplete = (mixed || historyView) && (catalogState.failed || partial);
  const lastSite = useRef<Kit[] | null | undefined>(undefined);
  // 最近使用、展柜、已选按原始顺序合并。任一侧失败不隐藏成功侧，授权改变立即撤掉旧记录。
  const filteredRows = useMemo(() => {
    const list = catalogState.value ?? [];
    const filters = { ...query, brand:brand || query.brand, line };
    if (bySite) return filterBrandKits(list, filters);
    if (!historyView) return [];
    const byId = new Map([...loadedRows.filter(k=>!siteKit(k.id)), ...list.filter(k=>siteKit(k.id))].map(k=>[k.id,k]));
    return matchHistory(history.flatMap(id => byId.get(id) ?? []), filters, line);
  }, [catalogState.value, brand, query, line, bySite, historyView, history, loadedRows]);
  const rows = bySite || historyView ? filteredRows.slice(0, page * KIT_PAGE_SIZE)
    : loadedRows.filter(row => !siteKit(row.id) || site?.includes(row));
  const total = bySite || historyView ? filteredRows.length : loadedTotal;
  const state = catalogState.loading ? "loading" : bySite ? catalogState.value ? "ready" : "error" : loadState;
  const lines = (byLine ? fitOptions : scope === "已选" ? draft.filter(isFitScope) : [])
    .filter(line => matchesScope(line, query.keyword) && matchesScope(line, query.brand));
  useEffect(() => {
    if (!historyView) return;
    let active = true;
    const keys = history.filter(id => !siteKit(id));
    setPartial(false);
    setRows([]);
    if (!keys.length) { setState("ready"); return; }
    setState("loading");
    kitsByIds(keys).then(rows => {
      if (active) { setRows(rows); setState("ready"); }
    }).catch(() => {
      if (active) { setPartial(personal); setState(personal ? "ready" : "error"); }
    });
    return () => { active = false; };
  }, [historyView, history, personal, retry]);

  useEffect(() => {
    if (historyView) return;
    let active = true;
    if (page === 1) {
      setPartial(false);
      snapshot.current = null;
      setRows([]);
    }
    if (mixed && lastSite.current !== site) {
      lastSite.current = site;
      if (page !== 1) { setPage(1); return; }
    }
    if (bySite || scope === "产品线") {
      setTotal(0);
      setState("ready");
      return;
    }
    setState("loading");
    const timer = setTimeout(async () => {
      try {
        const filters = brand ? { ...query, brand } : query;
        const result = await (async () => {
          // 单库无产品线条件时保留原分页和无来源的演示机体。
          if (!mixed && !line) return searchKits(filters, page);
          const { filteredPage } = await import("@/lib/api/kits/budget");
          if (!snapshot.current) {
            const catalog = await combinedCandidates({ ...filters, line, trend:false, literal:true, catalog:!!brand }, site ?? []);
            if (!active) return {items:[], total:0};
            snapshot.current = { ids:[...new Set(catalog.facets.map(row => row.id))], partial:catalog.partial };
          }
          const next = await filteredPage(snapshot.current, page, site ?? []);
          if (active) {
            snapshot.current = next.snapshot;
            setPartial(!!next.snapshot.partial);
          }
          return next;
        })();
        if (!active) return;
        const items = library && !query.keyword
          ? [...result.items].sort((a, b) => Number(!!b.imageUrl) - Number(!!a.imageUrl))
          : result.items;
        setRows(old => page === 1 ? items : [...old, ...items]);
        setTotal(result.total);
        setState("ready");
      } catch { if (active) setState("error"); }
    }, page === 1 ? 250 : 0);
    return () => { active = false; clearTimeout(timer); };
  }, [scope, query, page, historyView, retry, library, brand, line, bySite, mixed, site]);

  function change(patch: Partial<typeof blank>) {
    setPage(1);
    setQuery({ ...query, ...patch });
  }

  function save(ids: string[]) {
    try {
      const latest = [...new Set([...ids.filter(id => !isFitScope(id)), ...recentIds(recentKey)])].slice(0, 20);
      localStorage.setItem(recentKey, JSON.stringify(latest));
    } catch { /* 隐私模式仍可选择 */ }
    close?.();
    const chosen = rows.find(row => row.id === ids[0]);
    if (chosen && onPickKit) onPickKit(chosen);
    else onChange?.(ids);
  }

  function toggle(id: string) {
    if (!multiple) return save([id]);
    if (scope === "已选") setPage(1);
    setDraft(old => old.includes(id) ? old.filter(k => k !== id) : [...old, id]);
  }

  const count = [query.brand, query.grade, query.scale].filter(Boolean).length;
  const filtered = Object.values(query).some(Boolean);
  return (
    <div className="lm-kit-panel">
      <div className="lm-kit-tools">
        <SearchInput ariaLabel={category ? "搜索具体型号" : "搜索机体"} placeholder={byLine ? "搜索品牌、产品线或样式" : "搜索名称、型号或别名"} value={query.keyword}
          onChange={text => change({ keyword: text.slice(0, 60) })} />
        {!byLine && <button className="lm-kit-refine" type="button" aria-expanded={expanded} aria-label="筛选条件"
          onClick={() => setExpanded(v => !v)}>
          <IconSliders size={18} />筛选{count > 0 && <b>{count}</b>}
        </button>}
      </div>
      {!byLine && <ScanCode found={keyword => { if (!bySite) setScope("全部机体"); change({ ...blank, keyword }); }} />}
      {!byLine && expanded && (
        <div className="lm-kit-facets">
          {!brand && <label>品牌<input className="lm-input" aria-label="品牌" placeholder="不限" maxLength={40} value={query.brand} onChange={e => change({ brand: e.target.value })} /></label>}
          <label>等级<ChoiceMenu label="等级" value={query.grade}
            options={[{value:"",label:"不限"},"MG","HG","RG","PG","MGEX",{value:"other",label:"其他"}]}
            onChange={grade => change({ grade })} /></label>
          <label>比例<input className="lm-input" aria-label="比例" placeholder="如 1/100" maxLength={16} value={query.scale} onChange={e => change({ scale: e.target.value.trim().replace(":", "/") })} /></label>
        </div>
      )}
      {!fixedScope && (!category || expanded || scope !== "全部机体") && <div className="lm-discovery__tabs">
        {scopes.filter(s => (s !== "本站型号" || sharedAccount && (allowLines || allowSiteKits)) && (multiple || s !== "已选") && (allowLines || s !== "产品线")).map(s =>
          <button type="button" key={s} className={scope === s ? "lm-discovery__tab lm-discovery__tab--active" : "lm-discovery__tab"}
            aria-pressed={scope === s} onClick={() => { if (s === "产品线" || s === "本站型号") change({ ...blank, keyword: query.keyword }); setScope(s); setPage(1); }}>
            {allowLines && multiple ? ({ "本站型号": "本站", "全部机体": "机体", "我的展柜": "展柜", "最近使用": "最近", "产品线": "产品线", "已选": "已选" })[s] : s}</button>)}
      </div>}
      <div className="lm-kit-status" role="status">
        <span>{state === "loading" ? "查询中…" : state === "error" ? "机体库暂时无法加载" : incomplete ? "部分结果" : "共 " + (total + lines.length) + (lines.length ? " 项" : " 款")}</span>
        {filtered && <button type="button" className="lm-kit-reset" onClick={() => change(blank)}>重置筛选</button>}
      </div>
      <div className="lm-kit-results" key={JSON.stringify([scope, query])}>
        {lines.map(line => {
          const [brand, series, style] = line.split(" · ");
          const checked = draft.includes(line);
          return (
            <button key={line} type="button" className="lm-kit-result" aria-pressed={checked} onClick={() => toggle(line)}>
              <span className="lm-kit-copy">
                <strong>{style || series + " 全系"}</strong>
                <small>{style ? brand + " · " + series : brand}</small>
              </span>
              {checked || multiple ? (
                <span className="lm-kit-tick">{checked && <IconCheck size={15} strokeWidth={2.4} />}</span>
              ) : <IconChevronRight size={17} />}
            </button>
          );
        })}
        {!byLine && rows.map(k => {
          const checked = (fixedScope ? value : draft).includes(k.id);
          const grade = k.grade && k.grade !== "other" ? k.grade : "";
          return (
            <button key={k.id} type="button" className="lm-kit-result" aria-pressed={checked} onClick={() => toggle(k.id)} aria-label={fixedScope === "本站型号" ? k.name : undefined}>
              {library ? <LibraryImage kit={k} /> : <span className="lm-kit-grade" data-grade={grade}>{grade || <IconBuild size={22} />}</span>}
              <span className="lm-kit-copy">
                <strong>{k.name}</strong>
                <small>{[k.brand, k.scale, k.productNo].filter(Boolean).join(" · ")}{owned.has(k.id) && <em>展柜已关联</em>}</small>
              </span>
              {checked || multiple ? (
                <span className="lm-kit-tick">{checked && <IconCheck size={15} strokeWidth={2.4} />}</span>
              ) : <IconChevronRight size={17} />}
            </button>
          );
        })}
        {state === "error" && <Button variant="soft" block type="button" onClick={bySite ? catalogState.retry : () => setRetry(n => n + 1)}>重试</Button>}
        {incomplete && state === "ready" && <Button variant="soft" block type="button" onClick={() => {
          setPage(1);
          if (catalogState.failed) catalogState.retry();
          setRetry(n => n + 1);
        }}>部分型号未加载，重试</Button>}
        {!incomplete && state === "ready" && !total && !lines.length && (
          <div className="lm-kit-empty">
            <IconSearch size={28} />
            <p>{byLine ? "没有匹配的产品线或样式" : filtered ? "没有匹配的机体" : scope === "我的展柜" ? "还没有关联机体的藏品" : scope === "最近使用" ? "还没有选择记录" : scope === "已选" ? "暂无已选机体" : "资料库暂无机体"}</p>
            {scope !== "全部机体" ? <Button variant="soft" type="button" onClick={() => { setScope("全部机体"); setPage(1); }}>查看全部机体</Button> :
              <Link href={"/kits?request=" + encodeURIComponent(query.keyword)} target="_blank" rel="noopener">申请收录新机体 <IconChevronRight size={15} /></Link>}
          </div>
        )}
        {state === "ready" && page * KIT_PAGE_SIZE < total &&
          <Button block variant="soft" type="button" onClick={() => setPage(p => p + 1)}>加载更多</Button>}
      </div>
      {multiple && <div className="lm-filter-sheet__actions">
        <Button variant="soft" type="button" onClick={() => { setPage(1); setDraft([]); }}>清空已选</Button>
        <Button block type="button" onClick={() => save(draft)}>确认选择（{draft.length}）</Button>
      </div>}
    </div>
  );
}
