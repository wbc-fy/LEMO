"use client";

import { useEffect, useMemo, useState } from "react";
import { kitsByIds, libraryCandidates } from "@/lib/api/modparts/kitSearch";
import { apiConfig } from "@/lib/config";
import { selectKits, type Facet, type MatchKind } from "@/lib/kitDiscovery";
import { recommendKits } from "@/lib/kitRecommendations";
import { kitSearchText } from "@/lib/kitMatching";
import { emptyWatch } from "@/lib/kitWatch";
import type { Interests } from "@/lib/discovery";
import type { Kit } from "@/lib/types";

const blank = { brand: "", grade: "", scale: "", line: "", productType: "", trend: false };
const size = 8;
type Catalog = { facets: Facet[]; catalogRows?: Kit[] };
type Result = { facets: Facet[]; kind: MatchKind };
const read = (keyword: string) => libraryCandidates({ ...blank, keyword });

export function useLabCatalog(examples: Kit[], query: string, interests: Interests, interestWeight: number, seed: number) {
  const [sample, setSample] = useState(apiConfig.backend === "mock");
  const [revision, setRevision] = useState(0);
  const [catalog, setCatalog] = useState<Catalog>();
  const [matches, setMatches] = useState<(Result & { keyword: string })>();
  const [details, setDetails] = useState<Kit[]>([]);
  const [page, setPage] = useState(0);
  const [error, setError] = useState("");
  const keyword = query.trim();

  useEffect(() => {
    let active = true;
    setCatalog(undefined);
    setError("");
    if (sample) setCatalog({ facets: examples, catalogRows: examples });
    else read("").then(data => {
      if (active) setCatalog(data);
    }).catch(() => { if (active) setError("模型库读取失败，请检查本地服务或切换示例。"); });
    return () => { active = false; };
  }, [examples, sample, revision]);

  // 索引模式让服务端处理视觉特征和别名。直读模式沿用正式模型库的匹配函数。
  const pool = useMemo(() => catalog?.catalogRows?.map(kit => ({ kit, text: kitSearchText(kit) })), [catalog]);
  useEffect(() => {
    let active = true;
    setMatches(undefined);
    if (!catalog) return;
    setError("");
    if (!keyword) return;
    const timer = setTimeout(async () => {
      try {
        if (pool) {
          const { rows, kind } = selectKits(pool, keyword, true);
          if (active) setMatches({ facets: rows, kind, keyword });
        } else {
          const result = await read(keyword);
          if (active) setMatches({ ...result, keyword });
        }
      } catch { if (active) setError("搜索失败，请重试。"); }
    }, 250);
    return () => { active = false; clearTimeout(timer); };
  }, [catalog, keyword, pool]);

  const ordered = useMemo(() => keyword ? (matches?.keyword === keyword ? matches.facets : undefined) : catalog && recommendKits(catalog.facets, {
    seed, interests, interestWeight, now: Date.now(), watch: emptyWatch, owned: new Set(),
  }), [keyword, matches, catalog, seed, interests, interestWeight]);
  const pages = Math.ceil((ordered?.length ?? 0) / size);
  const current = Math.min(page, Math.max(0, pages - 1));
  const ids = ordered?.slice(current * size, (current + 1) * size).map(k => k.id).join(",");
  const local = useMemo(() => catalog?.catalogRows && new Map(catalog.catalogRows.map(k => [k.id, k])), [catalog]);

  useEffect(() => {
    let active = true;
    if (!ids || local) return;
    const timer = setTimeout(() => {
      kitsByIds(ids.split(",")).then(items => {
        if (!active) return;
        if (items.length !== ids.split(",").length) setError("模型库已变化，请重新读取。");
        else setDetails(items);
      }).catch(() => { if (active) setError("模型资料读取失败，请重试。"); });
    }, 100);
    return () => { active = false; clearTimeout(timer); };
  }, [ids, local, revision]);
  const models = !ids ? [] : local ? ids.split(",").map(id => local.get(id)!) :
    details.map(k => k.id).join(",") === ids ? details : [];
  const loading = !error && (!ordered || (!!ids && !models.length));
  function reload(useExamples: boolean) {
    setSample(useExamples);
    setPage(0);
    setRevision(n => n + 1);
  }
  return { sample, reload, loading, error, models, current, pages, setPage, size,
    total: catalog?.facets.length, count: ordered?.length, kind: matches?.kind,
    facets: catalog?.facets ?? [], source: sample ? "示例" : local ? "直读资料" : "搜索索引" };
}
