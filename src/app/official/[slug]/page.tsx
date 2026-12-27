/**
 * 官方账号主页（指南 07）——/official/[slug]
 *
 * 版式对齐概念图：顶栏（返回 + 标题 + 分享）→ 封面 → 机构头（深色首字头像 /
 * 名称身份 / 两列真实计数 / 简介 / 认证说明）→ 内容 tab（全部动态 / 公告 / 活动）。
 *
 * 数据诚实：机构没有头像字段就用名称首字承托；没有官网、关注者与活动类型数据
 * 就不渲染对应内容（活动 tab 给诚实空态），不放假入口。
 */
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import TopBar from "@/components/ui/TopBar";
import PageShareButton from "@/components/ui/PageShareButton";
import OrgHeader from "@/features/official/OrgHeader";
import OfficialFeed from "@/features/official/OfficialFeed";
import ClaimButton from "@/features/official/ClaimButton";
import { getAuthorPage } from "@/lib/api/posts/authorStats";
import { getOrgBySlug } from "@/lib/api";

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

  const posts = await getAuthorPage(org.id, "notes").catch(() => null);

  return (
    <>
      <TopBar title="官方主页" showBack>
        <PageShareButton title={org.name} ariaLabel="分享官方主页" labeled={false} />
      </TopBar>
      <div className="lm-page lm-official">
        <OrgHeader org={org} postCount={posts?.total} />
        <OfficialFeed key={org.id} author={org.id} posts={posts?.items ?? []} total={posts?.total ?? null} announcements={org.announcements ?? []} />
        {/* 认领是低频运营动作，按概念图收在内容之后，不打断机构头到内容区的主视线 */}
        <div className="lm-official__actions">
          <ClaimButton orgId={org.id} claimedBy={org.claimedBy} />
        </div>
      </div>
    </>
  );
}
