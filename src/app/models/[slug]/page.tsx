/**
 * 模型知识最小页面（P3 接入，路由 /models/[slug]）。
 *
 * - slug 只有两种合法形状：
 *   1) 档案 canonicalId：bandai-<series>-<scale>-<itemNo>（如 bandai-rg-1-144-2101510）；
 *   2) 制作资料文件名：decal、surface 等（docs/models/guides/<slug>.md）。
 * - 全部为**服务端只读**：档案来自 docs/models/batch-*.json，正文来自 guides/<slug>.md；
 * - `generateStaticParams` 让 175 个已知页面在构建期静态化，未知 slug 走 notFound()；
 * - 不新建导航入口；页面可直接访问，供引用卡片落到真实站内地址；
 * - 不引入 markdown 依赖，不用 dangerouslySetInnerHTML，原始 HTML 只作为文本显示。
 */
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import TopBar from "@/components/ui/TopBar";
import {
  getAllModelSlugs,
  getModelPage,
  getModelPageTitle,
  safeOfficialSource,
  type ModelGuideMeta,
  type ModelProfile,
} from "@/lib/models/catalog";
import { parseGuideMarkdown } from "@/lib/models/markdown";

type ModelPageProps = { params: Promise<{ slug: string }> };

export function generateStaticParams() {
  return getAllModelSlugs().map((slug) => ({ slug }));
}

export async function generateMetadata({ params }: ModelPageProps): Promise<Metadata> {
  const { slug } = await params;
  const title = getModelPageTitle(slug);
  return {
    title: title ?? "模型资料",
    description: title ? `${title}：站内模型档案与制作资料` : "站内模型档案与制作资料",
  };
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="lm-row" style={{ gap: 12, alignItems: "flex-start" }}>
      <span className="lm-meta" style={{ flex: "0 0 76px" }}>
        {label}
      </span>
      <span style={{ flex: 1, minWidth: 0, wordBreak: "break-word" }}>{children}</span>
    </div>
  );
}

export function ProfileView({ profile }: { profile: ModelProfile }) {
  const sourceUrl = safeOfficialSource(profile.source);
  return (
    <div className="lm-page lm-col" style={{ gap: 16, maxWidth: 720 }}>
      <header className="lm-col" style={{ gap: 6 }}>
        <h1 style={{ fontSize: 24, lineHeight: 1.3, margin: 0 }}>{profile.nameZh}</h1>
        <p className="lm-meta" style={{ margin: 0 }}>
          {profile.series} · {profile.scale} · 品番 {profile.itemNo}
        </p>
      </header>

      <section className="lm-panel lm-col" style={{ gap: 12, padding: "var(--lemo-space-4)" }}>
        <Field label="中文名">{profile.nameZh}</Field>
        <div className="lm-panel__divider" />
        <Field label="日文名">{profile.nameJa}</Field>
        <div className="lm-panel__divider" />
        <Field label="英文名">{profile.nameEn}</Field>
        <div className="lm-panel__divider" />
        <Field label="系列 / 比例">
          {profile.series} · {profile.scale}
        </Field>
        <div className="lm-panel__divider" />
        <Field label="品番">{profile.itemNo}</Field>
        <div className="lm-panel__divider" />
        <Field label="发售日">{profile.releasedAt}</Field>
        {profile.version ? (
          <>
            <div className="lm-panel__divider" />
            <Field label="版本">{profile.version}</Field>
          </>
        ) : null}
      </section>

      <section className="lm-panel lm-col" style={{ gap: 8, padding: "var(--lemo-space-4)" }}>
        <h2 className="lm-section-title">来源与核对</h2>
        {sourceUrl ? (
          <a
            href={sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            style={{ color: "var(--lemo-link)", wordBreak: "break-all" }}
          >
            万代官方商品页（manual.bandai-hobby.net）
          </a>
        ) : (
          <span className="lm-meta">来源链接不可展示</span>
        )}
        <span className="lm-meta">核对日期：{profile.checkedAt}</span>
        <span className="lm-meta">档案更新：{profile.updatedAt}</span>
      </section>

      <section className="lm-panel lm-col" style={{ gap: 6, padding: "var(--lemo-space-4)" }}>
        <b>资料边界</b>
        <p className="lm-meta" style={{ margin: 0, lineHeight: 1.8 }}>
          本页只登记公开事实摘要，未复制官方图片、说明书或产品介绍。权利范围：
          <code style={{ margin: "0 4px" }}>rights=facts-only</code>；发布状态：
          <code style={{ margin: "0 4px" }}>publication=pending</code>。资料仍在审核中，引用时请以官方页面为准。
        </p>
      </section>
    </div>
  );
}

export function GuideBody({ guide, markdown }: { guide: ModelGuideMeta; markdown: string }) {
  const blocks = parseGuideMarkdown(markdown);
  return (
    <div className="lm-page lm-col" style={{ gap: 16, maxWidth: 720 }}>
      <header className="lm-col" style={{ gap: 6 }}>
        <h1 style={{ fontSize: 24, lineHeight: 1.3, margin: 0 }}>{guide.title}</h1>
        <p className="lm-meta" style={{ margin: 0 }}>
          {guide.publisher} · 更新 {guide.updatedAt}
        </p>
      </header>

      <article className="lm-panel lm-col" style={{ gap: 12, padding: "var(--lemo-space-4)" }}>
        {blocks.map((block, index) => {
          if (block.kind === "heading") {
            // 正文第一行通常是与页面标题相同的 H1，避免重复渲染。
            if (block.level === 1 && block.text === guide.title) return null;
            if (block.level === 1) {
              return (
                <h2 key={index} style={{ fontSize: 20, lineHeight: 1.4, margin: 0 }}>
                  {block.text}
                </h2>
              );
            }
            return (
              <h2 key={index} className="lm-section-title" style={{ margin: 0 }}>
                {block.text}
              </h2>
            );
          }
          if (block.kind === "quote") {
            return (
              <p
                key={index}
                className="lm-meta"
                style={{
                  margin: 0,
                  paddingLeft: 10,
                  borderLeft: "2px solid var(--lemo-border)",
                  lineHeight: 1.7,
                }}
              >
                {block.text}
              </p>
            );
          }
          return (
            <p key={index} style={{ margin: 0, lineHeight: 1.9 }}>
              {block.text}
            </p>
          );
        })}
      </article>

      <p className="lm-meta" style={{ margin: 0, lineHeight: 1.8 }}>
        本页为乐模编辑部原创整理，许可：project；权利范围：
        <code style={{ margin: "0 4px" }}>rights={guide.rights}</code>；发布状态：
        <code style={{ margin: "0 4px" }}>publication=pending</code>。
      </p>
    </div>
  );
}

export default async function ModelPage({ params }: ModelPageProps) {
  const { slug } = await params;
  const data = getModelPage(slug);
  if (!data) notFound();

  return (
    <>
      <TopBar title="模型资料" showBack backHref="/help" />
      {data.kind === "profile" ? (
        <ProfileView profile={data.profile} />
      ) : (
        <GuideBody guide={data.guide} markdown={data.markdown} />
      )}
    </>
  );
}
