/**
 * 改件条目页（M0-b，路由 /mod-parts/[id]）——collectibles/[id] 同款
 * React.cache 去重（metadata 与页体各取一次只打一遍库）+ official/[slug]
 * 同款分节（SectionHeader + 面板行）。hidden 行的改件游客拿不到
 * （list 规则拦，迁移 1793600000）→ 自然 notFound。
 * 店铺外链 = 全站首例 <a target="_blank">：rel="noopener noreferrer" 必带。
 */
import Link from "next/link";
import { cache } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import SectionHeader from "@/components/ui/SectionHeader";
import TopBar from "@/components/ui/TopBar";
import { LicenseBadge, VerifyBadge } from "@/components/ui/Badges";
import { ModPartDownload, ModPartShops } from "@/features/modparts/ModPartActions";
import ModPartPhotos from "@/features/modparts/ModPartPhotos";
import ModPartViewer from "@/features/modparts/ModPartViewer";
import { modPartCover } from "@/features/modparts/ModPartCard";
import { PARTS } from "@/features/build/filter";
import { getModPartCatalog, getModPartInstances } from "@/lib/api";
import { featureFlags, modPartLicenseMeta } from "@/lib/config";

const loadCatalog = cache(async () => getModPartCatalog());

interface Props {
  params: Promise<{ id: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const { parts } = await loadCatalog();
  const part = parts.find((p) => p.id === id);
  if (!part) return { title: "改件不存在" };
  return { title: `${part.title} · 改件索引`, description: part.intro ?? undefined };
}

export default async function ModPartDetailPage({ params }: Props) {
  const { id } = await params;
  if (!featureFlags.modPartsIndex) notFound();
  const { parts, kits, shops } = await loadCatalog();
  const part = parts.find((p) => p.id === id);
  if (!part) notFound();
  const instances = await getModPartInstances(part.id);

  const matchedKits = kits.filter((k) => part.kitIds.includes(k.id));
  const authorShops = shops.filter((s) => s.ownerId === part.authorId);
  const license = modPartLicenseMeta[part.license];

  return (
    <>
      <TopBar title="改件详情" showBack backHref="/build" />
      <div className="lm-page lm-col" style={{ gap: 20 }}>
        <ModPartPhotos photos={part.effectPhotos} cover={modPartCover(part)} />

        {part.glbKey ? (
          <section>
            <SectionHeader title="在线预览" />
            <ModPartViewer partId={part.id} placement={part.placement} body={part.displayBody} />
          </section>
        ) : null}

        <header>
          <h1 style={{ fontSize: "var(--lemo-fs-title)", fontWeight: 800, margin: 0 }}>{part.title}</h1>
          <div className="lm-row" style={{ gap: 8, marginTop: 8 }}>
            <LicenseBadge license={part.license} />
            {part.category ? (
              <Link href={`/build?cat=${encodeURIComponent(part.category)}&lib=${encodeURIComponent(PARTS)}`} className="lm-chip">
                分类：{part.category}
              </Link>
            ) : null}
            {part.authorHandle ? (
              <Link href={`/u/${part.authorHandle}`} className="lm-meta">
                {part.authorName || "设计师"}
                {part.authorOfficial ? <VerifyBadge /> : null}
              </Link>
            ) : (
              <span className="lm-meta">{part.authorName || "设计师"}</span>
            )}
          </div>
        </header>

        {part.intro ? <p style={{ margin: 0 }}>{part.intro}</p> : null}

        <section>
          <SectionHeader title="适配机体" />
          {matchedKits.length === 0 ? (
            <p className="lm-meta">设计师未标注适配机体。</p>
          ) : (
            <div className="lm-row" style={{ gap: 8, flexWrap: "wrap" }}>
              {matchedKits.map((k) => (
                /* 机体不再是改件的分类轴（11-03 定稿：改件按品类分），此处退回纯信息展示 */
                <span key={k.id} className="lm-chip">
                  {k.name}
                  {k.grade ? ` · ${k.grade}` : ""}
                </span>
              ))}
            </div>
          )}
        </section>

        {authorShops.length > 0 ? (
          <section>
            <SectionHeader title="去哪买" />
            <ModPartShops partId={part.id} shops={authorShops} />
          </section>
        ) : null}

        {instances.length > 0 ? (
          <section>
            <SectionHeader title="玩家装机实例" />
            <div className="lm-panel">
              {instances.map((ins, i) => (
                <div key={ins.id}>
                  {i > 0 ? <div className="lm-panel__divider" /> : null}
                  {ins.ownerHandle ? (
                    <Link href={`/u/${ins.ownerHandle}`} className="lm-list-item lm-row--between" aria-label={`查看玩家展柜：${ins.ownerName || ins.ownerHandle}`}>
                      <span className="lm-ellipsis-1">{ins.name}</span>
                      <span className="lm-meta lm-ellipsis-1">{ins.ownerName || ins.ownerHandle} 的展柜</span>
                    </Link>
                  ) : (
                    <div className="lm-list-item lm-row--between">
                      <span className="lm-ellipsis-1">{ins.name}</span>
                      <span className="lm-meta">玩家展柜</span>
                    </div>
                  )}
                </div>
              ))}
            </div>
            <p className="lm-meta" style={{ marginTop: 8 }}>
              来自玩家公开展柜的「用过这件改件」标签；标签由玩家自己挂，平台不核验实物。
            </p>
          </section>
        ) : null}

        <section>
          <SectionHeader title="授权档" />
          <p style={{ margin: 0 }}>
            <LicenseBadge license={part.license} /> {license.desc}
          </p>
          <ModPartDownload partId={part.id} license={part.license} processedKey={part.processedKey} />
          <p className="lm-meta" style={{ marginTop: 8 }}>
            只要模型能被在线看到，完整几何就已送达访客浏览器；"不开放下载"意味着没有下载按钮，不意味着对方拿不到。精度即授权，由设计师自行取舍。
          </p>
        </section>
      </div>
    </>
  );
}
