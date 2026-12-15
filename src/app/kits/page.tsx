import { localKitPreviews } from "./previews";
import { Library } from "@/features/kits/Library";

export const metadata = { title: "模型资料库" };

export default async function KitsPage({ searchParams }: { searchParams: Promise<{ request?: string }> }) {
  const { request } = await searchParams;
  return <Library previews={await localKitPreviews()} request={typeof request === "string" ? request.slice(0,80) : undefined} />;
}
