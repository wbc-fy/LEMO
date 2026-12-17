import { expect, it } from "vitest";
import { siteTag, tagHref, selectionKeys, readSelection, type SiteTag } from "../../src/lib/siteTags";
import { taggedModelsFilter, taggedPostsFilter, inFamily } from "../../src/lib/api/tagHub";
import { postSchema } from "../../src/lib/schemas";
import { serializeNewPost, serializeDraftPost } from "../../src/lib/api/core/serializers";
import { mockPosts } from "../../src/lib/mock/posts";

const line: SiteTag = { kind: "line", value: "寿屋 · 女神装置" };
const pick = { brand: "寿屋", productLine: line.value, modPartIds: ["a"], marketPartIds: ["jd:10240411821525"] };

it("发布和草稿共用原有标签列，普通话题、型号和站内标签往返不串位", () => {
  const post = { ...mockPosts.find(p => p.id === "p1")!, tags: ["寿屋", "教程"], siteTags: selectionKeys(pick) };
  for (const serialize of [serializeNewPost, serializeDraftPost]) {
    const row = serialize(post);
    const parsed = postSchema.parse({ ...row, id: post.id });
    expect(parsed.tags).toEqual(post.tags);
    expect(parsed.kitId).toBe(post.kitId);
    expect(readSelection(parsed.siteTags)).toEqual(pick);
    expect(serialize(parsed).tags).toEqual(row.tags);
  }
});

it("聚合页只取公开非广告帖，按类型及完整元素筛选", () => {
  for (const t of [line, siteTag("kit", "abc")!, siteTag("market", "jd:10240411821525")!]) {
    expect(taggedPostsFilter(t)).toContain('status="published" && isAd=false');
    expect(taggedModelsFilter(t)).not.toMatch(/note|price|buildLog/i);
  }
  expect(taggedPostsFilter(line)).toContain("乐模 产品线/寿屋 · 女神装置");
  expect(taggedModelsFilter(line)).toBe('productLine="寿屋 · 女神装置"');
  expect(taggedModelsFilter({ kind: "part", value: "a" })).toContain("owned_model_parts_via_ownedModelId");
  expect(siteTag("market", "https://untrusted.invalid")).toBeNull();
  expect(siteTag("kit", "../k")).toBeNull();
  expect(siteTag("invalid", "寿屋")).toBeNull();
  expect(tagHref("brand", "A&B")).toBe("/tags?type=brand&value=A%26B");
});

it("产品线聚合含细分样式，不收同名其他品牌", () => {
  expect(inFamily(line, line.value)).toBe(true);
  expect(inFamily(line, line.value + " · 朱罗")).toBe(true);
  expect(inFamily(line, "其他 · 女神装置")).toBe(false);
  expect(inFamily(line, "寿屋 · 女神装置外传")).toBe(false);
});
