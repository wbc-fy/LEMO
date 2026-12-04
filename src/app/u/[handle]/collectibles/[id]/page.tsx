/**
 * 公开展品页（指南 11）——/u/[handle]/collectibles/[id]
 *
 * 结构（按指南 11）：作者行 → 实物图集 → 型号与完成状态 → 制作说明 →
 * 使用的改件 → 页尾回展柜；本人可见「编辑这件藏品」。
 *
 * 隐私口径：`price`（入手价）、`note`（备注）、`buildLog`（制作日志）由
 * cabinetprivacy 钩子按身份过滤，公开页拿到的是匿名可见响应，**不会出现**；
 * 本页只展示愿意公开的 `craftNote`（指南 11 新增的公开制作说明）。
 *
 * 读取口仍是 getPublicOwnedModel（与展柜分享按钮的 isOwnedModelOnServer 同一口径），
 * 查无 notFound；不垫 mock 种子、不并本机副本——访客看到的就是服务器事实。
 */
import type { Metadata } from "next";
import { cache } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import TopBar from "@/components/ui/TopBar";
import AvatarLink from "@/components/ui/AvatarLink";
import Cover from "@/components/ui/Cover";
import PageShareButton from "@/components/ui/PageShareButton";
import SectionHeader from "@/components/ui/SectionHeader";
import { StatusBadge } from "@/components/ui/Badges";
import CollectibleOwnerEdit from "@/features/cabinet/CollectibleOwnerEdit";
import {
  getPublishedModPartsByIds,
  getPublicOwnedModel,
  getUserByHandle,
  listModTagsByLegacy,
} from "@/lib/api";
import { formatDate } from "@/lib/utils";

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

  /* 使用的改件：关系表读取 + 只取仍在公开的改件；已下架的只留自由文本，
     不让关联区出现死链（指南 11 异常与边界） */
  const tags = await listModTagsByLegacy(model.id);
  const partIds = [...new Set(tags.map((t) => t.modPartId).filter(Boolean))];
  const parts = partIds.length ? await getPublishedModPartsByIds(partIds) : [];
  const partById = new Map(parts.map((p) => [p.id, p]));
  const noteTags = tags.map((t) => t.note).filter((note) => note.trim() !== "");
  const photos = model.photos ?? [];

  return (
    <>
      <TopBar title="藏品详情" showBack backHref={`/u/${handle}/cabinet`} />
      <div className="lm-page lm-page--collectible lm-col lm-col--loose">
        {/* 主图：1:1 与展柜卡片同比例（分享页 = 一件展品卡，不是一屏渐变） */}
        <Cover cover={model.cover} ratio="1-1" artSize={56} rounded />

        <header className="lm-col" style={{ gap: 6 }}>
          <h1 className="lm-title">{model.modelName}</h1>
          <div className="lm-row" style={{ gap: 8, flexWrap: "wrap" }}>
            <StatusBadge status={model.status} />
            {model.brand ? <span className="lm-badge lm-badge--neutral">{model.brand}</span> : null}
            {model.boxes > 1 ? <span className="lm-badge lm-badge--neutral">×{model.boxes} 盒</span> : null}
          </div>
        </header>

        {/* 作者行：头像成链进 TA 的主页，右侧分享（图标，避免窄屏换行） */}
        <div className="lm-row lm-row--between" style={{ gap: 8 }}>
          <div className="lm-row" style={{ gap: 8, minWidth: 0 }}>
            <AvatarLink handle={user.handle} name={user.name} cover={user.avatar} size={36} artSize={20} />
            <div className="lm-col" style={{ minWidth: 0 }}>
              <Link href={`/u/${user.handle}`} className="lm-muted">
                {user.name}
              </Link>
              <span className="lm-meta">入柜 {formatDate(model.addedAt)}</span>
            </div>
          </div>
          <PageShareButton title={`${model.modelName} · ${user.name} 的展品`} ariaLabel="分享这件展品" labeled={false} />
        </div>

        {/* 实物图集：多图时按 2 列铺开；单图已由主图承担，不重复占屏 */}
        {photos.length > 1 ? (
          <section className="lm-col" style={{ gap: 8 }}>
            <SectionHeader title="实物图集" />
            <div className="lm-grid-2col">
              {photos.map((photo) => (
                <Cover
                  key={photo.filename}
                  cover={{ gradient: ["#e6eaf0", "#f2f5f8"], url: photo.urlLg }}
                  ratio="1-1"
                  artSize={32}
                  rounded
                />
              ))}
            </div>
          </section>
        ) : null}

        {/* 制作说明：作者愿意公开的那一段（私密备注/制作日志不在此列） */}
        {model.craftNote ? (
          <section className="lm-col" style={{ gap: 8 }}>
            <SectionHeader title="制作说明" />
            <p className="lm-muted" style={{ fontSize: 14, lineHeight: 1.75, whiteSpace: "pre-wrap" }}>
              {model.craftNote}
            </p>
          </section>
        ) : null}

        {/* 使用的改件：点作品回改件详情；已下架只保留自由文本说明 */}
        {parts.length || noteTags.length ? (
          <section className="lm-col" style={{ gap: 8 }}>
            <SectionHeader title="使用的改件" />
            {parts.length ? (
              <div className="lm-col" style={{ gap: 8 }}>
                {parts.map((part) => (
                  <Link
                    key={part.id}
                    href={`/mod-parts/${part.id}`}
                    className="lm-list-item"
                    aria-label={`查看改件：${part.title}`}
                  >
                    <div className="lm-col" style={{ minWidth: 0, gap: 2 }}>
                      <span className="lm-ellipsis-1">{part.title}</span>
                      <span className="lm-meta lm-ellipsis-1">{part.authorName || "设计师"}</span>
                    </div>
                    <span className="lm-meta" aria-hidden>
                      查看作品 ›
                    </span>
                  </Link>
                ))}
              </div>
            ) : null}
            {noteTags.length ? (
              <p className="lm-meta">{noteTags.join("；")}</p>
            ) : null}
          </section>
        ) : null}

        <div className="lm-row lm-row--between" style={{ gap: 8, flexWrap: "wrap" }}>
          <Link href={`/u/${user.handle}`} className="lm-muted">
            看 TA 的主页
          </Link>
          <div className="lm-row" style={{ gap: 8 }}>
            <CollectibleOwnerEdit ownerId={user.id} />
            <Link href={`/u/${handle}/cabinet`} className="lm-muted">
              查看 TA 的展柜 →
            </Link>
          </div>
        </div>
      </div>
    </>
  );
}
