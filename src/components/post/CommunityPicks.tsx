import { IconPuzzle } from "@/components/ui/Icons";
import Link from "next/link";
import { communityLinks, communityPostId, originalLink, type CommunityLink } from "@/lib/communityLinks";
import styles from "./communityPicks.module.css";

// 复用站内无图笔记的封面、摘要和作者行。整理稿没有站内用户 ID 和互动计数。
export default function CommunityPicks({ section }: { section: CommunityLink["section"] }) {
  return communityLinks.filter(item=>item.section===section && originalLink(item)).map(item=>(
    <Link key={item.id} href={"/posts/"+communityPostId(item)} prefetch={false}
      className={section === "parts" ? styles.card + " lm-part-source" : styles.card} aria-label={"查看笔记："+item.title+"，"+item.credit}>
      <div className="lm-note-paper" aria-hidden>
        {section === "parts" && <IconPuzzle size={72} strokeWidth={1.3} />}
        <small>{section==="learn" ? "制作教程" : "改件分享"}</small>
        <strong>{item.title}</strong>
      </div>
      <div className="lm-note__body">
        <div className="lm-note__title lm-ellipsis-2">{item.summary}</div>
        <div className="lm-note__author">
          <span className="lm-note__name lm-ellipsis-1">{item.credit}</span>
          <span className="lm-meta">{item.platform}</span>
        </div>
      </div>
    </Link>
  ));
}
