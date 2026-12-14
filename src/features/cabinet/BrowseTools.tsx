"use client";

import { useEffect, useRef, useState } from "react";
import { IconChevronRight, IconSearch, IconSliders } from "@/components/ui/Icons";
import Sheet from "@/components/ui/Sheet";
import Button from "@/components/ui/Button";
import { cabinetLayouts, cabinetSorts, cabinetStatusFilters } from "@/lib/config";
import { getCabinetFacets } from "@/lib/api";
import type { CabinetDataApi } from "./useCabinetData";
import { emptyFilters, matches, tagOptions, type Filters, type FacetModel } from "./browse";
import s from "./browse.module.css";

interface Props {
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
    if (data.query || data.queryPending || data.refreshing || !scroll.current) return;
    const page = data.paging.models;
    if (page?.paged && page.page < Math.min(page.totalPages, scroll.current.page)) {
      if (!data.loadingMore) void data.loadMore("models");
      return;
    }
    window.scrollTo({ top: scroll.current.y });
    scroll.current = null;
  }, [data]);
  function cancel() {
    data.setQuery("");
    setSearching(false);
    requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }));
  }
  return (
    <div className={s.bar} data-browse role="group" aria-label="藏品浏览工具">
      {searching ? (
        <>
          <label className={s.search}>
            <IconSearch size={17} />
            <input type="search" autoFocus value={data.query} placeholder="搜索藏品、品牌或标签"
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
          <label className={s.sort}>
            {sort.label}<IconChevronRight size={14} />
            <select aria-label="排序" value={sort.label} onChange={event => {
              const option = sorts.find(item => item.label === event.target.value);
              if (option) data.changeSort(option.key, option.dir);
            }}>
              {sorts.map(item => <option key={item.label}>{item.label}</option>)}
            </select>
          </label>
          <button ref={trigger} type="button" aria-label="搜索藏品" onClick={() => setSearching(true)}>
            <IconSearch size={19} />
          </button>
          <button type="button" aria-label={"当前" + cabinetLayouts[index].label + "，切换到" + next.label}
            title={"切换到" + next.label} onClick={() => data.changeLayout(next.key)}>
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
  );
}
