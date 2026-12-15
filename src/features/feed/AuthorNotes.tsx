import Link from "next/link";
import Cover from "@/components/ui/Cover";
import { IconChevronRight } from "@/components/ui/Icons";
import { otherAuthorNotes } from "@/lib/api";
import type { Post } from "@/lib/types";

export default async function AuthorNotes({ post }: { post: Post }) {
  if (!post.authorHandle) return null;
  const profile = "/u/" + encodeURIComponent(post.authorHandle);
  const notes = await otherAuthorNotes(post.authorId, post.id);
  return (
    <section className="lm-author-notes" aria-label="继续看作者">
      <div>
        <Link href={profile} className="lm-ellipsis-1">{post.authorName}的主页</Link>
        <Link href={profile + "/cabinet"}>逛展柜 <IconChevronRight size={14} /></Link>
      </div>
      {notes.map(note => (
        <Link key={note.id} href={"/posts/" + encodeURIComponent(note.id)}>
          {note.covers?.[0]?.url && <Cover cover={note.covers[0]} ratio="1-1" />}
          <span className="lm-ellipsis-2">{note.title}</span>
          <IconChevronRight size={16} />
        </Link>
      ))}
    </section>
  );
}
