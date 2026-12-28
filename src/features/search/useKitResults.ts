import type { KitHints } from "@/lib/kitDiscovery";
import { useEffect, useRef, useState } from "react";
import { KIT_PAGE_SIZE, searchKits } from "@/lib/api/kits/search";
import { rankSearchKits } from "./searchUtils";
import type { MatchKind } from "@/lib/kitDiscovery";
import type { Kit } from "@/lib/types";
import { searchIntent } from "@/lib/searchIntent";
import { createQuoteReader, filteredPage, prepareFilteredSearch, type FilteredSearch } from "@/lib/api/kits/budget";

function initial(query: string, literal = false): {
  query: string; literal: boolean; hints?: KitHints; kind: MatchKind; items: Kit[];
  total: number; page: number; loading: boolean; error: boolean; snapshot?: FilteredSearch;
} {
  return { query, literal, hints: undefined as KitHints | undefined, kind: "exact" as MatchKind, items: [] as Kit[], total: 0, page: 0, loading: !!query, error: false };
}

/** 与资料库共用检索和分页口径，预拼装包仍可独立离线显示。 */
export function useKitResults(query: string, literal = false) {
  const [state, setState] = useState(() => initial(query));
  const generation = useRef(0);
  const pending = useRef<AbortController | null>(null);
  const [readPrices] = useState(createQuoteReader);

  async function load(keyword: string, page: number) {
    const request = ++generation.current;
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setState(prev => page === 1 ? initial(keyword, literal) : { ...prev, loading: true, error: false });
    try {
      const { filter } = searchIntent(keyword);
      const snapshot = filter && page === 1
        ? await prepareFilteredSearch(filter, controller.signal, readPrices)
        : state.query === keyword ? state.snapshot : undefined;
      if (generation.current !== request) return;
      const result = snapshot ? await filteredPage(snapshot, page) :
        await searchKits({ keyword, brand: "", grade: "", scale: "", catalog: true, literal }, page, controller.signal);
      if (generation.current !== request) return;
      setState(prev => {
        const items = new Map(prev.items.map(item => [item.id, item]));
        for (const item of result.kind ? result.items : rankSearchKits(result.items, keyword)) items.set(item.id, item);
        return { query: keyword, literal, snapshot, hints: page === 1 ? result.hints : prev.hints, kind: result.kind ?? "exact", items: [...items.values()], total: result.total, page, loading: false, error: false };
      });
    } catch {
      if (generation.current === request) setState(prev => ({ ...prev, loading: false, error: true }));
    }
  }

  useEffect(() => {
    if (query) void load(query, 1);
    else setState(initial(""));
    return () => { generation.current++; pending.current?.abort(); };
  }, [query, literal]);

  const current = state.query === query && state.literal === literal ? state : initial(query, literal);
  const more = current.page * KIT_PAGE_SIZE < current.total;
  return {
    ...current, more,
    next: () => {
      if (query && !current.loading && (current.error || more)) void load(query, current.page + 1);
    },
  };
}

export type KitResults = ReturnType<typeof useKitResults>;
