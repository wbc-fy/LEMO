"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { IconHeart, IconSliders, IconStar } from "@/components/ui/Icons";
import { EmptyState, ErrorBox, SkeletonGrid } from "@/components/ui/States";
import SearchInput from "@/components/ui/SearchInput";
import Tabs from "@/components/ui/Tabs";
import NoteCard from "@/components/post/NoteCard";
import { useAuth } from "@/features/auth/useAuth";
import FavoritePartButton from "@/features/modparts/FavoritePartButton";
import ModPartCard from "@/features/modparts/ModPartCard";
import { getPostsByIds } from "@/lib/api";
import { listFavoriteModParts } from "@/lib/api/modparts";
import { featureFlags } from "@/lib/config";
import { useInteractions } from "@/lib/interactions";
import type { ModPart, Post } from "@/lib/types";

export default function SavedPostList({ kind }: { kind: "liked" | "favorited" }) {
  const { liked, favorited, toggleLike, toggleFavorite } = useInteractions();
  const { user, isRemote, ready, loggedOut } = useAuth();
  const uid = user?.id;
  const favorites = kind === "favorited";
  const partFavorites = favorites && featureFlags.modPartsIndex;
  const ids = favorites ? favorited : liked;
  const idsKey = ids.join(",");
  const [posts, setPosts] = useState<{ key: string; items: Post[] } | null>(null);
  const [partList, setPartList] = useState<{ uid: string; items: ModPart[]; unavailableCount: number } | null>(null);
  const [partError, setPartError] = useState(false);
  const [postError, setPostError] = useState(false);
  const [reload, setReload] = useState(0);
  const [tab, setTab] = useState("all");
  const [query, setQuery] = useState("");
  const [manage, setManage] = useState(false);

  useEffect(() => {
    let active = true;
    setPostError(false);
    if (!idsKey) {
      setPosts({ key: idsKey, items: [] });
      return;
    }
    void getPostsByIds(idsKey.split(",")).then((items) => {
      if (active) setPosts({ key: idsKey, items });
    }).catch(() => {
      if (active) setPostError(true);
    });
    return () => { active = false; };
  }, [idsKey, reload]);

  useEffect(() => {
    if (!partFavorites || !ready || !isRemote || loggedOut || !uid) return;
    let active = true;
    setPartError(false);
    void listFavoriteModParts().then(({ items, unavailableCount }) => {
      if (active) setPartList({ uid, items, unavailableCount });
    }).catch(() => {
      if (active) setPartError(true);
    });
    return () => { active = false; };
  }, [partFavorites, ready, isRemote, loggedOut, uid, reload]);

  const hasAccount = Boolean(ready && isRemote && !loggedOut && uid);
  const visibleParts = hasAccount && partList?.uid === uid ? partList : null;
  const waitingParts = partFavorites && (!ready || (hasAccount && !visibleParts && !partError));
  const keyword = query.trim().toLocaleLowerCase();
  const matches = (value: string) => !keyword || value.toLocaleLowerCase().includes(keyword);
  const installedIds = new Set(ids);
  const noteItems = (posts?.items ?? []).filter((post) => installedIds.has(post.id));
  const matchingNotes = noteItems.filter((post) => matches(`${post.title} ${post.authorName}`));
  const matchingParts = visibleParts?.items.filter((part) => matches(`${part.title} ${part.authorName ?? ""}`)) ?? [];
  const unavailableNotes = posts?.key === idsKey ? ids.length - noteItems.length : 0;
  const unavailableParts = visibleParts?.unavailableCount ?? 0;
  const pending = (tab !== "parts" && posts?.key !== idsKey && !postError) || (tab !== "notes" && waitingParts);
  const failed = (tab !== "parts" && postError) || (tab !== "notes" && partError);
  const showNotes = tab !== "parts";
  const showParts = partFavorites && tab !== "notes";
  const results = (showNotes ? matchingNotes.length : 0) + (showParts ? matchingParts.length : 0);
  const retry = () => setReload((value) => value + 1);

  return (
    <>
      {partFavorites ? (
        <Tabs className="lm-v3-profile-tabs" tabs={[
          { key: "all", label: "全部" }, { key: "parts", label: "改件" }, { key: "notes", label: "笔记" },
        ]} activeKey={tab} onChange={setTab} panels={{ all: null, parts: null, notes: null }} />
      ) : null}
      <div className="lm-v31-list-tools">
        <SearchInput value={query} onChange={setQuery} placeholder={favorites ? "搜索收藏内容" : "搜索喜欢的笔记"}
          ariaLabel={favorites ? "搜索收藏内容" : "搜索喜欢的笔记"} />
        <button type="button" className="lm-icon-btn lm-v31-manage-toggle" aria-label={manage ? "退出管理" : "管理列表"}
          aria-pressed={manage} onClick={() => setManage(!manage)}><IconSliders size={21} /></button>
      </div>
      {failed ? <ErrorBox desc="列表同步失败，已保留本机记录" onRetry={retry} /> : null}
      {showParts && ready && !isRemote && favorites ? <p className="lm-meta">暂时无法同步账号改件收藏。</p> : null}
      {showParts && tab === "parts" && loggedOut ? <p className="lm-v31-notice">登录后可查看账号改件收藏。</p> : null}
      {showNotes && unavailableNotes > 0 ? <p className="lm-meta">{unavailableNotes} 条笔记已失效或暂不可见。</p> : null}
      {showParts && unavailableParts > 0 ? <p className="lm-meta">{unavailableParts} 件改件已失效或暂不可见。</p> : null}
      {results > 0 ? (
        <div className="lm-v31-note-grid">
          {showParts ? matchingParts.map((part) => (
            <div className="lm-v31-saved-item" key={part.id}>
              <ModPartCard part={part} />
              {manage ? <div className="lm-v31-saved-action"><FavoritePartButton partId={part.id} onRemove={() => {
                setPartList((current) => current ? { ...current, items: current.items.filter((item) => item.id !== part.id) } : null);
              }} /></div> : null}
            </div>
          )) : null}
          {showNotes ? matchingNotes.map((post) => (
            <div className="lm-v31-saved-item" key={post.id}>
              <NoteCard post={post} forceLiked={!favorites} />
              {manage ? (
                <button type="button" className="lm-btn lm-btn--secondary lm-v31-saved-action"
                  onClick={() => favorites ? toggleFavorite(post.id) : toggleLike(post.id)}>
                  {favorites ? "取消收藏" : "取消喜欢"}
                </button>
              ) : null}
            </div>
          )) : null}
        </div>
      ) : pending ? <SkeletonGrid count={4} ratio="4-5" />
        : !failed && !(showParts && tab === "parts" && loggedOut) ? (
          <EmptyState
            icon={favorites ? <IconStar size={40} /> : <IconHeart size={40} />}
            text={keyword ? "没有符合条件的内容" : favorites ? "暂时没有收藏内容" : "还没有喜欢的笔记"}
            action={keyword ? undefined : <Link className="lm-btn lm-btn--secondary" href={tab === "parts" ? "/mod-parts" : "/"}>去发现</Link>}
          />
        ) : null}
    </>
  );
}
