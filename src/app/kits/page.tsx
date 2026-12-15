import { preload } from "react-dom";
import { firstCovers } from "@/lib/listCover";
import { kitCovers } from "./previews";
import { Library } from "@/features/kits/Library";

export const metadata = { title: "模型资料库" };

export default async function KitsPage({ searchParams }: { searchParams: Promise<{ request?: string }> }) {
  const { request } = await searchParams;
  if (request === undefined) {
    for (const href of firstCovers(await kitCovers())) preload(href, { as:"image", fetchPriority:"high" });
  }
  return <Library request={typeof request === "string" ? request.slice(0,80) : undefined} />;
}
