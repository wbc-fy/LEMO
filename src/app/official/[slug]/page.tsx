/**
 * 官方账号主页（指南 07）——/official/[slug]
 *
 * 结构：机构头（封面/头像位/名称/身份/认证说明 + 真实计数）→ Claim 入口 →
 * 内容 tab（全部动态 / 公告）。动态复用首页 PostItem；广告帖自动带标识。
 *
 * 数据诚实：机构没有头像字段就不伪造图片（用类型图形承托）；没有官网页、
 * 关注者与活动类型数据就不渲染对应控件——宁可少，不做空壳入口。
 */
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import TopBar from "@/components/ui/TopBar";
import OrgHeader from "@/features/official/OrgHeader";
import OfficialFeed from "@/features/official/OfficialFeed";
import ClaimButton from "@/features/official/ClaimButton";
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
      <div className="lm-page lm-col" style={{ gap: 20 }}>
        <OrgHeader org={org} postCount={posts.length} />
        <div className="lm-row" style={{ gap: 8, alignItems: "center" }}>
          <ClaimButton orgId={org.id} claimedBy={org.claimedBy} />
        </div>
        <OfficialFeed posts={posts} announcements={org.announcements ?? []} />
      </div>
    </>
  );
}
