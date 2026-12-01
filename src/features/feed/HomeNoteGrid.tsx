import NoteCard from "@/components/post/NoteCard";
import WaterfallFeed from "@/components/post/WaterfallFeed";
import { SkeletonText } from "@/components/ui/States";
import type { Post } from "@/lib/types";

export default function HomeNoteGrid({ posts }: { posts?: Post[] }) {
  if (!posts) {
    return (
      <div className="lm-waterfall lm-v3-home-note-grid" aria-busy="true" aria-label="笔记加载中">
        {Array.from({ length: 6 }, (_, index) => (
          <div key={index} className="lm-note" aria-hidden>
            <div className="lm-skel lm-v3-home-note-skeleton" />
            <div className="lm-note__body">
              <div className="lm-note__title"><SkeletonText width="85%" /></div>
              <div className="lm-note__author"><SkeletonText width="50%" height={12} /></div>
            </div>
          </div>
        ))}
      </div>
    );
  }

  return (
    <WaterfallFeed className="lm-v3-home-note-grid">
      {posts.map((post, index) => <NoteCard key={post.id} post={post} eager={index < 2} />)}
    </WaterfallFeed>
  );
}
