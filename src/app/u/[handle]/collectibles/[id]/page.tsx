/**
 * 公开展品页（路由 /u/[handle]/collectibles/[id]）——批次14 展品分享链接的落点。
 *
 * 骨架照 collections/[id] 先例：纯 RSC、`handle → user → (ownerId && legacyId) 双条件取行`、
 * 查无 notFound()。数据面走 getPublicOwnedModel（只讲服务器事实，不并本机副本、不垫
 * om1-om11 演示种子），与展柜里分享按钮的 isOwnedModelOnServer 探测是同一个读取口，
 * 「探到能分享」与「打开能渲染」两侧判定不会漂移。
 *
 * ⚠️ 公开面字段口径（刻意收窄，别顺手加）：只放展柜卡片本来就对外可见的内容——
 * 封面 / 名称 / 品牌 / 盒数 / 状态 / 入柜时间。`note`（备注）、`buildLog`（制作日志）、
 * `price`（入手价）不上公开页：三者此前只在**本人模式**的详情抽屉里出现过，分享页加上
 * 它们等于悄悄扩大隐私面。数据行本身公开读（owned_models 的 list/view 规则 = ""，
 * 迁移 1792343522 头注原话），要放开只是这一页加几行的事，不需要动权限。
 */
import type { Metadata } from "next";
import { cache } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import TopBar from "@/components/ui/TopBar";
import AvatarLink from "@/components/ui/AvatarLink";
import Cover from "@/components/ui/Cover";
import { StatusBadge } from "@/components/ui/Badges";
import { IconChevronRight } from "@/components/ui/Icons";
import PublicModelGallery from "@/features/cabinet/PublicModelGallery";
import { modPartCover } from "@/features/modparts/ModPartCard";
import ProfileShare from "@/features/profile/ProfileShare";
import { getPublicOwnedModel, getUserByHandle } from "@/lib/api";
import { listModTagsByLegacy } from "@/lib/api/cabinet";
import { listModPartsPage } from "@/lib/api/modparts";
import { cabinetStatusMeta, featureFlags } from "@/lib/config";

interface Props {
  params: Promise<{ handle: string; id: string }>;
}

/**
 * generateMetadata 与页面体各要取一次，直调会打两遍库（2×user + 2×row）。
 * React cache() 按参数在单次请求内去重——两个消费方共用同一份结果。
 */
const loadItem = cache(async (handle: string, id: string) => {
  const user = await getUserByHandle(handle);
  if (!user) return { user: null as null, model: undefined };
  return { user, model: await getPublicOwnedModel(user.id, id) };
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { handle, id } = await params;
  const { user, model } = await loadItem(handle, id);
  if (!user || !model) return { title: "展品" };
  return {
    title: `${model.modelName} · ${user.name} 的展品`,
    description: `${user.name} 在乐模 LEMO 展出的实体藏品${model.brand ? `（${model.brand}）` : ""}`,
  };
}

export default async function CollectiblePage({ params }: Props) {
  const { handle, id } = await params;
  const { user, model } = await loadItem(handle, id);
  if (!user || !model) notFound();
  const tags = featureFlags.modPartsIndex ? await listModTagsByLegacy(model.id) : [];
  const partIds = [...new Set(tags.map((tag) => tag.modPartId).filter(Boolean))];
  const parts = partIds.length
    ? await listModPartsPage({ partIds, perPage: 100, strict: true }).then((page) => page.parts).catch(() => [])
    : [];
  const publicParts = new Map(parts.map((part) => [part.id, part]));
  const visibleTags = tags.filter((tag) => publicParts.has(tag.modPartId) || tag.note.trim());

  return (
    <>
      <TopBar title="藏品详情" showBack backHref={`/u/${handle}/cabinet`}>
        <ProfileShare label="分享藏品" />
      </TopBar>
      <article className="lm-page lm-page--collectible lm-v31-detail">
        <div className="lm-v31-profile-person">
          <AvatarLink handle={user.handle} name={user.name} cover={user.avatar} size={48} artSize={22} />
          <div className="lm-v31-profile-person__text">
            <Link href={`/u/${user.handle}`} className="lm-v31-author-name">{user.name}</Link>
            <p className="lm-meta">实体收藏 · {cabinetStatusMeta[model.status].label}</p>
          </div>
        </div>
        <PublicModelGallery name={model.modelName} cover={model.cover} photos={model.photos} />
        <header className="lm-col">
          <h1 className="lm-title">{model.modelName}</h1>
          <div className="lm-v31-detail__tags">
            <StatusBadge status={model.status} />
            {model.brand ? <span className="lm-badge lm-badge--neutral">{model.brand}</span> : null}
            <span className="lm-badge lm-badge--neutral">实体收藏</span>
          </div>
        </header>
        {visibleTags.length ? (
          <section aria-labelledby="collectible-parts-heading">
            <h2 id="collectible-parts-heading" className="lm-section-title">使用的改件</h2>
            {visibleTags.map((tag) => {
              const part = publicParts.get(tag.modPartId);
              if (!part) return <p key={tag.id} className="lm-v31-notice">{tag.note}</p>;
              return (
                <Link key={tag.id} href={`/mod-parts/${encodeURIComponent(part.id)}`} className="lm-v31-row lm-v31-row__lead">
                  <span className="lm-v31-row-cover"><Cover cover={modPartCover(part)} ratio="1-1" artSize={24} /></span>
                  <span className="lm-v31-row-details">
                    <b>{part.title}</b>
                    <span className="lm-meta">{part.authorName ? `${part.authorName} · ` : ""}查看作品</span>
                    {tag.note.trim() ? <span className="lm-meta">{tag.note}</span> : null}
                  </span>
                  <IconChevronRight size={16} aria-hidden />
                </Link>
              );
            })}
          </section>
        ) : null}
        <Link href={`/u/${handle}/cabinet`} className="lm-btn lm-btn--secondary lm-v31-pill">查看 TA 的展柜</Link>
      </article>
    </>
  );
}
