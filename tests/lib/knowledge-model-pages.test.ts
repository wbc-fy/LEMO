import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  useRouter: () => ({ back: () => undefined, push: () => undefined, replace: () => undefined }),
  usePathname: () => "/models",
  useSearchParams: () => new URLSearchParams(),
}));

import ModelPage, { generateStaticParams } from "../../src/app/models/[slug]/page";
import { GuideBody, ProfileView } from "../../src/features/models/ModelViews";
import {
  MODEL_PROFILES, MODEL_GUIDES, getAllModelSlugs,
  getModelGuideMeta,
  getModelPage,
  getModelPageTitle,
  getModelProfile,
  loadModelGuideMarkdown,
} from "../../src/lib/models/catalog";
import { parseGuideMarkdown } from "../../src/lib/models/markdown";

const PROFILE_SLUG = "bandai-rg-1-144-2101510";
const GUIDE_SLUG = "decal";

describe("P3 /models/[slug] 数据层与页面渲染", () => {
  it("全部已发布 slug 都能加载页面数据并进入静态参数", () => {
    const total = MODEL_PROFILES.length + MODEL_GUIDES.length;
    const slugs = getAllModelSlugs();
    expect(slugs).toHaveLength(total);
    expect(new Set(slugs).size).toBe(total);
    for (const slug of slugs) {
      expect(getModelPage(slug), slug).not.toBeNull();
    }
    const staticParams = generateStaticParams();
    expect(staticParams).toHaveLength(total);
    expect(new Set(staticParams.map((item) => item.slug)).size).toBe(total);
    expect(staticParams.some((item) => item.slug === PROFILE_SLUG)).toBe(true);
    expect(staticParams.some((item) => item.slug === GUIDE_SLUG)).toBe(true);
  });

  it("未知 slug 返回 null，页面转 404", async () => {
    expect(getModelPage("no-such-model")).toBeNull();
    expect(getModelPageTitle("no-such-model")).toBeNull();
    await expect(ModelPage({ params: Promise.resolve({ slug: "no-such-model" }) })).rejects.toThrow(
      "NEXT_NOT_FOUND",
    );
  });

  it("metadata 标题：档案为系列/比例/中文名，guide 用 pilot.json 标题", () => {
    expect(getModelPageTitle(PROFILE_SLUG)).toBe("RG 1/144 RX-78-2 高达");
    expect(getModelPageTitle(GUIDE_SLUG)).toBe("水贴银边的预防和定位");
  });

  it("拒绝路径穿越、绝对路径与伪造 canonicalId", () => {
    const bad = [
      "../batch-1",
      "..",
      "../../etc/passwd",
      "..%2F..%2Fetc%2Fpasswd",
      "guides/../../batch-1",
      "/docs/models/guides/decal",
      "docs\\models\\guides\\decal",
      "bandai-rg-1-144-0000000",
      "bandai-rg-1-144-2101510/../../x",
    ];
    for (const slug of bad) {
      expect(getModelPage(slug), slug).toBeNull();
      expect(getModelProfile(slug), slug).toBeNull();
      expect(getModelGuideMeta(slug), slug).toBeNull();
      expect(loadModelGuideMarkdown(slug), slug).toBeNull();
    }
  });

  it("档案页渲染关键字段与诚实标注", () => {
    const data = getModelPage(PROFILE_SLUG);
    expect(data?.kind).toBe("profile");
    if (data?.kind !== "profile") return;
    expect(data.title).toBe("RG 1/144 RX-78-2 高达");
    const html = renderToStaticMarkup(createElement(ProfileView, { profile: data.profile }));
    for (const expected of [
      data.profile.nameZh,
      data.profile.nameJa,
      data.profile.nameEn,
      data.profile.itemNo,
      data.profile.releasedAt,
      data.profile.checkedAt,
      data.profile.updatedAt,
      "RG",
      "1/144",
      "rights=facts-only",
      "publication=approved",
      "manual.bandai-hobby.net",
    ]) {
      expect(html, expected).toContain(expected);
    }
  });

  it("guide 页渲染标题、元信息与正文纯文本", () => {
    const data = getModelPage(GUIDE_SLUG);
    expect(data?.kind).toBe("guide");
    if (data?.kind !== "guide") return;
    expect(data.guide.title).toBe("水贴银边的预防和定位");
    expect(data.markdown).toContain("# 水贴银边的预防和定位");
    const html = renderToStaticMarkup(
      createElement(GuideBody, { guide: data.guide, markdown: data.markdown }),
    );
    expect(html).toContain(data.guide.title);
    expect(html).toContain(data.guide.publisher);
    expect(html).toContain(data.guide.updatedAt);
    expect(html).toContain("rights=original");
    expect(html).toContain("publication=pending");
    expect(html).toContain("水转印贴花");
    // 页面标题只出现一次（正文 H1 与页面标题重复时不再渲染）。
    expect(html.split(data.guide.title)).toHaveLength(2);
  });

  it("guide 正文不解析原始 HTML（只作为文本显示）", () => {
    const guide = getModelGuideMeta(GUIDE_SLUG)!;
    const markdown = "# 标题\n\n<script>alert(1)</script>\n\n## 小节\n\n正文 **加粗**";
    const blocks = parseGuideMarkdown(markdown);
    expect(blocks.map((block) => block.kind)).toEqual(["heading", "paragraph", "heading", "paragraph"]);
    const html = renderToStaticMarkup(createElement(GuideBody, { guide, markdown }));
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
  });
});
