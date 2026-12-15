/**
 * 模型档案与制作资料的展示组件（P3 接入）。
 *
 * 从 `app/models/[slug]/page.tsx` 抽出的原因：Next 的 page 文件只允许约定导出
 * （default / generateStaticParams / generateMetadata 等），额外命名导出会让 build 失败。
 * 组件本身仍是服务端渲染，不引入 markdown 依赖、不用 dangerouslySetInnerHTML。
 */
import type { ReactNode } from "react";

import { safeOfficialSource, type ModelGuideMeta, type ModelProfile } from "@/lib/models/catalog";
import { parseGuideMarkdown } from "@/lib/models/markdown";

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
          <code style={{ margin: "0 4px" }}>publication={profile.publication}</code>。引用时请以官方页面为准。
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
