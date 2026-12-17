import { preload } from "react-dom";
import { KitCoverProvider } from "@/features/kits/KitCovers";
import { coverSubset } from "@/lib/coverBatch";
import { firstCovers, initialIds } from "@/lib/listCover";
import { kitCovers } from "./previews";
import { Library } from "@/features/kits/Library";

export default async function KitsPage({ searchParams }: { searchParams: Promise<{ request?: string }> }) {
  const { request } = await searchParams;
  const covers = request === undefined ? await kitCovers() : {};
  if (request === undefined) {
    for (const href of firstCovers(covers)) preload(href, { as:"image", fetchPriority:"high" });
  }
  return <KitCoverProvider covers={coverSubset(covers,initialIds(covers))}><Library request={typeof request === "string" ? request.slice(0,80) : undefined} /></KitCoverProvider>;
}
