import { notFound } from "next/navigation";
import { communityEntry, domesticEdition } from "@/lib/config";
import CommunityGate from "@/features/edition/CommunityGate";

export const metadata = { title: "跨站数据授权", robots: { index: false, follow: false } };

export default async function CommunityPage({ searchParams }: { searchParams: Promise<{ manage?: string }> }) {
  const manage = (await searchParams).manage === "1";

  if (manage ? !domesticEdition : !communityEntry) notFound();
  return <CommunityGate key={String(manage)} manage={manage} />;
}
