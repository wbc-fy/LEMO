/**
 * 官方账号主页（路由 /official/[slug]）
 * 规范 §05.3：官方主页、品牌介绍、新品发布、作品展示与公开互动；
 * 身份经核验后再授予认证；无需创建交易系统。
 */
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import TopBar from "@/components/ui/TopBar";
import SectionHeader from "@/components/ui/SectionHeader";
import { IconFileText, IconMegaphone } from "@/components/ui/Icons";
import { EmptyState } from "@/components/ui/States";
import OrgHeader from "@/features/official/OrgHeader";
import ClaimButton from "@/features/official/ClaimButton";
import PostItem from "@/features/feed/PostItem";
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
        <OrgHeader org={org} />
        <div className="lm-row" style={{ gap: 8, alignItems: "center" }}>
          <ClaimButton orgId={org.id} claimedBy={org.claimedBy} />
        </div>

        {/* 新品发布 / 公告 */}
        <section>
          <SectionHeader title="新品与公告" />
          {org.announcements?.length ? (
            <div className="lm-panel">
              {org.announcements.map((a, i) => (
                <div key={i}>
                  {i > 0 ? <div className="lm-panel__divider" /> : null}
                  <div className="lm-row--between" style={{ padding: "12px" }}>
                    <span className="lm-ellipsis-1" style={{ fontSize: 14 }}>
                      <IconMegaphone size={15} style={{ verticalAlign: "-2.5px", marginRight: 6, color: "var(--lemo-text-secondary)" }} />
                      {a.title}
                    </span>
                    <span className="lm-meta" style={{ flex: "none" }}>{a.date}</span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState icon={<IconMegaphone size={40} strokeWidth={1.5} />} text="暂无公告" />
          )}
        </section>

        {/* 作品与内容展示（广告帖自动带标识） */}
        <section>
          <SectionHeader title="发布的内容" />
          {posts.length ? (
            <div className="lm-col" style={{ gap: 12 }}>
              {posts.map((p) => (
                <PostItem key={p.id} post={p} />
              ))}
            </div>
          ) : (
            <EmptyState icon={<IconFileText size={40} strokeWidth={1.5} />} text="该账号还没有发布内容" />
          )}
        </section>
      </div>
    </>
  );
}
