"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import Sheet from "@/components/ui/Sheet";
import { useAuth } from "@/features/auth/useAuth";
import { KIT_PAGE_SIZE, kitsByIds, matchesKit, searchKits } from "@/lib/api/modparts/kitSearch";
import { kitLabel } from "@/lib/kitMarket";
import type { Kit } from "@/lib/types";

const blank = { keyword: "", grade: "", brand: "", scale: "" };
const scopes = ["全部机体", "我的展柜", "最近使用", "已选"] as const;

function recentIds(key: string): string[] {
  try {
    const ids = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(ids) ? ids.filter(id => typeof id === "string").slice(0, 20) : [];
  } catch { return []; }
}

export function useKitRecords(ids: string[]) {
  const key = JSON.stringify([...new Set(ids.filter(Boolean))]);
  const [rows, setRows] = useState<Kit[]>([]);
  useEffect(() => {
    let active = true;
    kitsByIds(JSON.parse(key)).then(result => { if (active) setRows(result); })
      .catch(() => { if (active) setRows([]); });
    return () => { active = false; };
  }, [key]);
  return rows;
}

interface Props {
  value: string[];
  onChange: (ids: string[]) => void;
  owned: Set<string>;
  label: string;
  multiple?: boolean;
  selected?: Kit;
}

export default function KitSelector(props: Props) {
  const [open, setOpen] = useState(false);
  const { value, label, multiple, selected, onChange } = props;
  const name = multiple ? "已选 " + value.length + " 款" : selected ? kitLabel(selected) : value.length ? "查看已选机体" : "搜索机体";
  return (
    <div className="lm-kit-trigger">
      <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <strong>{label}</strong><span className="lm-ellipsis-1">{name}</span><span aria-hidden>›</span>
      </button>
      {!!value.length && !multiple && <button type="button" onClick={() => onChange([])}>清除</button>}
      <Sheet title={multiple ? "选择适配机体" : label} open={open} onClose={() => setOpen(false)}>
        {open && <Picker {...props} close={() => setOpen(false)} />}
      </Sheet>
    </div>
  );
}

function Picker({ value, onChange, owned, multiple, close }: Props & { close: () => void }) {
  const { user } = useAuth();
  const recentKey = "lemo.kit.recents." + (user?.id ?? "guest");
  const [scope, setScope] = useState<typeof scopes[number]>("全部机体");
  const [draft, setDraft] = useState(value);
  const [query, setQuery] = useState(blank);
  const [page, setPage] = useState(1);
  const [retry, setRetry] = useState(0);
  const [rows, setRows] = useState<Kit[]>([]);
  const [total, setTotal] = useState(0);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const source = scope === "我的展柜" ? JSON.stringify([...owned]) :
    scope === "已选" ? JSON.stringify(draft) : "";
  useEffect(() => {
    let active = true;
    setState("loading");
    if (page === 1) setRows([]);
    const timer = setTimeout(async () => {
      try {
        const result = scope === "全部机体" ? await searchKits(query, page) : await (async () => {
          const ids = scope === "最近使用" ? recentIds(recentKey) : JSON.parse(source);
          const matches = (await kitsByIds(ids)).filter(kit => matchesKit(kit, query));
          return { items: matches.slice((page - 1) * KIT_PAGE_SIZE, page * KIT_PAGE_SIZE), total: matches.length };
        })();
        if (!active) return;
        setRows(old => page === 1 ? result.items : [...old, ...result.items]);
        setTotal(result.total);
        setState("ready");
      } catch { if (active) setState("error"); }
    }, page === 1 ? 250 : 0);
    return () => { active = false; clearTimeout(timer); };
  }, [scope, query, page, source, recentKey, retry]);

  function change(patch: Partial<typeof blank>) {
    setPage(1);
    setQuery({ ...query, ...patch });
  }

  function save(ids: string[]) {
    try {
      const latest = [...new Set([...ids, ...recentIds(recentKey)])].slice(0, 20);
      localStorage.setItem(recentKey, JSON.stringify(latest));
    } catch { /* 隐私模式仍可选择 */ }
    close();
    onChange(ids);
  }

  function toggle(id: string) {
    if (!multiple) return save([id]);
    if (scope === "已选") setPage(1);
    setDraft(old => old.includes(id) ? old.filter(k => k !== id) : [...old, id]);
  }

  const filtered = Object.values(query).some(Boolean);
  return (
    <div className="lm-kit-panel">
      <input className="lm-input" type="search" aria-label="搜索机体" placeholder="名称、型号、编号或别名" maxLength={60}
        value={query.keyword} onChange={e => change({ keyword: e.target.value })} />
      <div className="lm-kit-scopes">
        {scopes.filter(s => multiple || s !== "已选").map(s =>
          <button type="button" key={s} aria-pressed={scope === s} onClick={() => { setScope(s); setPage(1); }}>{s}</button>)}
      </div>
      <div className="lm-kit-facets">
        <input className="lm-input" aria-label="品牌" placeholder="品牌" maxLength={40} value={query.brand} onChange={e => change({ brand: e.target.value })} />
        <select className="lm-input" aria-label="等级" value={query.grade} onChange={e => change({ grade: e.target.value })}>
          <option value="">等级</option>
          {["MG", "HG", "RG", "PG", "MGEX", "other"].map(g => <option key={g} value={g}>{g === "other" ? "其他" : g}</option>)}
        </select>
        <input className="lm-input" aria-label="比例" placeholder="比例 1/100" maxLength={16} value={query.scale} onChange={e => change({ scale: e.target.value.trim().replace(":", "/") })} />
      </div>
      <div className="lm-kit-status" role="status">
        {state === "loading" ? "查询中…" : state === "error" ? "机体库暂时无法加载" : "共 " + total + " 款"}
        {filtered && <button type="button" onClick={() => change(blank)}>重置筛选</button>}
      </div>
      <div className="lm-kit-results" key={JSON.stringify([scope, query])}>
        {rows.map(k => (
          <button key={k.id} type="button" aria-pressed={draft.includes(k.id)} onClick={() => toggle(k.id)}>
            <span><strong>{k.name}</strong>
              <small>{[k.brand, k.grade === "other" ? "" : k.grade, k.scale, owned.has(k.id) && "展柜已关联"].filter(Boolean).join(" · ")}</small>
            </span>
            <b aria-hidden>{draft.includes(k.id) ? "✓" : multiple ? "＋" : "›"}</b>
          </button>
        ))}
        {state === "error" && <button type="button" onClick={() => setRetry(n => n + 1)}>重试</button>}
        {state === "ready" && !total && (
          <div className="lm-kit-empty">
            <p>{filtered ? "没有匹配的机体" : scope === "我的展柜" ? "还没有关联机体的藏品" : scope === "最近使用" ? "还没有选择记录" : scope === "已选" ? "暂无已选机体" : "资料库暂无机体"}</p>
            {scope !== "全部机体" ? <button type="button" onClick={() => { setScope("全部机体"); setPage(1); }}>查看全部机体</button> :
              <Link href="/help" target="_blank" rel="noopener">通过帮助与反馈建议收录 ↗</Link>}
          </div>
        )}
        {state === "ready" && page * KIT_PAGE_SIZE < total &&
          <button type="button" onClick={() => setPage(p => p + 1)}>加载更多</button>}
      </div>
      {multiple && <div className="lm-kit-status">
        <button type="button" onClick={() => { setPage(1); setDraft([]); }}>清空已选</button>
        <button type="button" className="lm-btn lm-btn--primary" onClick={() => save(draft)}>确认选择（{draft.length}）</button>
      </div>}
    </div>
  );
}
