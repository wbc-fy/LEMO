"use client";

import { toolsOnly } from "@/lib/api/core/site-routing";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useBackLayer } from "@/components/ui/useBackLayer";
import { useStickerPicker } from "@/components/ui/useStickerPicker";
import { StickerText } from "@/components/ui/XiaoleSticker";
import { useAuth } from "@/features/auth/useAuth";
import { showUnsupported } from "@/features/mascot/unsupported";
import { commentGroups } from "@/features/feed/commentGroups";
import ReportSheet from "@/features/feed/ReportSheet";
import { confirmAction } from "@/components/ui/ActionDialog";
import AvatarLink from "@/components/ui/AvatarLink";
import { IconHeart, IconClose } from "@/components/ui/Icons";
import { useToast } from "@/components/ui/Toast";
import { apiConfig, domesticEdition, internationalEdition } from "@/lib/config";
import { getGuestbookRecord, setGuestbookClosed } from "@/lib/api/cabinet/guestbook";
import type { DiscussionComment } from "@/lib/edition/discussion";
import { addComment, deleteComment, getCommentsPage, subscribeComments } from "@/lib/api/posts/comments";
import { getCommentEngagement, toggleCommentReaction } from "@/lib/api/posts/commentReactions";
import type { PostComment } from "@/lib/types";
import { timeAgo, uid } from "@/lib/utils";
import s from "./guestbook.module.css";

type Likes = Record<string, { liked: boolean; likes: number }>;
type Book = { id: string; closed: boolean; items: PostComment[]; likes: Likes; total: number };
const demo = !internationalEdition && apiConfig.backend === "mock";
const samples = new Map<string, Book>();

function preview(id: string): Book {
  const saved = samples.get(id);
  if (saved) return saved;
  const item = { id: uid("preview"), authorName: "阿沐", authorId: "demo-visitor", authorAvatar: { gradient: ["#85a29c", "#385868"] as [string, string], emoji: "🤖" },
    text: "这款拼起来手感怎么样？新手适合入吗？", time: new Date(Date.now() - 600000).toISOString() };
  const book = { id, closed: false, items: [item], likes: {}, total: 1 };
  samples.set(id, book);
  return book;
}

export default function Guestbook(props: {ownerId:string;modelId:string}) {
  if (toolsOnly) return <button type="button" className="lm-btn lm-btn--soft" onClick={() => showUnsupported()}>留言</button>;
  return <BookPanel {...props} />;
}

function BookPanel({ ownerId, modelId }: { ownerId: string; modelId: string }) {
  const { user, isLoggedIn: signedIn } = useAuth();
  const isLoggedIn = !!user && (demo || signedIn);
  const owner = user?.id === ownerId;
  const toast = useToast();
  const [book, setBook] = useState<Book>();
  const [failed, setFailed] = useState(false);
  const [retry, reload] = useState(0);
  const [limit, setLimit] = useState(20);
  const [busy, setBusy] = useState(false);
  // undefined 收起，null 写新留言，其他情况回复指定留言。
  const [reply, setReply] = useState<DiscussionComment | null>();
  const drafts = useRef(new Map<string, string>());
  const [text, write] = useState("");
  const [report, setReport] = useState("");
  const input = useRef<HTMLTextAreaElement>(null);
  const root = useRef<HTMLElement>(null);

  useEffect(() => {
    let active = true;
    setFailed(false);
    if (demo) {
      setBook(preview(JSON.stringify([ownerId, modelId])));
      return;
    }
    async function read() {
      const row = await getGuestbookRecord(ownerId, modelId);
      const [page, likes] = await Promise.all([getCommentsPage(row.id, "owned", 1, limit), getCommentEngagement(row.id, "owned")]);
      if (!active) return;
      if (!likes.ok) throw Error();
      const items = [...page.items];
      for (let n = 2; n <= page.totalPages && items.length < limit; n++) {
        if (!active) return;
        const next = await getCommentsPage(row.id, "owned", n, page.perPage);
        items.push(...next.items);
      }
      if (!active) return;
      setBook({ id: row.id, closed: row.commentsClosed, items: items.slice(0, limit), total: page.totalItems, likes: likes.data });
    }
    read().catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [ownerId, modelId, limit, retry, user?.id]);

  const composing = !domesticEdition && reply !== undefined && isLoggedIn && !!book && !book.closed;
  const sheet = root.current?.closest<HTMLElement>(".lm-sheet");
  const motion = useRef<{ top: number; y: number; restore: boolean; animation?: Animation } | null>(null);
  function compose(target: PostComment | null) {
    if (domesticEdition) return showUnsupported();
    const content = root.current?.parentElement;
    const viewport = content?.closest<HTMLElement>("[data-detail-scroll]");
    if (content && viewport && matchMedia("(width < 960px)").matches) {
      const y = content.getBoundingClientRect().top;
      motion.current?.animation?.cancel();
      motion.current = { top: viewport.scrollTop, y, restore: true };
    }
    write(drafts.current.get(target?.id ?? "") ?? "");
    setReply(target);
  }
  const change = (value: string) => {
    drafts.current.set(reply?.id ?? "", value);
    write(value);
  };
  const picker = useStickerPicker(input, change, busy);
  const dismiss = () => { picker.close(); setReply(undefined); };
  useBackLayer(composing, picker.open ? picker.close : dismiss, picker.open);
  useLayoutEffect(() => {
    if (!composing) return;
    const field = input.current;
    field?.focus({ preventScroll: true });
    field?.setSelectionRange(field.value.length, field.value.length);
  }, [composing, reply, sheet]);
  useEffect(() => {
    if (!composing || picker.open) return;
    const escape = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.isComposing || e.defaultPrevented) return;
      e.stopPropagation();
      dismiss();
    };
    window.addEventListener("keydown", escape, true);
    return () => {
      window.removeEventListener("keydown", escape, true);
    };
  }, [composing, picker.open]);

  // 输入栏由布局直接贴住键盘。只对阅读区的突变做位移补间，不延迟焦点。
  useLayoutEffect(() => {
    const content = root.current?.parentElement;
    const viewport = content?.closest<HTMLElement>("[data-detail-scroll]");
    const state = motion.current;
    if (!content || !viewport || !sheet) return;
    const note = reply ? document.getElementById("note-" + reply.id) : root.current?.querySelector("article");
    if (!state) {
      if (composing && reply && note) note.scrollIntoView({ block: "nearest" });
      return;
    }
    const sync = () => {
      const shift = state.animation ? new DOMMatrixReadOnly(getComputedStyle(content).transform === "none"
        ? undefined : getComputedStyle(content).transform).m42 : 0;
      const offset = content.getBoundingClientRect().top - shift - viewport.getBoundingClientRect().top + viewport.scrollTop;
      if (!composing && state.restore) viewport.scrollTop = state.top;
      if (composing && note) {
        const rect = note.getBoundingClientRect();
        // 写新留言时只需露出首条的头像和正文开头，长留言不把列表标题推走。
        const edge = reply ? rect.bottom : Math.min(rect.bottom, rect.top + 84);
        const bottom = edge - content.getBoundingClientRect().top + offset;
        viewport.scrollTop = Math.max(viewport.scrollTop, bottom - viewport.clientHeight + 8);
      }
      const y = viewport.getBoundingClientRect().top + offset - viewport.scrollTop;
      const delta = state.y - y;
      if (Math.abs(delta) < 1) return;
      state.y = y;
      state.animation?.cancel();
      if (Math.abs(delta) < 32 || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      state.animation = content.animate([
        { transform: "translateY(" + (shift + delta) + "px)" },
        { transform: "translateY(0)" },
      ], { duration: 225, easing: "cubic-bezier(.22,.72,.22,1)" });
    };
    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(viewport);
    const stop = () => {
      observer.disconnect();
      if (motion.current === state) motion.current = null;
    };
    const timer = composing ? undefined : window.setTimeout(stop, 500);
    if (!composing) viewport.addEventListener("pointerdown", stop, { once: true });
    return () => {
      observer.disconnect();
      viewport.removeEventListener("pointerdown", stop);
      window.clearTimeout(timer);
    };
  }, [composing, sheet, reply]);

  const id = book?.id;
  useEffect(() => {
    if (!id || demo) return;
    const refresh = () => reload(n => n + 1);
    const stop = subscribeComments(id, refresh, refresh, "owned");
    return () => { void stop.then(unsubscribe => unsubscribe()); };
  }, [id]);
  useEffect(() => {
    if (id && location.hash === "#lm-comments") root.current?.scrollIntoView({ block: "start" });
  }, [id]);

  async function act(task: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    try { await task(); }
    catch (err) { toast.show(err instanceof Error && /手机|绑定|验证/.test(err.message) ? err.message : "操作未成功，请稍后重试", "error"); }
    finally { setBusy(false); }
  }
  function update(next: Book) {
    if (demo) samples.set(next.id, next);
    setBook(next);
  }
  async function send() {
    if (domesticEdition || !book || !user || !text.trim() || book.closed) return;
    const data = { postId: book.id, authorName: user.name, authorAvatar: user.avatar, text: text.trim(),
      parentId: reply?.parentId || reply?.id, replyToHandle: reply?.authorHandle };
    const item = demo ? { ...data, id: uid("preview"), authorId: user.id, authorHandle: user.handle, time: new Date().toISOString() }
      : await addComment({ ...data, target: "owned", replyToSubject: reply?.communityAuthor });
    if ("pendingReview" in item && item.pendingReview) {
      toast.show("留言已提交审核，通过后公开","success");
      drafts.current.delete(reply?.id ?? "");
      dismiss();
      if (internationalEdition) reload(n => n + 1);
      return;
    }
    update({ ...book, items: [...book.items.filter(c => c.id !== item.id), item], total: book.total + 1 });
    if (!demo && book.items.length < book.total) setLimit(book.total + 1);
    if (motion.current) motion.current.restore = false;
    drafts.current.delete(reply?.id ?? "");
    dismiss();
    requestAnimationFrame(() => document.getElementById("note-" + item.id)?.scrollIntoView({ block: "nearest" }));
  }
  async function remove(c: PostComment) {
    if (!book || !await confirmAction("删除留言", c.parentId ? "删除这条回复？" : "这条留言和下面的回复都会删除。")) return;
    if (!demo && !await deleteComment(c.id)) throw Error();
    const items = book.items.filter(i => i.id !== c.id && i.parentId !== c.id);
    update({ ...book, items, total: book.total - (book.items.length - items.length) });
    if (reply?.id === c.id || reply?.parentId === c.id) setReply(undefined);
  }
  async function toggle() {
    if (!book || !owner) return;
    const closed = !book.closed;
    if (!demo) await setGuestbookClosed(ownerId, book.id, closed);
    update({ ...book, closed });
    setReply(undefined);
  }

  function message(c: DiscussionComment) {
    if (!book) return null;
    const current = book.likes[c.id] ?? { likes: 0, liked: false };
    const mine = c.authorId === user?.id && !!user;
    const canReply = isLoggedIn && !book.closed && !c.pendingReview;
    async function like() {
      if (!book) return;
      const liked = demo ? !current.liked : await toggleCommentReaction({ postId: book.id, commentId: c.id, target: "owned" });
      const likes = Math.max(0, current.likes + Number(liked) - Number(current.liked));
      update({ ...book, likes: { ...book.likes, [c.id]: { likes, liked } } });
    }
    return <article key={c.id} id={"note-" + c.id} className={s.message} data-child={!!c.parentId}>
      <AvatarLink handle={c.authorHandle} name={c.authorName} cover={c.authorAvatar} size={c.parentId ? 24 : 32} artSize={16} />
      <div className={s.copy}>
        <div className={s.by}><strong>{c.authorName}</strong>{c.authorId === ownerId && <b>柜主</b>}<time>{c.pendingReview ? "审核中" : timeAgo(c.time)}</time></div>
        <p onClick={canReply ? () => compose(c) : undefined}>{c.replyToHandle && <span>回复 @{c.replyToHandle} </span>}<StickerText text={c.text} /></p>
        <div className={s.actions}>
          {canReply && <button type="button" onClick={() => compose(c)}>回复</button>}
          {(owner || mine) && <button type="button" disabled={busy} onClick={() => void act(() => remove(c))}>删除</button>}
          {!demo && !mine && isLoggedIn && <button type="button" onClick={() => setReport(c.id)}>举报</button>}
          <button type="button" disabled={!isLoggedIn || busy || c.pendingReview || (book.closed && !!c.communityAuthor)} aria-label={current.liked ? "取消点赞" : "点赞"}
            aria-pressed={current.liked} onClick={() => toolsOnly && !current.liked ? showUnsupported() : void act(like)}><IconHeart size={16} />{current.likes || ""}</button>
        </div>
      </div>
    </article>;
  }

  const groups = commentGroups(book?.items ?? [], ownerId, false);
  return <section className={s.book} ref={root} aria-label="藏品留言" id="lm-comments">
    <header><h3>留言{book && <small>{book.total}</small>}</h3>{demo && <small>本机演示</small>}
      {owner && book && <button type="button" disabled={busy} onClick={() => domesticEdition ? showUnsupported() : void act(toggle)}>{book.closed ? "开启留言" : "关闭留言"}</button>}
    </header>
    {failed && <button type="button" onClick={() => reload(n => n + 1)}>留言暂时无法加载，点此重试</button>}
    {!book && !failed && <small>加载中…</small>}
    {book && <>
      {book.closed ? <small>柜主已关闭新留言</small> : isLoggedIn ?
        <button type="button" className={s.prompt} onClick={() => compose(null)}>说点什么…</button> :
        domesticEdition ? <button type="button" onClick={() => showUnsupported()}>登录后留言</button> :
        <a href={"/login?returnTo=" + encodeURIComponent("/collectibles/" + book.id + "#lm-comments")}>登录后留言</a>}
      {!book.total && !book.closed && <p className={s.empty}>还没有留言</p>}
      {groups.visibleFloors.map(c => <div key={c.id}>{message(c)}{groups.childrenOf(c.id).map(message)}</div>)}
      {book.items.length < book.total && <button type="button" onClick={() => setLimit(n => n + 20)}>查看更多留言</button>}
      {composing && createPortal(<>
        <div className={s.mask} aria-hidden="true" onClick={dismiss} />
        <form className={s.panel} data-sheet={!!sheet} onSubmit={e => { e.preventDefault(); void act(send); }}>
          {picker.panel}
          <div className={s.reply}>
            <strong>{reply ? "回复 @" + reply.authorName : "写留言"}</strong>
            {reply && <span>{reply.text}</span>}
            <button type="button" aria-label="收起输入框" onClick={dismiss}><IconClose size={16} /></button>
          </div>
          <small>{internationalEdition ? "留言将在审核后公开，请勿填写私人信息。" : "公开留言可能送阿里云 AI 审核，请勿填写私人信息。"}</small>
          <div className={s.composer}>
            <textarea ref={input} rows={1} maxLength={300} aria-label="留言内容" placeholder={reply ? "写下回复…" : "说点什么…"}
              value={text} readOnly={busy} onChange={e => change(e.target.value)} />
            {picker.button}
            <button type="submit" disabled={busy || !text.trim()}>发送</button>
          </div>
        </form>
      </>, sheet ?? document.body)}
      {report && <ReportSheet open targetKind="comment" targetLabel="留言" targetId={report} postId={book.id} onClose={() => setReport("")} />}
    </>}
  </section>;
}
