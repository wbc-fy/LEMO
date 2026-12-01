import type { Metadata } from "next";
import { notFound } from "next/navigation";
import TopBar from "@/components/ui/TopBar";
import OrgHeader from "@/features/official/OrgHeader";
import ClaimButton from "@/features/official/ClaimButton";
import OrgActivity from "@/features/official/OrgActivity";
import { getOrgBySlug, getPostsByAuthor } from "@/lib/api";

interface Props {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const org = await getOrgBySlug(slug);
  return { title: org ? `${org.name} · 官方主页` : "官方主页" };
}

export default async function OfficialPage({ params }: Props) {
  const { slug } = await params;
  const org = await getOrgBySlug(slug);
  if (!org) notFound();
  const posts = await getPostsByAuthor(org.id);

  return (
    <>
      <TopBar title="官方主页" showBack />
      <div className="lm-page lm-task lm-v31-official">
        <OrgHeader org={org} />
        <ClaimButton orgId={org.id} claimedBy={org.claimedBy} />
        <OrgActivity announcements={org.announcements ?? []} posts={posts} />
      </div>
    </>
  );
}
