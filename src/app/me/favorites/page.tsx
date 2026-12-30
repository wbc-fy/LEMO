"use client";
import { toolsOnly } from "@/lib/api/core/site-routing";

import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type MouseEvent } from "react";
import NoteCard from "@/components/post/NoteCard";
import { PublicationFavorites } from "@/features/edition/PublicationNotes";
import { internationalEdition } from "@/lib/config";
import Button from "@/components/ui/Button";
import SearchInput from "@/components/ui/SearchInput";
import { EmptyState, SkeletonGrid } from "@/components/ui/States";
import TopBar from "@/components/ui/TopBar";
import { useToast } from "@/components/ui/Toast";
import { useAuth } from "@/features/auth/useAuth";
import ModelCard from "@/features/build/ModelCard";
import { removeFavoriteModel, useModelFavorites } from "@/features/build/favorites";
import ModPartCard from "@/features/modparts/ModPartCard";
import { getBuildModels } from "@/lib/api/build";
import { hasFavoriteReadFailure, refreshInteractionIds } from "@/lib/api/core/interaction-sync";
import { readPendingInteractions } from "@/lib/api/interaction-storage";
import { removePostFavorite, retryPostFavoriteSync } from "@/lib/api/interactions";
import { loadMyModPartFavorites, setModPartFavorite } from "@/lib/api/modparts/favorites";
import { interactionItemsById, loadInteractedNotes, useInteractionCollection } from "@/features/profile/useInteractionCollection";
import { useInteractions } from "@/lib/interactions";
import { pb, sessionUserId } from "@/lib/pocketbase";
import type { BuildModelSummary, ModPart, Post } from "@/lib/types";

const categories = { all: "全部", part: "改件", note: "笔记", model: "模型" } as const;
type Category = keyof typeof categories;
type Entry =
  | { kind: "part"; id: string; item?: ModPart }
  | { kind: "note"; id: string; item?: Post }
  | { kind: "model"; id: string; item?: BuildModelSummary };
const PAGE_SIZE = 24;

function entryTitle(entry: Entry) {
  return entry.kind === "model" ? entry.item?.name : entry.item?.title;
}

function matches(entry: Entry, keyword: string) {
  const secondary = entry.kind === "model" ? entry.item?.series : entry.item?.authorName;
  const category = entry.kind === "note" ? entry.item?.tags?.join(" ") : entry.item?.category;
  return [entryTitle(entry), secondary, category].some((value) => value?.toLowerCase().includes(keyword));
}

function subscribeSession(onChange: () => void) {
  return pb().authStore.onChange(onChange);
}

export default function FavoritesPage() {
  const { ready } = useAuth();
  const ownerId = useSyncExternalStore(subscribeSession, sessionUserId, () => null);
  return ready ? <Favorites key={ownerId ?? "guest"} ownerId={ownerId} /> : (
    <>
      <TopBar title="我的收藏" showBack backHref="/me" />
      <main className="lm-page lm-interaction-list" aria-busy="true"><SkeletonGrid /></main>
    </>
  );
}

function Favorites({ ownerId }: { ownerId: string | null }) {
  const { favorited } = useInteractions();
  const models = useModelFavorites();
  const [category, setCategory] = useState<Category>("all");
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [manage, setManage] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const removalInFlight = useRef(false);
  const toast = useToast();
  const restoreTop = useRef<number | null>(null);
  const [checkingAccount, setCheckingAccount] = useState(Boolean(ownerId));
  const manageButton = useRef<HTMLButtonElement>(null);
  const positionKey = "lemo.favorites.position:" + (ownerId ?? "guest");
  const notes = useInteractionCollection(() => loadInteractedNotes(toolsOnly ? [] : favorited), JSON.stringify(favorited));
  const parts = useInteractionCollection(async () => {
    if (!ownerId) return { ids: [], items: [] };
    const { ids, parts } = await loadMyModPartFavorites(ownerId);
    return { ids, items: parts };
  }, ownerId ?? "");
  const builds = useInteractionCollection(async () => {
    const ids = [...new Set(models.favorites)].reverse();
    return { ids, items: ids.length ? await getBuildModels() : [] };
  }, JSON.stringify(models.favorites));

  useEffect(() => {
    if (!ownerId) return;
    let active = true;
    void refreshInteractionIds(ownerId, ["fav"]).finally(() => {
      if (active) setCheckingAccount(false);
    });
    return () => { active = false; };
  }, [ownerId]);

  useEffect(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(positionKey) ?? "null");
      sessionStorage.removeItem(positionKey);
      if (!saved) return;
      if (Object.hasOwn(categories, saved.category) && !(toolsOnly && saved.category === "note")) setCategory(saved.category);
      if (typeof saved.query === "string") setQuery(saved.query);
      if (Number.isSafeInteger(saved.limit) && saved.limit >= PAGE_SIZE) setLimit(saved.limit);
      if (typeof saved.top === "number" && saved.top >= 0) restoreTop.current = saved.top;
    } catch { /* 列表可在无本机存储时使用 */ }
  }, [positionKey]);

  const sources = [
    ...(category === "all" || category === "part" ? [{ label: "改件", source: parts }] : []),
    ...(!toolsOnly && (category === "all" || category === "note") ? [{ label: "笔记", source: notes }] : []),
    ...(category === "all" || category === "model" ? [{ label: "模型", source: builds }] : []),
  ];
  const notesSelected = !toolsOnly && (category === "all" || category === "note");
  const loading = sources.some(({ source }) => source.pending) || (notesSelected && checkingAccount);
  const favoriteReadFailed = ownerId ? hasFavoriteReadFailure(ownerId) : false;
  const hasError = sources.some(({ source }) => source.error);

  useLayoutEffect(() => {
    if (loading || hasError || (notesSelected && favoriteReadFailed) || restoreTop.current === null) return;
    const frame = requestAnimationFrame(() => {
      if (restoreTop.current === null) return;
      window.scrollTo({ top: restoreTop.current, behavior: "instant" });
      restoreTop.current = null;
    });
    return () => cancelAnimationFrame(frame);
  }, [loading, hasError, notesSelected, favoriteReadFailed]);

  const partById = interactionItemsById(parts.data);
  const noteById = interactionItemsById(notes.data);
  const modelById = interactionItemsById(builds.data);
  const entries: Entry[] = [
    ...(parts.data?.ids ?? []).map((id): Entry => ({ kind: "part", id, item: partById.get(id) })),
    ...(notes.data?.ids ?? []).filter((id) => favorited.includes(id))
      .map((id): Entry => ({ kind: "note", id, item: noteById.get(id) })),
    ...(builds.data?.ids ?? []).filter((id) => models.favorites.includes(id))
      .map((id): Entry => ({ kind: "model", id, item: modelById.get(id) })),
  ];
  const keyword = query.trim().toLowerCase();
  const visible = entries.filter((entry) => (category === "all" || entry.kind === category) && (!keyword || matches(entry, keyword)));
  const pendingSync = ownerId ? Object.keys(readPendingInteractions(ownerId, "fav")).length : 0;

  function rememberPosition(event: MouseEvent<HTMLUListElement>) {
    if (!(event.target instanceof Element) || !event.target.closest("a") || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    try {
      sessionStorage.setItem(positionKey, JSON.stringify({ category, query, limit, top: window.scrollY }));
    } catch { /* 交由浏览器处理返回位置 */ }
  }

  async function remove(entry: Entry) {
    if (removalInFlight.current || sessionUserId() !== ownerId) return;
    removalInFlight.current = true;
    setRemoving(entry.kind + ":" + entry.id);
    try {
      if (entry.kind === "note") removePostFavorite(entry.id, ownerId);
      if (entry.kind === "model") removeFavoriteModel(entry.id);
      if (entry.kind === "part" && ownerId) {
        await setModPartFavorite(entry.id, false, ownerId);
        parts.remove(entry.id);
      }
      toast.show("已取消收藏", "success");
      manageButton.current?.focus({ preventScroll: true });
    } catch {
      toast.show("取消收藏失败，已保留收藏，请重试。", "error");
    } finally {
      setRemoving(null);
      removalInFlight.current = false;
    }
  }

  return (
    <>
      <TopBar title="我的收藏" showBack backHref="/me" className="lm-interaction-list__topbar">
        <button ref={manageButton} type="button" className="lm-btn lm-btn--secondary lm-interaction-list__manage" aria-pressed={manage} onClick={() => setManage(!manage)}>
          {manage ? "完成" : "管理"}
        </button>
      </TopBar>
      <main className="lm-page lm-interaction-list">
        {internationalEdition && ownerId && <PublicationFavorites />}
        <div className="lm-interaction-list__filters" role="group" aria-label="收藏类型">
          {(Object.keys(categories) as Category[]).filter(key => !toolsOnly || key !== "note").map((type) => (
            <button key={type} type="button" aria-pressed={category === type} onClick={() => {
              setCategory(type);
              setLimit(PAGE_SIZE);
            }}>{categories[type]}</button>
          ))}
        </div>
        <SearchInput value={query} onChange={(value) => { setQuery(value); setLimit(PAGE_SIZE); }}
          placeholder="搜索收藏内容" ariaLabel="搜索收藏内容" />
        {category === "model" ? <p className="lm-meta">模型收藏保存在当前设备。</p> : null}
        {category === "part" && !ownerId ? (
          <EmptyState text="登录后可查看账号中的改件收藏。"
            action={<Link className="lm-btn lm-btn--soft" href="/login?returnTo=%2Fme%2Ffavorites">去登录</Link>} />
        ) : null}
        {(favoriteReadFailed || pendingSync > 0) && category !== "part" && category !== "model" ? (
          <div className="lm-interaction-list__notice" role="status">
            <span>{favoriteReadFailed ? "账号笔记收藏同步失败，目前显示本机记录。" :
              `有 ${pendingSync} 项笔记收藏变更尚未同步，已保存在本机。`}</span>
            <Button variant="soft" loading={syncing} onClick={() => {
              if (!ownerId) return;
              setSyncing(true);
              void retryPostFavoriteSync(ownerId).finally(() => setSyncing(false));
            }}>重试同步</Button>
          </div>
        ) : null}
        {sources.filter(({ source }) => source.error).map(({ label, source }) => (
          <div key={label} className="lm-interaction-list__notice">
            <p role="alert">{label}收藏加载失败，请重试。</p>
            <Button variant="soft" onClick={source.retry}>重试</Button>
          </div>
        ))}
        {visible.length ? (
          <ul className="lm-interaction-list__grid" onClick={rememberPosition}>
            {visible.slice(0, limit).map((entry) => (
              <li key={entry.kind + ":" + entry.id}>
                {entry.kind === "part" && entry.item ? <ModPartCard part={entry.item} /> :
                  entry.kind === "note" && entry.item ? <NoteCard post={entry.item} /> :
                    entry.kind === "model" && entry.item ? <ModelCard model={entry.item} /> : (
                      <div className="lm-interaction-list__unavailable">
                        <strong>{categories[entry.kind]}已失效</strong>
                        <span className="lm-meta">内容已删除或当前不可见</span>
                      </div>
                    )}
                {manage ? (
                  <Button variant="soft" className="lm-interaction-list__remove"
                    disabled={removing !== null || (entry.kind === "part" && parts.pending)}
                    aria-label={`取消收藏${entryTitle(entry) ?? categories[entry.kind] + "失效条目"}`}
                    onClick={() => void remove(entry)}>
                    {removing === entry.kind + ":" + entry.id ? "正在取消" : "取消收藏"}
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        ) : loading ? <SkeletonGrid /> : !hasError && !(favoriteReadFailed && category !== "part" && category !== "model") && (category !== "part" || ownerId) ? (
          <EmptyState text={keyword ? "没有找到匹配的收藏。" : "暂无收藏"}
            action={keyword ? <Button variant="soft" onClick={() => setQuery("")}>清空搜索</Button> :
              <Link className="lm-btn lm-btn--soft" href="/">去发现</Link>} />
        ) : null}
        {visible.length > limit ? <Button variant="soft" className="lm-interaction-list__more" onClick={() => setLimit(limit + PAGE_SIZE)}>加载更多</Button> : null}
      </main>
    </>
  );
}
