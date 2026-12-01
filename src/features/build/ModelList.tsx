"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import ChipRow from "@/components/ui/Chips";
import Cover from "@/components/ui/Cover";
import SearchInput from "@/components/ui/SearchInput";
import { IconChevronRight, IconWrench } from "@/components/ui/Icons";
import { EmptyState } from "@/components/ui/States";
import { loadAllSessions, remoteBoot } from "@/lib/api";
import { buildConfig, featureFlags } from "@/lib/config";
import type { BuildModelSummary, BuildSessionState } from "@/lib/types";
import { useModelFavorites } from "./favorites";
import ModelCard from "./ModelCard";

const STORE_KEY = "lemo.buildlist.v31";
const FAVORITES = "@favorites";
const CATEGORY_ITEMS = [
  { key: "", label: "全部" },
  ...buildConfig.categories.filter((category) => category !== "全部").map((category) => ({
    key: category,
    label: category === "高达/机甲" ? "机甲" : category,
  })),
];
const knownCategory = (value: string | null) => CATEGORY_ITEMS.find(({ key }) => key === value)?.key ?? "";

export default function ModelList({ models }: { models: BuildModelSummary[] }) {
  const router = useRouter();
  const [filter, setFilter] = useState("");
  const [keyword, setKeyword] = useState("");
  const [sessions, setSessions] = useState<BuildSessionState[]>([]);
  const { isFavorite, toggle } = useModelFavorites();
  const lastState = useRef({ filter, keyword });
  const scroll = useRef(0);
  const navigating = useRef(false);
  lastState.current = { filter, keyword };

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const category = knownCategory(params.get("cat"));
    if (featureFlags.modPartsIndex && params.get("lib") === "改件") {
      const target = new URLSearchParams();
      if (category) target.set("cat", category);
      const query = params.get("q")?.trim();
      if (query) target.set("q", query);
      const search = target.toString();
      router.replace(search ? `/mod-parts?${search}` : "/mod-parts");
      return;
    }

    navigating.current = false;
    let scrollFrame = 0;
    try {
      const snapshot = JSON.parse(window.sessionStorage.getItem(STORE_KEY) ?? "null") as {
        filter?: string;
        keyword?: string;
        scroll?: number;
      } | null;
      if (params.has("cat") || params.has("q")) {
        lastState.current = { filter: category, keyword: params.get("q") ?? "" };
        setFilter(category);
        setKeyword(params.get("q") ?? "");
      } else if (snapshot) {
        const restored = {
          filter: snapshot.filter === FAVORITES ? FAVORITES : knownCategory(snapshot.filter ?? ""),
          keyword: typeof snapshot.keyword === "string" ? snapshot.keyword : "",
        };
        lastState.current = restored;
        setFilter(restored.filter);
        setKeyword(restored.keyword);
        if (typeof snapshot.scroll === "number") {
          const top = snapshot.scroll;
          scroll.current = top;
          scrollFrame = requestAnimationFrame(() => window.scrollTo({ top }));
        }
      }
    } catch {
      setFilter(category);
    }
    const track = () => {
      if (!navigating.current) scroll.current = window.scrollY;
    };
    const save = () => {
      try {
        window.sessionStorage.setItem(STORE_KEY, JSON.stringify({ ...lastState.current, scroll: scroll.current }));
      } catch { /* 隐私模式禁用存储时可继续浏览。 */ }
    };
    window.addEventListener("scroll", track, { passive: true });
    window.addEventListener("pagehide", save);
    return () => {
      cancelAnimationFrame(scrollFrame);
      window.removeEventListener("scroll", track);
      window.removeEventListener("pagehide", save);
      save();
    };
  }, [router]);

  useEffect(() => {
    let active = true;
    const read = () => { if (active) setSessions(loadAllSessions()); };
    read();
    void remoteBoot().then(read);
    window.addEventListener("pageshow", read);
    return () => {
      active = false;
      window.removeEventListener("pageshow", read);
    };
  }, []);

  const sessionByModel = new Map(sessions.map((session) => [session.modelId, session]));
  const modelsById = new Map(models.map((model) => [model.id, model]));
  const resume = sessions.find((session) => {
    const total = modelsById.get(session.modelId)?.stepsCount ?? 0;
    return !session.completedAt && session.stepIndex > 0 && session.stepIndex < total;
  });
  const resumeModel = resume ? modelsById.get(resume.modelId) : undefined;
  const query = keyword.trim().toLowerCase();
  const visible = models.filter((model) => (
    (!filter || (filter === FAVORITES ? isFavorite(model.id) : model.category === filter)) &&
    (!query || `${model.name} ${model.series} ${model.category}`.toLowerCase().includes(query))
  ));
  const items = CATEGORY_ITEMS.filter(({ key }) => !key || key === filter || models.some((model) => model.category === key));
  items.push({ key: FAVORITES, label: "收藏" });

  const remember = (event: React.MouseEvent) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    navigating.current = true;
    scroll.current = window.scrollY;
  };

  return (
    <div className="lm-col lm-v31-task-stack">
      <SearchInput value={keyword} onChange={setKeyword} placeholder="搜索模型型号" ariaLabel="搜索模型型号" />
      <ChipRow items={items} activeKey={filter} onChange={setFilter} ariaLabel="预拼装型号筛选" className="lm-v31-build-filters" />
      {resume && resumeModel ? (
        <Link href={`/build/${resumeModel.id}`} prefetch={false} onClick={remember} className="lm-v31-build-resume">
          <Cover cover={resumeModel.cover} ratio="1-1" artSize={24} className="lm-v31-build-resume__cover" />
          <span className="lm-v31-build-resume__main">
            <span className="lm-meta">继续上次拼装</span>
            <strong className="lm-ellipsis-1">{resumeModel.name}</strong>
            <progress aria-label="上次拼装进度" value={resume.stepIndex} max={resumeModel.stepsCount} />
          </span>
          <IconChevronRight size={19} aria-hidden />
        </Link>
      ) : null}

      <h2 className="lm-v31-task-heading">{filter === FAVORITES ? "收藏的型号" : "可体验模型"}</h2>
      {visible.length ? (
        <div className="lm-grid-2col lm-v31-build-grid" onClickCapture={(event) => {
          if ((event.target as Element).closest("a")) remember(event);
        }}>
          {visible.map((model) => (
            <ModelCard key={model.id} model={model} session={sessionByModel.get(model.id)} favorite={isFavorite(model.id)} onToggleFavorite={() => toggle(model.id)} />
          ))}
        </div>
      ) : (
        <EmptyState icon={<IconWrench size={36} strokeWidth={1.5} />} text={query ? "没有找到符合条件的型号" : filter === FAVORITES ? "还没有收藏的型号" : "这个分类暂无可体验型号"} />
      )}
    </div>
  );
}
