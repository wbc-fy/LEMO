/**
 * 改件条目页（M0-b，路由 /mod-parts/[id]）——collectibles/[id] 同款
 * React.cache 去重（metadata 与页体各取一次只打一遍库）。hidden 行的改件游客拿不到
 * （list 规则拦，迁移 1793600000）→ 自然 notFound。
 * 店铺外链 = 全站首例 <a target="_blank">：rel="noopener noreferrer" 必带。
 * 块面体系（11-16 王睿令整齐感）：全页统一 lm-panel 白面板——英雄面板 +
 * 左效果图/右预览对称媒体块 + 左适配/右授权对称信息面板；块内三段
 * 标题栏/灰底舞台/底注，样式落点 media.css 的 lm-moddetail 族。
 */
import Link from "next/link";
import { cache } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import TopBar from "@/components/ui/TopBar";
import AvatarLink from "@/components/ui/AvatarLink";
import { LicenseBadge, VerifyBadge } from "@/components/ui/Badges";
import { ModPartDownload, ModPartShops } from "@/features/modparts/ModPartActions";
import ModPartPhotos from "@/features/modparts/ModPartPhotos";
import ModPartViewer from "@/features/modparts/ModPartViewer";
import { modPartCover } from "@/features/modparts/ModPartCard";
import { PARTS } from "@/features/build/filter";
import { getModPartPublic, getKits, listShopsByOwner, getModPartInstances } from "@/lib/api";
import { featureFlags, modPartLicenseMeta } from "@/lib/config";

// B3：详情按需取单行全量 + 本行关联（旧版拉全目录找一行退役）；
// cache 去重保 metadata 与页体各取一次只打一遍库
const loadPart = cache(async (id: string) => getModPartPublic(id));

interface Props {
  params: Promise<{ id: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const part = await loadPart(id);
  if (!part) return { title: "改件不存在" };
  return { title: `${part.title} · 改件索引`, description: part.intro ?? undefined };
}

export default async function ModPartDetailPage({ params }: Props) {
  const { id } = await params;
  if (!featureFlags.modPartsIndex) notFound();
  const part = await loadPart(id);
  if (!part) notFound();
  const [kits, authorShops, instances] = await Promise.all([
    getKits(),
    listShopsByOwner(part.authorId).then((ss) => ss.filter((x) => x.status !== "disabled")),
    getModPartInstances(part.id),
  ]);

  const matchedKits = kits.filter((k) => part.kitIds.includes(k.id));
  const license = modPartLicenseMeta[part.license];
  // 适配小标签：自填文本优先（11-16 王睿令），空才回落旧链接表拼名；最多 6 枚防英雄区爆行
  const fitTags = (part.fitText ? part.fitText.split(/[,，、;；]+/) : matchedKits.map((k) => k.name))
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 6);

  return (
    <>
      <TopBar title="改件详情" showBack backHref="/build" />
      <div className="lm-page lm-col lm-moddetail">
        <header className="lm-panel lm-moddetail__hero">
          {/* 设计师身份重点展示（11-16 王睿令）：头像+名称置顶，标题与标签跟随 */}
          <div className="lm-row lm-moddetail__author">
            <AvatarLink handle={part.authorHandle} name={part.authorName} cover={part.authorAvatar} size={40} artSize={20} />
            <span className="lm-moddetail__author-name">
              {part.authorName || "设计师"}
              {part.authorOfficial ? <VerifyBadge /> : null}
            </span>
          </div>
          <h1 className="lm-moddetail__title">{part.title}</h1>
          <div className="lm-row lm-moddetail__hero-meta">
            <LicenseBadge license={part.license} />
            {part.category ? (
              <Link href={`/build?cat=${encodeURIComponent(part.category)}&lib=${encodeURIComponent(PARTS)}`} className="lm-chip">
                分类：{part.category}
              </Link>
            ) : null}
            {fitTags.map((t) => (
              <span key={t} className="lm-tag">{t}</span>
            ))}
          </div>
        </header>

        {/* PC ≥960 左效果图右 3D 预览、等宽等高 16:9、图片全貌（王睿 11-16 令）；移动堆叠 */}
        <div className="lm-moddetail__media">
          <section className="lm-panel lm-moddetail__block">
            <div className="lm-moddetail__head">
              <h2 className="lm-section-title">效果图</h2>
              <span className="lm-meta">
                {part.effectPhotos.length > 0 ? `${part.effectPhotos.length} 张` : "占位封面"}
              </span>
            </div>
            <div className="lm-moddetail__stage">
              <ModPartPhotos photos={part.effectPhotos} cover={modPartCover(part)} />
            </div>
            <p className="lm-moddetail__foot">
              {part.effectPhotos.length > 0
                ? "点击图片可查看原图（双击缩放）"
                : "设计师未上传效果图，当前为占位封面。"}
            </p>
          </section>

          {part.glbKey ? (
            <section className="lm-panel lm-moddetail__block">
              <div className="lm-moddetail__head">
                <h2 className="lm-section-title">在线预览</h2>
              </div>
              <ModPartViewer key={part.id} partId={part.id} placement={part.placement} body={part.displayBody} poster={part.effectPhotos[0]?.url} />
            </section>
          ) : null}
        </div>

        {/* 信息区：桌面双栏对称面板（左=适配/实例，右=授权/去哪买），移动堆叠 */}
        <div className="lm-moddetail__info">
          <section className="lm-panel lm-moddetail__panel">
            {/* 左卡=简介（11-16 王睿令：适配机体卡片换简介，给足位置；适配退为英雄区小标签） */}
            <div className="lm-moddetail__head">
              <h2 className="lm-section-title">简介</h2>
            </div>
            <div className="lm-moddetail__body lm-moddetail__body--intro">
              {part.intro ? (
                <p className="lm-moddetail__intro">{part.intro}</p>
              ) : (
                <p className="lm-meta">设计师还没写简介。</p>
              )}
            </div>

            {instances.length > 0 ? (
              <>
                <div className="lm-moddetail__head">
                  <h2 className="lm-section-title">玩家装机实例</h2>
                </div>
                <div>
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
                <div className="lm-moddetail__body">
                  <p className="lm-moddetail__note">
                    来自玩家公开展柜的「用过这件改件」标签；标签由玩家自己挂，平台不核验实物。
                  </p>
                </div>
              </>
            ) : null}
          </section>

          <section className="lm-panel lm-moddetail__panel">
            <div className="lm-moddetail__head">
              <h2 className="lm-section-title">授权档</h2>
            </div>
            <div className="lm-moddetail__body">
              <p>
                <LicenseBadge license={part.license} /> {license.desc}
              </p>
              <ModPartDownload partId={part.id} license={part.license} processedKey={part.processedKey} />
              <p className="lm-moddetail__note">
                只要模型能被在线看到，完整几何就已送达访客浏览器；"不开放下载"意味着没有下载按钮，不意味着对方拿不到。精度即授权，由设计师自行取舍。
              </p>
            </div>

            {authorShops.length > 0 ? (
              <>
                <div className="lm-moddetail__head">
                  <h2 className="lm-section-title">去哪买</h2>
                </div>
                <ModPartShops partId={part.id} shops={authorShops} />
              </>
            ) : null}
          </section>
        </div>
      </div>
    </>
  );
}
