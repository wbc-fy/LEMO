"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import Sheet from "@/components/ui/Sheet";
import type { ManagedPost } from "@/lib/api/posts";
import { readPending } from "@/lib/edition/publications";

type Note = Awaited<ReturnType<typeof readPending>>;
type Props = { post: ManagedPost };

function Photo({ note, slot }: { note: Note; slot: number }) {
  const [src, setSrc] = useState<string>();
  useEffect(() => {
    let live = true;
    void note.image(slot).then(url => { if (live) setSrc(url); }, () => { if (live) setSrc(""); });
    return () => { live = false; };
  }, [note, slot]);
  return src ? (
    <Image unoptimized src={src} alt={"待审图片 " + (slot + 1)} width={640} height={640}
      style={{ width: "100%", height: "auto", maxHeight: "45vh", objectFit: "contain" }} />
  ) : <p role="status">{src === undefined ? "正在读取图片…" : "暂时无法预览这张图片"}</p>;
}

function Contents({ post: { authorId, id, updatedAt } }: Props) {
  const [note, setNote] = useState<Note | null>();
  const [slot, setSlot] = useState(0);
  useEffect(() => {
    let live = true;
    void readPending(authorId, id, Date.parse(updatedAt)).then(value => {
      if (live) { setSlot(value.first); setNote(value); }
    }, () => { if (live) setNote(null); });
    return () => { live = false; };
  }, [authorId, id, updatedAt]);
  if (!note) return <p role="status">{note === null ? "暂时无法查看，请刷新列表" : "正在读取稿件…"}</p>;
  return <>
    <h2>{note.title}</h2>
    {note.count > 0 && <>
      <Photo key={slot} note={note} slot={slot} />
      <div className="lm-publish__draft-actions">
        <button type="button" className="lm-btn lm-btn--soft" disabled={!slot} onClick={() => setSlot(slot - 1)}>上一张</button>
        <span aria-live="polite">{slot + 1} / {note.count}{slot === note.first ? " · 封面" : ""}</span>
        <button type="button" className="lm-btn lm-btn--soft" disabled={slot + 1 >= note.count} onClick={() => setSlot(slot + 1)}>下一张</button>
      </div>
    </>}
    <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{note.text}</p>
  </>;
}

export function PublicationPreview({ post }: Props) {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className="lm-btn lm-btn--soft" onClick={() => setOpen(true)}>预览</button>
    <Sheet open={open} onClose={() => setOpen(false)} title="待审笔记预览">
      {open && <Contents key={[post.authorId, post.id, post.updatedAt].join("/")} post={post} />}
    </Sheet>
  </>;
}
