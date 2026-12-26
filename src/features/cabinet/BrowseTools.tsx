"use client";

import { useEffect, useRef, useState } from "react";
import { IconCheck, IconChevronRight, IconSearch, IconSliders } from "@/components/ui/Icons";
import Sheet from "@/components/ui/Sheet";
import Button from "@/components/ui/Button";
import { cabinetLayouts, cabinetSorts, cabinetStatusFilters } from "@/lib/config";
import { getCabinetFacets } from "@/lib/api";
import type { CabinetDataApi } from "./useCabinetData";
import { emptyFilters, matches, tagOptions, type Filters, type FacetModel } from "./browse";
import s from "./browse.module.css";

function SortIcon({ field, ascending }: { field: CabinetDataApi["sortKey"]; ascending: boolean }) {
  return (
    <svg aria-hidden width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
      {field === "addedAt" ? (
        <>
          <rect x="2" y="5" width="13" height="15" rx="2" />
          <path d="M5.5 3v4M11.5 3v4M2 10h13M6 14h2M6 17h5" />
        </>
      ) : field === "price" ? (
        <path d="M3 5l5 6 5-6M3 11h10M3 15h10M8 11v9" />
      ) : (
        <path d="M2 11l3.5-8L9 11M3.5 8h4M7 14h6l-6 7h6" />
      )}
      <path d={ascending ? "M20 19V5m-3 3 3-3 3 3" : "M20 5v14m-3-3 3 3 3-3"} />
    </svg>
  );
}

interface Props {
  beforeLayout: () => void;
  data: CabinetDataApi;
  own: boolean;
  ownerId: string;
  source: FacetModel[];
}

function FilterPanel({ data, own, ownerId, source, close }: Props & { close: () => void }) {
  const [draft, setDraft] = useState(data.filters);
  const [remote, setRemote] = useState<FacetModel[]>();
  const [failed, setFailed] = useState(false);
  const crossPage = !own && data.totalBoxes > source.length;
  useEffect(() => {
    if (!crossPage) return;
    let active = true;
    getCabinetFacets(ownerId).then(list => {
      if (active) setRemote(list);
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [crossPage, ownerId]);
  const models = remote ?? source;
  const brands = [...new Set(models.flatMap(m => m.brand ? [m.brand] : []))];
  const tags = tagOptions(models);
  const count = models.filter(model => matches(model, draft, data.query, own)).length;
  const group = (key: keyof Filters, title: string, options: {key: string; label: string}[]) => {
    if (!options.length) return null;
    const picked = draft[key];
    return (
      <fieldset>
        <legend>{title}</legend>
        <div className={s.options}>
          {options.map(({key: value, label}) => {
            const checked = picked.includes(value);
            return (
              <button key={value} type="button" aria-pressed={checked} onClick={() =>
                setDraft({ ...draft, [key]: checked ? picked.filter(v => v !== value) : [...picked, value] })
              }>{label}</button>
            );
          })}
        </div>
      </fieldset>
    );
  };
  const options = (values: string[]) => values.map(value => ({ key: value, label: value }));
  return (
    <Sheet open title="筛选藏品" className={s.sheet} onClose={close}>
      <div className={s.groups}>
        {group("statuses", "收藏状态", cabinetStatusFilters.filter(item => item.key !== "all"))}
        {group("brands", "品牌", options(brands))}
        {group("tags", "标签", options(tags))}
        {crossPage && !remote && <p>{failed ? "未能加载全部筛选项，请重新打开筛选。" : "正在加载更多选项…"}</p>}
      </div>
      <footer>
        <button type="button" onClick={() => setDraft(emptyFilters)}>重置</button>
        <Button onClick={() => { data.setFilters(draft); close(); }}>
          {crossPage && !remote ? "应用筛选" : "查看 " + count + " 件藏品"}
        </Button>
      </footer>
    </Sheet>
  );
}

export default function BrowseTools(props: Props) {
  const { data, own } = props;
  const [sortOpen, setSortOpen] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [searching, setSearching] = useState(Boolean(data.query));
  const scroll = useRef<{ y: number; page: number } | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const sorts = cabinetSorts.filter(item => own || item.key !== "price");
  const sort = sorts.find(item => item.key === data.sortKey && item.dir === data.sortDir) ?? sorts[0];
  const index = cabinetLayouts.findIndex(item => item.key === data.layout);
  const next = cabinetLayouts[(index + 1) % cabinetLayouts.length];
  const columns = data.layout === "single" ? 1 : data.layout === "compact" ? 3 : 2;
  const selected = Object.values(data.filters).reduce((n, list) => n + list.length, 0);

  // 搜索结果变短时浏览器会自动向上滚动，清空后等分页恢复再还原位置。
  useEffect(() => {
    if (data.section !== "physical" || data.query || data.queryPending || data.refreshing || !scroll.current) return;
    const page = data.paging.models;
    if (page?.paged && page.page < Math.min(page.totalPages, scroll.current.page)) {
      if (!data.loadingMore) void data.loadMore("models");
      return;
    }
    window.scrollTo({ top: scroll.current.y });
    scroll.current = null;
  }, [data]);
  // 搜索状态常驻，切回时不自动聚焦抢滚动。
  const searchInput = useRef<HTMLInputElement>(null);
  if (data.section !== "physical") return null;
  function cancel() {
    data.setQuery("");
    setSearching(false);
    requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }));
  }
  return (
    <>
    <div className={s.bar} data-browse role="group" aria-label="藏品浏览工具">
      {searching ? (
        <>
          <label className={s.search}>
            <IconSearch size={17} />
            <input type="search" ref={searchInput} value={data.query} placeholder="搜索藏品、品牌或标签"
              aria-label="搜索藏品" onKeyDown={e => { if (e.key === "Escape" && !e.nativeEvent.isComposing) cancel(); }}
              onChange={e => {
                if (!data.query && !scroll.current) scroll.current = { y: window.scrollY, page: data.paging.models?.page ?? 1 };
                data.setQuery(e.target.value);
              }} />
          </label>
          <button type="button" onClick={cancel}>取消</button>
        </>
      ) : (
        <>
          <button type="button" aria-haspopup="dialog" aria-expanded={filterOpen}
            onClick={() => setFilterOpen(true)} data-active={!!selected}>
            <IconSliders size={16} />筛选{selected > 0 && <b>{selected}</b>}
          </button>
          <button type="button" className={s.sort} aria-haspopup="dialog" aria-expanded={sortOpen}
            aria-label={"排序方式，" + sort.label} onClick={() => setSortOpen(true)}>
            {sort.label}<IconChevronRight size={14} />
          </button>
          {sortOpen && (
            <Sheet open title="排序方式" className={s.sortSheet} onClose={() => setSortOpen(false)}>
              <div className={s.choices} role="group" aria-label="藏品排序">
                {sorts.map(option => (
                  <button type="button" key={option.label} aria-pressed={option === sort}
                    onClick={() => {
                      data.changeSort(option.key, option.dir);
                      setSortOpen(false);
                    }}>
                    <SortIcon field={option.key} ascending={option.dir === "asc"} />
                    {option.label}
                    {option === sort && <IconCheck size={19} strokeWidth={2.4} />}
                  </button>
                ))}
              </div>
            </Sheet>
          )}
          <button ref={trigger} type="button" aria-label="搜索藏品" onClick={() => {
            setSearching(true);
            requestAnimationFrame(() => searchInput.current?.focus({ preventScroll: true }));
          }}>
            <IconSearch size={19} />
          </button>
          <button type="button" aria-label={"当前" + cabinetLayouts[index].label + "，切换到" + next.label}
            title={"切换到" + next.label} onClick={() => { props.beforeLayout(); data.changeLayout(next.key); }}>
            <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
              {Array.from({ length: columns ** 2 }, (_, i) =>
                <rect key={i} x={1 + i % columns * 18 / columns} y={1 + Math.floor(i / columns) * 18 / columns}
                  width={18 / columns - 2} height={18 / columns - 2} rx="1" />)}
            </svg>
          </button>
        </>
      )}
      {filterOpen && <FilterPanel {...props} close={() => setFilterOpen(false)} />}
    </div>
    {!!selected && <div className={s.applied} role="group" aria-label="当前筛选">
      {(Object.keys(data.filters) as (keyof Filters)[]).flatMap(key=>data.filters[key].map(value=>{
        const label=key==="statuses" ? cabinetStatusFilters.find(s=>s.key===value)?.label ?? value : value;
        return <button key={key+value} type="button" aria-label={"移除筛选："+label}
          onClick={()=>data.setFilters({...data.filters,[key]:data.filters[key].filter(v=>v!==value)})}>
          {label} ×
        </button>;
      }))}
    </div>}
    </>
  );
}
