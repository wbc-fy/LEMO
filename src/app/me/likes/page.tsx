"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import NoteCard from "@/components/post/NoteCard";
import Button from "@/components/ui/Button";
import { EmptyState, SkeletonGrid } from "@/components/ui/States";
import TopBar from "@/components/ui/TopBar";
import { useToast } from "@/components/ui/Toast";
import { useAuth } from "@/features/auth/useAuth";
import ModPartCard from "@/features/modparts/ModPartCard";
import { interactionItemsById, loadInteractedNotes, useInteractionCollection } from "@/features/profile/useInteractionCollection";
import { refreshInteractionIds } from "@/lib/api/core/interaction-sync";
import { removePostLike } from "@/lib/api/interactions";
import { loadMyModPartLikes, setModPartLiked, subscribeModPartLikes } from "@/lib/api/modparts/likes";
import { useInteractions } from "@/lib/interactions";
import { pb, sessionUserId } from "@/lib/pocketbase";
import type { ModPart, Post } from "@/lib/types";

const categories = { all: "全部", note: "笔记", part: "改件" } as const;
type Category = keyof typeof categories;
type Entry = { kind: "note"; id: string; item?: Post } | { kind: "part"; id: string; item?: ModPart };
const PAGE_SIZE = 24;

function entryKey(entry: Entry) {
  return entry.kind + ":" + entry.id;
}

function subscribeSession(onChange: () => void) {
  return pb().authStore.onChange(onChange);
}

export default function MyLikesPage() {
  const { ready } = useAuth();
  const ownerId = useSyncExternalStore(subscribeSession, sessionUserId, () => null);
  if (ready) return <Likes key={ownerId ?? "guest"} ownerId={ownerId} />;
  return (
    <>
      <TopBar title="我的喜欢" showBack backHref="/me" />
      <main className="lm-page lm-interaction-list" aria-busy="true"><SkeletonGrid /></main>
    </>
  );
}

function Likes({ ownerId }: { ownerId: string | null }) {
  const { liked } = useInteractions();
  const toast = useToast();
  const [category, setCategory] = useState<Category>("all");
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [manage, setManage] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [removing, setRemoving] = useState<string[]>([]);
  const [batchNoteIds, setBatchNoteIds] = useState<string[] | null>(null);
  const [accountRead, setAccountRead] = useState<"loading" | "ok" | "failed">(ownerId ? "loading" : "ok");
  const inFlight = useRef(false);
  const refreshPartsAfterWrite = useRef(false);
  const manageButton = useRef<HTMLButtonElement>(null);
  const noteLoadIds = batchNoteIds ?? liked;
  const notes = useInteractionCollection(() => loadInteractedNotes(noteLoadIds), JSON.stringify(noteLoadIds));
  const parts = useInteractionCollection(
    () => ownerId ? loadMyModPartLikes(ownerId) : Promise.resolve({ ids: [], items: [] }),
    ownerId ?? "",
  );

  useEffect(() => {
    if (!ownerId) return;
    let active = true;
    void refreshInteractionIds(ownerId, ["like"]).then((ok) => {
      if (active) setAccountRead(ok ? "ok" : "failed");
    });
    return () => { active = false; };
  }, [ownerId]);

  const retryParts = parts.retry;
  useEffect(() => {
    if (!ownerId) return;
    return subscribeModPartLikes(ownerId, () => {
      if (inFlight.current) refreshPartsAfterWrite.current = true;
      else retryParts();
    });
  }, [ownerId, retryParts]);

  const noteById = interactionItemsById(notes.data);
  const partById = interactionItemsById(parts.data);
  const noteIds = new Set(liked);
  const entries: Entry[] = [
    ...(notes.data?.ids ?? []).filter((id) => noteIds.has(id))
      .map((id): Entry => ({ kind: "note", id, item: noteById.get(id) })),
    ...(parts.data?.ids ?? []).map((id): Entry => ({ kind: "part", id, item: partById.get(id) })),
  ];
  const filtered = entries.filter((entry) => category === "all" || entry.kind === category);
  const visible = filtered.filter((entry) => !removing.includes(entryKey(entry)));
  const selection = filtered.filter((entry) => selected.includes(entryKey(entry)));
  const showNotes = category !== "part";
  const showParts = category !== "note";
  const loading = (showNotes && (notes.pending || accountRead === "loading")) || (showParts && parts.pending);
  const failed = (showNotes && (notes.error || accountRead === "failed")) || (showParts && parts.error);
  const busy = removing.length > 0;

  function toggleSelection(key: string) {
    setSelected((current) => current.includes(key) ? current.filter((item) => item !== key) : [...current, key]);
  }

  async function removeSelected() {
    if (inFlight.current || !selection.length || sessionUserId() !== ownerId) return;
    inFlight.current = true;
    setBatchNoteIds(liked);
    setRemoving(selection.map(entryKey));
    setSelected([]);
    try {
      let removed = 0;
      for (const entry of selection) {
        if (sessionUserId() !== ownerId) return;
        try {
          if (entry.kind === "note") {
            if (!(await removePostLike(entry.id, ownerId))) continue;
            notes.remove(entry.id);
          } else {
            if (!ownerId) continue;
            await setModPartLiked(entry.id, false, ownerId);
            parts.remove(entry.id);
          }
          removed += 1;
        } catch { /* 保留未成功的条目，继续处理其他已选项 */ }
      }
      if (sessionUserId() !== ownerId) return;
      const failedCount = selection.length - removed;
      toast.show(
        failedCount ? `已取消 ${removed} 项，${failedCount} 项未成功，已恢复显示。` : `已取消 ${removed} 项喜欢`,
        failedCount ? "error" : "success",
      );
      manageButton.current?.focus({ preventScroll: true });
    } finally {
      inFlight.current = false;
      if (refreshPartsAfterWrite.current) {
        refreshPartsAfterWrite.current = false;
        retryParts();
      }
      setBatchNoteIds(null);
      setRemoving([]);
    }
  }

  return (
    <>
      <TopBar title="我的喜欢" showBack backHref="/me" className="lm-interaction-list__topbar">
        <button ref={manageButton} type="button" className="lm-btn lm-btn--secondary lm-interaction-list__manage"
          aria-pressed={manage} aria-disabled={busy} onClick={() => {
            if (inFlight.current) return;
            setManage(!manage);
            setSelected([]);
          }}>
          {manage ? "完成" : "管理"}
        </button>
      </TopBar>
      <main className="lm-page lm-interaction-list lm-liked-items">
        <div className="lm-interaction-list__filters" role="group" aria-label="喜欢类型">
          {(Object.keys(categories) as Category[]).map((type) => (
            <button key={type} type="button" aria-pressed={category === type} disabled={busy} onClick={() => {
              setCategory(type);
              setLimit(PAGE_SIZE);
              setSelected([]);
            }}>{categories[type]}</button>
          ))}
        </div>
        {manage ? (
          <div className="lm-interaction-list__notice">
            <span aria-live="polite">{busy ? "正在取消喜欢…" : `已选 ${selection.length} 项`}</span>
            <Button variant="soft" disabled={!selection.length || loading} loading={busy} onClick={() => void removeSelected()}>
              取消所选喜欢
            </Button>
          </div>
        ) : null}
        {showNotes && (accountRead === "failed" || notes.error) ? (
          <div className="lm-interaction-list__notice">
            <p role="alert">{notes.error ? "笔记加载失败，请重试。" : "账号里的喜欢加载失败，暂时显示本机记录。"}</p>
            <Button variant="soft" onClick={() => {
              notes.retry();
              if (!ownerId) return;
              setAccountRead("loading");
              void refreshInteractionIds(ownerId, ["like"]).then((ok) => setAccountRead(ok ? "ok" : "failed"));
            }}>重试笔记</Button>
          </div>
        ) : null}
        {showParts && parts.error ? (
          <div className="lm-interaction-list__notice">
            <p role="alert">改件加载失败，请重试。</p>
            <Button variant="soft" onClick={parts.retry}>重试改件</Button>
          </div>
        ) : null}
        {category === "part" && !ownerId ? (
          <EmptyState text="登录后可查看账号中的改件点赞。"
            action={<Link className="lm-btn lm-btn--soft" href="/login?returnTo=%2Fme%2Flikes">去登录</Link>} />
        ) : null}
        {visible.length ? (
          <ul className="lm-interaction-list__grid">
            {visible.slice(0, limit).map((entry) => (
              <li key={entryKey(entry)}>
                {entry.kind === "note" && entry.item ? <NoteCard post={entry.item} forceLiked /> :
                  entry.kind === "part" && entry.item ? <ModPartCard part={entry.item} showLiked /> : (
                    <div className="lm-interaction-list__unavailable">
                      <strong>{categories[entry.kind]}已失效</strong>
                      <span className="lm-meta">内容已删除或当前不可见</span>
                    </div>
                  )}
                {manage ? (
                  <label className="lm-interaction-list__selection">
                    <input type="checkbox" checked={selected.includes(entryKey(entry))} disabled={busy}
                      aria-label={`选择${entry.item?.title ?? `失效${categories[entry.kind]}`}`}
                      onChange={() => toggleSelection(entryKey(entry))} />
                    选择
                  </label>
                ) : null}
              </li>
            ))}
          </ul>
        ) : loading ? <SkeletonGrid /> : !failed && !busy && (category !== "part" || ownerId) ? (
          <EmptyState text="还没有喜欢的内容，去发现看看吧。"
            action={<Link className="lm-btn lm-btn--soft" href="/">去发现</Link>} />
        ) : null}
        {visible.length > limit ? (
          <Button variant="soft" className="lm-interaction-list__more" onClick={() => setLimit(limit + PAGE_SIZE)}>
            加载更多
          </Button>
        ) : null}
      </main>
    </>
  );
}
