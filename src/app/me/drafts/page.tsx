"use client";
import { blankRights, declaration, Declaration } from "@/features/copyright/Declaration";


import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import Button from "@/components/ui/Button";
import Sheet from "@/components/ui/Sheet";
import { EmptyState, SkeletonRows } from "@/components/ui/States";
import TopBar from "@/components/ui/TopBar";
import { useToast } from "@/components/ui/Toast";
import { useAuth } from "@/features/auth/useAuth";
import { PublicationPreview } from "@/features/publish/PublicationPreview";
import { loadMyModParts } from "@/lib/api/modparts";
import {
  clearPostDraft, deletePost, loadMyPosts, postDraftOwnerId, readPostDraft, republishDraft, type ManagedPost,
} from "@/lib/api/posts";
import { featureFlags, internationalEdition, storageKeys } from "@/lib/config";
import { toolsOnly } from "@/lib/api/core/site-routing";
import { persistedUserId, sessionUserId } from "@/lib/pocketbase";
import type { ModPart } from "@/lib/types";
import { parsePBDate, storageGet, storageRemove, timeAgo } from "@/lib/utils";

const partManagement = "/me/parts?status=draft";
const signIn = "/login?returnTo=%2Fme%2Fdrafts";
type Tab = "notes" | "parts";
type PartDraft = ModPart & { updatedAt?: string };
type Load<T> = { rows?: T[]; error?: string };
type Removal = { title: string; remove: () => void | Promise<void> };

function getLocalCabinetDrafts(ownerId: string | null | undefined) {
  if (!ownerId) return [];
  const item = storageGet<Record<string, unknown> | null>(storageKeys.addItemDraft + ":user:" + ownerId, null);
  const set = storageGet<Record<string, unknown> | null>(storageKeys.setEditorDraft + ":user:" + ownerId, null);
  const text = (value: unknown) => typeof value === "string" ? value.trim() : "";
  const itemTitle = text(item?.name) || text(item?.note);
  const setTitle = Array.isArray(set?.blocks) ? text(set.title) || (set.blocks.length ? `${set.blocks.length} 个内容块` : "") : "";
  return [
    ...(itemTitle ? [{ key: storageKeys.addItemDraft + ":user:" + ownerId, type: "藏品录入", title: itemTitle }] : []),
    ...(setTitle ? [{ key: storageKeys.setEditorDraft + ":user:" + ownerId, type: "收藏集编辑", title: setTitle }] : []),
  ];
}

function savedLabel(savedAt?: string) {
  const date = parsePBDate(savedAt);
  return Number.isFinite(date) ? timeAgo(new Date(date).toISOString()) : "保存时间未知";
}

function DraftRow({ title, source, detail, children }: {
  title: string; source: string; detail?: string; children: ReactNode;
}) {
  return (
    <li className="lm-draft-box__row">
      <div className="lm-draft-box__meta">
        <h3>{title || "无标题"}</h3>
        <p className="lm-meta">{source}</p>
        {detail ? <p className="lm-meta">{detail}</p> : null}
      </div>
      <div className="lm-draft-box__actions">{children}</div>
    </li>
  );
}

function LoadMessage({ error, pending, retry }: { error?: string; pending: boolean; retry: () => void }) {
  if (error) return (
    <div className="lm-draft-box__error">
      <p role="alert">{error}</p>
      <Button variant="soft" onClick={retry}>重试</Button>
    </div>
  );
  return pending ? <SkeletonRows count={2} /> : null;
}

export default function DraftsPage() {
  const { ready, isLoggedIn } = useAuth();
  const authorId = ready && isLoggedIn ? sessionUserId() : null;
  return (
    <>
      <TopBar title="草稿箱" showBack backHref="/me" className="lm-draft-box__topbar" />
      {ready && toolsOnly && !authorId ? (
        <div className="lm-page lm-draft-box"><Link href={signIn}>登录后管理本机草稿</Link></div>
      ) : ready ? <DraftBox key={authorId ?? "local"} authorId={authorId} /> : (
        <div className="lm-page lm-draft-box"><SkeletonRows count={2} /></div>
      )}
    </>
  );
}

function DraftBox({ authorId }: { authorId: string | null }) {
  const [tab, setTab] = useState<Tab>("notes");
  const [localNote, setLocalNote] = useState<ReturnType<typeof readPostDraft>>(null);
  const [cabinet, setCabinet] = useState<ReturnType<typeof getLocalCabinetDrafts>>([]);
  const [posts, setPosts] = useState<Load<ManagedPost>>({});
  const [parts, setParts] = useState<Load<PartDraft>>({});
  const [postsAttempt, setPostsAttempt] = useState(0);
  const [partsAttempt, setPartsAttempt] = useState(0);
  const [removal, setRemoval] = useState<Removal | null>(null);
  const [rights,setRights]=useState<{id:string;value:typeof blankRights}>({id:"",value:blankRights});
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const removeTrigger = useRef<HTMLButtonElement>(null);
  const toast = useToast();
  const localId = authorId ?? postDraftOwnerId();

  useEffect(() => {
    setLocalNote(readPostDraft(localId));
    setCabinet(getLocalCabinetDrafts(localId));
  }, [localId]);

  useEffect(() => {
    if (toolsOnly || !authorId) return;
    let active = true;
    setPosts({});
    void loadMyPosts(authorId, { draftsOnly: true }).then((rows) => {
      if (active) setPosts({ rows });
    }).catch(() => {
      if (active) setPosts({ error: "账号笔记草稿读取失败，请重试。" });
    });
    return () => { active = false; };
  }, [authorId, postsAttempt]);

  useEffect(() => {
    if (toolsOnly || !authorId || tab !== "parts") return;
    let active = true;
    setParts({});
    void loadMyModParts({ all: true, draftsOnly: true }).then((result) => {
      if (!active) return;
      setParts(result.ok && result.data ? { rows: result.data } : { error: "改件草稿读取失败，请重试。" });
    }).catch(() => {
      if (active) setParts({ error: "改件草稿读取失败，请重试。" });
    });
    return () => { active = false; };
  }, [authorId, partsAttempt, tab]);

  async function run(action: () => void | Promise<void>) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await action();
      setRemoval(null);
    } catch (error) {
      toast.show(error instanceof Error ? error.message : "操作失败，请重试。", "error");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  function startRemoval(button: HTMLButtonElement, title: string, remove: Removal["remove"]) {
    removeTrigger.current = button;
    setRemoval({ title, remove: () => {
      if (toolsOnly && (!authorId || sessionUserId() !== authorId || persistedUserId() !== authorId))
        throw new Error("账号已切换，请重新打开草稿箱。");
      return remove();
    } });
  }

  function checkAuthor() {
    if (!authorId || sessionUserId() !== authorId) throw new Error("登录状态已变化，请重新登录。");
  }

  const matchingPost = posts.rows?.find((post) => post.id === localNote?.legacyId);
  const localPending = internationalEdition && matchingPost?.status === "pending";

  return (
    <div className="lm-page lm-draft-box">
      {toolsOnly ? <Link className="lm-list-item" href="/me/privacy/rights">查阅账号笔记与申请删除 ›</Link> : <div className="lm-draft-box__tabs" role="group" aria-label="草稿类型">
        <button type="button" aria-pressed={tab === "notes"} onClick={() => setTab("notes")}>笔记草稿</button>
        <button type="button" aria-pressed={tab === "parts"} onClick={() => setTab("parts")}>改件草稿</button>
      </div>}
      {tab === "notes" ? (
        <>
          <section className="lm-draft-box__section" aria-labelledby="local-note-drafts">
            <h2 id="local-note-drafts">本机笔记</h2>
            {toolsOnly ? <p className="lm-meta">仅显示本机保存的文字。请先复制需要保留的内容。</p> : (!internationalEdition || (localNote && !localPending)) ? <p className="lm-meta">本机只恢复文字，未上传的图片需要重新选择。</p> : null}
            {localNote ? (
              <ul className="lm-draft-box__list">
                <DraftRow title={localNote.title || localNote.content} source={"本机草稿 · " + savedLabel(localNote.savedAt)}
                  detail={toolsOnly && localNote.title ? localNote.content : undefined}>
                  {toolsOnly ? null : localPending ? <span className="lm-meta">待审核</span> :
                    <Link className="lm-btn lm-btn--primary" href={matchingPost ? "/publish?edit=" + encodeURIComponent(matchingPost.id) : "/publish"}>继续编辑</Link>}
                  <Button variant="soft" disabled={busy} onClick={(event) => {
                    startRemoval(event.currentTarget, localNote.title || "本机笔记", () => {
                      const current = readPostDraft(localId);
                      if (JSON.stringify(current) !== JSON.stringify(localNote)) {
                        setLocalNote(current);
                        setRemoval(null);
                        throw new Error("本机草稿已变化，请重新确认。");
                      }
                      clearPostDraft(localId);
                      setLocalNote(null);
                      toast.show("已删除本机草稿", "success");
                    });
                  }}>删除</Button>
                </DraftRow>
              </ul>
            ) : <EmptyState text="本机没有单独保存的笔记草稿。" />}
          </section>
          {!toolsOnly && <section className="lm-draft-box__section" aria-labelledby="account-note-drafts">
            <h2 id="account-note-drafts">账号笔记</h2>
            {authorId ? (
              <>
                <LoadMessage error={posts.error} pending={!posts.rows} retry={() => setPostsAttempt((value) => value + 1)} />
                {posts.rows?.length === 0 ? <EmptyState text="账号还没有未完成的笔记。" /> : null}
                {posts.rows?.length ? (
                  <ul className="lm-draft-box__list">
                    {posts.rows.map((post, index) => {
                      const returned = post.status === "draft" && Boolean(post.modNote);
                      const pendingReview = internationalEdition && post.status === "pending";
                      const status = post.status === "pending" ? "待审核" : returned ? "已退回" : "未提交";
                      return (
                        <DraftRow
                          key={post.id + ":" + index}
                          title={post.title}
                          source={`账号草稿 · ${status} · ${savedLabel(post.updatedAt)}`}
                          detail={returned ? "退回原因：" + post.modNote : !pendingReview && !post.photos?.length ? "未上传的图片需要重新选择。" : undefined}
                        >
                          {pendingReview ? (
                            post.id.startsWith("intl_") ? <PublicationPreview post={post} /> : null
                          ) : <Link className="lm-btn lm-btn--primary" href={"/publish?edit=" + encodeURIComponent(post.id)}>继续编辑</Link>}
                          {returned ? <div>
                      {post.board === "广场" && (
                        <Declaration value={rights.id === post.id ? rights.value : blankRights}
                          onChange={value => setRights({ id: post.id, value })} />
                      )}
                      <Button variant="soft" disabled={busy || (post.board === "广场" && (rights.id !== post.id || !declaration(rights.value)))} onClick={() => void run(async () => {
                            checkAuthor();
                            const result = await republishDraft(post.id, { rowId: post.rowId, rightsPayload: post.board === "广场" && rights.id === post.id ? declaration(rights.value) : undefined });
                            if (!result.ok) throw new Error(result.error || "提交失败，请重试。");
                            toast.show("已提交，等待审核", "success");
                            setPostsAttempt((value) => value + 1);
                          })}>重新提交审核</Button></div> : null}
                          <Button variant="soft" disabled={busy} onClick={(event) => {
                            startRemoval(event.currentTarget, post.title || "账号笔记", async () => {
                              checkAuthor();
                              await deletePost(post.id, { rowId: post.rowId });
                              setLocalNote(readPostDraft(localId));
                              setPostsAttempt((value) => value + 1);
                              toast.show("已删除账号草稿", "success");
                            });
                          }}>删除</Button>
                        </DraftRow>
                      );
                    })}
                  </ul>
                ) : null}
              </>
            ) : <EmptyState text="登录后可查看账号中的笔记草稿。" action={<Link className="lm-btn lm-btn--soft" href={signIn}>去登录</Link>} />}
          </section>}
        </>
      ) : (
        <section className="lm-draft-box__section" aria-labelledby="account-part-drafts">
          <h2 id="account-part-drafts">账号改件</h2>
          {authorId ? (
            <>
              <Link className="lm-btn lm-btn--soft lm-draft-box__part-link" href={partManagement}>去我的投稿管理</Link>
              <LoadMessage error={parts.error} pending={!parts.rows} retry={() => setPartsAttempt((value) => value + 1)} />
              {parts.rows?.length === 0 ? <EmptyState text="账号还没有改件草稿。" /> : null}
              {parts.rows?.length ? (
                <ul className="lm-draft-box__list">
                  {parts.rows.map((part) => (
                    <DraftRow key={part.id} title={part.title} source={"账号草稿 · 未发布 · " + savedLabel(part.updatedAt)}
                      detail={part.glbKey ? "已保存模型文件" : "无 3D 文件，可按图文作品继续编辑"}
                    >
                      <Link className="lm-btn lm-btn--primary"
                        href={featureFlags.modPartsUpload ? "/publish/mod-part?draftId=" + encodeURIComponent(part.id) : partManagement}>
                        {featureFlags.modPartsUpload ? "继续编辑" : "管理投稿"}
                      </Link>
                    </DraftRow>
                  ))}
                </ul>
              ) : null}
            </>
          ) : <EmptyState text="登录后可继续编辑账号中的改件草稿。" action={<Link className="lm-btn lm-btn--soft" href={signIn}>去登录</Link>} />}
        </section>
      )}
      {cabinet.length ? (
        <section className="lm-draft-box__section" aria-labelledby="cabinet-local-drafts">
          <h2 id="cabinet-local-drafts">本机展柜表单</h2>
          <ul className="lm-draft-box__list">
            {cabinet.map((draft) => (
              <DraftRow key={draft.key} title={draft.title} source={"本机草稿 · " + draft.type}>
                <Link className="lm-btn lm-btn--soft" href="/cabinet">去展柜</Link>
                <Button variant="soft" onClick={(event) => {
                  startRemoval(event.currentTarget, draft.title, () => {
                    storageRemove(draft.key);
                    setCabinet(getLocalCabinetDrafts(localId));
                    toast.show("已删除本机表单草稿", "success");
                  });
                }}>删除</Button>
              </DraftRow>
            ))}
          </ul>
        </section>
      ) : null}
      <Sheet title="删除草稿" className="lm-draft-box__sheet" open={Boolean(removal)} onClose={() => {
        if (!busyRef.current) setRemoval(null);
      }} returnFocus={() => {
        if (removeTrigger.current?.isConnected) removeTrigger.current.focus({ preventScroll: true });
      }}>
        {removal ? (
          <div className="lm-draft-box__confirm">
            <p>确定删除「{removal.title}」？删除后无法恢复。</p>
            <Button variant="soft" disabled={busy} onClick={() => setRemoval(null)}>取消</Button>
            <Button variant="danger" loading={busy} onClick={() => void run(removal.remove)}>确认删除</Button>
          </div>
        ) : null}
      </Sheet>
    </div>
  );
}
