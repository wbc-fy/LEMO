import Link from "next/link";
import Cover from "@/components/ui/Cover";
import { VerifyBadge } from "@/components/ui/Badges";
import { EmptyState } from "@/components/ui/States";
import type { ModPart } from "@/lib/types";
import ModPartCard from "./ModPartCard";

export default function DesignerWorks({ parts }: { parts: ModPart[] }) {
  const groups = new Map<string, ModPart[]>();
  for (const part of parts) {
    if (!part.authorHandle) continue;
    const group = groups.get(part.authorHandle) ?? [];
    if (group.length < 3) groups.set(part.authorHandle, [...group, part]);
  }
  if (!groups.size) return <EmptyState text="没有找到近期发布作品的设计师" />;

  return (
    <div className="lm-col lm-col--loose">
      {[...groups].map(([handle, works]) => {
        const author = works[0];
        return (
          <section key={handle} className="lm-browse__section">
            <h2>
              <Link href={`/u/${encodeURIComponent(handle)}`} className="lm-browse__person">
                {author.authorAvatar ? <Cover cover={author.authorAvatar} height={44} artSize={20} /> : null}
                <span className="lm-ellipsis-1">{author.authorName || handle}</span>
                {author.authorOfficial ? <VerifyBadge /> : null}
              </Link>
            </h2>
            <div className="lm-grid-2col">
              {works.map((part) => <ModPartCard key={part.id} part={part} />)}
            </div>
          </section>
        );
      })}
    </div>
  );
}
