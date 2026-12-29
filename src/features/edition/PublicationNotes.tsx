"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import Image from "next/image";
import Link from "next/link";
import Button from "@/components/ui/Button";
import SearchInput from "@/components/ui/SearchInput";
import TopBar from "@/components/ui/TopBar";
import { EmptyState } from "@/components/ui/States";
import NoteBody from "@/components/post/NoteBody";
import ThreadSection from "@/features/feed/ThreadSection";
import { usePublicationContent } from "@/lib/edition/publication-content";
import { observePublications, publicationTransport, publicationVersion } from "@/lib/edition/session";

export function PublicationNotes({ active }: { active: boolean }) {
  const [input, setInput] = useState("");
  const [keyword, setKeyword] = useState("");
  const [page, setPage] = useState(1);
  const result = usePublicationContent(active && keyword ? { kind: "search", keyword, page, perPage: 10 } : null);
  const data = result.phase === "ready" && result.data.kind === "search" ? result.data : null;
  function search(value: string) {
    setKeyword(value.trim());
    setPage(1);
  }
  return <section className="lm-col lm-col--loose" aria-label="搜索公开笔记">
    <div className="lm-row">
      <SearchInput value={input} ariaLabel="笔记关键词" placeholder="搜索公开笔记"
        onChange={value => { setInput(value); if (!value.trim()) search(""); }} onSubmit={search} />
      <Button variant="soft" disabled={!input.trim()} onClick={() => search(input)}>搜索</Button>
    </div>
    {result.phase === "loading" && <p role="status">正在搜索笔记…</p>}
    {result.phase === "unavailable" && <p role="alert">暂时无法读取笔记</p>}
    {data && !data.items.length && <EmptyState text="未找到相关笔记" />}
    {data?.items.map(note => <Link key={note.id} prefetch={false} href={"/posts/" + note.id}
      className="lm-card lm-col">
      <h2 className="lm-section-title">{note.title}</h2>
      <p className="lm-meta">{Array.from(note.excerpt).slice(0, 90).join("")}</p>
    </Link>)}
    {data && (page > 1 || data.totalPages > 1) && <div className="lm-row--between">
      <Button variant="soft" disabled={page === 1} onClick={() => setPage(page - 1)}>上一页</Button>
      <span className="lm-meta">第 {page} 页</span>
      <Button variant="soft" disabled={page >= data.totalPages} onClick={() => setPage(page + 1)}>下一页</Button>
    </div>}
  </section>;
}

export function PublicationDetail({ id }: { id: string }) {
  const revision = useSyncExternalStore(observePublications, publicationVersion, () => 0);
  return <>
    <TopBar title="笔记详情" showBack backHref="/community" />
    <div className="lm-page lm-page--thread"><Note key={revision} id={id} /></div>
  </>;
}

function Note({ id }: { id: string }) {
  const [slot, setSlot] = useState<number>();
  const result = usePublicationContent({ kind: "detail", id, slot });
  const data = result.phase === "ready" && result.data.kind === "detail" ? result.data : null;
  useEffect(() => {
    // 通知链接打开时浏览器的首次锚点定位早于异步授权。只在首次加载定位，不打断翻图。
    if (data && slot === undefined && window.location.hash === "#lm-comments")
      document.getElementById("lm-comments")?.scrollIntoView({ block: "start" });
  }, [data, slot]);
  if (result.phase === "unavailable") return <EmptyState text="笔记不存在或已不可见" />;
  const loading = <p role="status">正在读取笔记…</p>;
  if (!data && slot === undefined) return loading;
  // 翻图只替换当前正文，不卸载评论输入框。授权失败时连同讨论一起移除。
  const content = data ? <article className="lm-note-view">
    <div className="lm-note-view__main">
      <h1 className="lm-note-view__title">{data.item.title}</h1>
      {data.src && data.slot !== null && <Photo src={data.src} current={data.slot} count={data.images} select={setSlot} />}
      <NoteBody text={data.item.excerpt} tags={data.item.tags} preview />
    </div>
  </article> : loading;
  return publicationTransport()?.discussion ? <ThreadSection postId={id}>{content}</ThreadSection> : content;
}

function Photo({ src, current, count, select }: {
  src: string; current: number; count: number; select: (index: number) => void;
}) {
  return <>
    <Image unoptimized src={src} alt={"笔记图片 " + (current + 1)} width={640} height={640}
      style={{ width: "100%", height: "auto", objectFit: "contain" }} />
    {count > 1 && <div className="lm-row--between">
      <Button variant="soft" disabled={!current} onClick={() => select(current - 1)}>上一张</Button>
      <span className="lm-meta">{current + 1} / {count}</span>
      <Button variant="soft" disabled={current + 1 >= count} onClick={() => select(current + 1)}>下一张</Button>
    </div>}
  </>;
}
