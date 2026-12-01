import Link from "next/link";
import Cover from "@/components/ui/Cover";
import { VerifyBadge } from "@/components/ui/Badges";
import { EmptyState } from "@/components/ui/States";
import type { ModPart } from "@/lib/types";
import FollowButton from "@/features/profile/FollowButton";
import ModPartCard, { modPartCover } from "./ModPartCard";

export function PartCoverStrip({ parts }: { parts: ModPart[] }) {
  if (!parts.length) return null;
  return (
    <div className="lm-designer-reel">
      {parts.slice(0, 4).map((part) => (
        <Link key={part.id} href={`/mod-parts/${part.id}`} aria-label={part.title}>
          <Cover cover={modPartCover(part)} ratio="1-1" rounded artSize={24} />
        </Link>
      ))}
    </div>
  );
}

export default function DesignerWorks({ parts }: { parts: ModPart[] }) {
  const groups = new Map<string, ModPart>();
  for (const part of parts) {
    if (part.authorHandle && !groups.has(part.authorHandle)) {
      groups.set(part.authorHandle, part);
    }
  }
  if (!groups.size) return <EmptyState text="没有找到近期发布作品的设计师" />;

  const authors = [...groups].map(([handle, author]) => (
    <section key={handle} className="lm-designer-entry">
      <div className="lm-designer-entry__header">
        <h2>
          <Link href={`/u/${encodeURIComponent(handle)}`} className="lm-browse__person">
            <Cover cover={author.authorAvatar} height={48} artSize={20} />
            <span className="lm-col">
              <strong className="lm-ellipsis-1">{author.authorName || handle}</strong>
              <span className="lm-meta lm-ellipsis-1">@{handle}</span>
            </span>
            {author.authorOfficial ? <VerifyBadge /> : null}
          </Link>
        </h2>
        <FollowButton profileUserId={author.authorId} compact />
      </div>
    </section>
  ));
  const latest = parts.filter((part) => part.authorHandle).slice(0, 8);

  return (
    <>
      <div className="lm-designer-directory">{authors.slice(0, 3)}</div>
      {authors.length > 3 ? (
        <details className="lm-designer-directory__more">
          <summary>更多设计师</summary>
          <div className="lm-designer-directory">{authors.slice(3)}</div>
        </details>
      ) : null}
      <section className="lm-col lm-col--loose" aria-labelledby="designer-works-title">
        <h2 id="designer-works-title" className="lm-section-title">近期设计师作品</h2>
        <div className="lm-grid-2col">
          {latest.map((part) => <ModPartCard key={part.id} part={part} />)}
        </div>
      </section>
    </>
  );
}
