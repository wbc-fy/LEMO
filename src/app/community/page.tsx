import { notFound } from "next/navigation";
import { communityEntry, domesticEdition, internationalEdition } from "@/lib/config";
import TopBar from "@/components/ui/TopBar";
import Forum from "@/features/edition/Forum";
import CommunityGate from "@/features/edition/CommunityGate";

export const metadata = { title: internationalEdition ? "论坛" : "跨站数据授权", robots: { index: false, follow: false } };

export default async function CommunityPage({ searchParams }: { searchParams: Promise<{ manage?: string }> }) {
  const manage = (await searchParams).manage === "1";
  if (internationalEdition && !manage) return <>
    <TopBar title="论坛" showBack backHref="/me/settings" />
    <div className="lm-page"><Forum /></div>
  </>;
  if (manage ? !domesticEdition : !communityEntry) notFound();
  return <CommunityGate key={String(manage)} manage={manage} />;
}
