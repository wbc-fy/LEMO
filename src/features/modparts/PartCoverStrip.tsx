import Link from "next/link";
import Cover from "@/components/ui/Cover";
import type { ModPart } from "@/lib/types";
import { modPartCover } from "./ModPartCard";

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
