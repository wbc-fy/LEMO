import NoteCard from "@/components/post/NoteCard";
import WaterfallFeed from "@/components/post/WaterfallFeed";
import { SkeletonText } from "@/components/ui/States";
import type { Post } from "@/lib/types";

/**
 * 首页/关注流的双列笔记网格（骨架 + 卡片）。
 * 只用现有 .lm-waterfall / .lm-note 骨架类：本步不引入新样式层（V3.1 换皮已按用户取舍整体弃用）。
 */
export default function HomeNoteGrid({ posts }: { posts?: Post[] }) {
  if (!posts) {
    return (
      <div className="lm-waterfall" aria-busy="true" aria-label="笔记加载中">
        {Array.from({ length: 6 }, (_, index) => (
          <div key={index} className="lm-note" aria-hidden>
            <div className="lm-skel lm-note__cover" style={{ aspectRatio: "4 / 5" }} />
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
    <WaterfallFeed>
      {posts.map((post, index) => <NoteCard key={post.id} post={post} eager={index < 2} />)}
    </WaterfallFeed>
  );
}
