import business from "../../src/lib/public-business.json";
import { describe, expect, it } from "vitest";

import { buildCitations, parseStoredCitations } from "../../src/lib/knowledge/citation-metadata";
import { normalizeClientCitations } from "../../src/lib/knowledge/citation-types";
import { buildEvidence } from "../../src/lib/knowledge/evidence";
import {
  AUTHORIZED_SOURCES,
  HELP_SCOPE,
  HELP_SOURCES,
  MODEL_GUIDE_SOURCES,
  MODEL_PROFILE_SOURCES,
  MODEL_SCOPE,
  MODEL_SOURCES,
  authorizedModelSource,
  authorizedSource,
  isActiveAuthorization,
  sourceTypeForSourceId,
} from "../../src/lib/knowledge/sources";
import type { KnowledgeHit } from "../../src/lib/knowledge/types";
import { MODEL_GUIDES, MODEL_PROFILES, getModelGuideMeta, getModelProfile } from "../../src/lib/models/catalog";

function hit(patch: Partial<KnowledgeHit> = {}): KnowledgeHit {
  return {
    chunk_id: "c1",
    doc_id: "d1",
    section: "正文",
    excerpt: "测试摘录",
    source_type: "user_help",
    source_id: "docs/help/publish-note.md",
    source_url: "https://evil.example/x",
    source_updated_at: "2026-12-14",
    score: 0.9,
    matched_terms: 1,
    keyword_score: null,
    vector_score: null,
    rank_keyword: null,
    rank_vector: null,
    ...patch,
  };
}

describe("P3 模型知识来源白名单", () => {
  it("注册表和公开档案、教程逐项一致", () => {
    expect(HELP_SOURCES).toHaveLength(business.privateMessages ? 20 : 19);
    expect(MODEL_PROFILE_SOURCES).toHaveLength(MODEL_PROFILES.length);
    expect(MODEL_GUIDE_SOURCES).toHaveLength(70);
    expect(MODEL_SOURCES).toHaveLength(MODEL_PROFILES.length + MODEL_GUIDES.length);
    expect(AUTHORIZED_SOURCES).toHaveLength(HELP_SOURCES.length + MODEL_SOURCES.length);
    expect(MODEL_PROFILES.length).toBeGreaterThan(0);
    expect(MODEL_GUIDES).toHaveLength(70);
  });

  it("每条模型来源都能解析，href 指向真实存在的 /models 页面", () => {
    for (const source of MODEL_PROFILE_SOURCES) {
      expect(source.scope).toBe(MODEL_SCOPE);
      expect(source.license).toBe("public-domain");
      expect(source.sourceType).toBe("model_profile");
      expect(source.approved).toBe(true);
      expect(source.sourceId).toBe(`docs/models/profiles/${source.file.replace(/\.md$/, "")}.md`);
      expect(source.href).toBe(`/models/${source.file.replace(/\.md$/, "")}`);
      expect(isActiveAuthorization(source)).toBe(true);
      const parsed = authorizedSource(source.sourceId);
      expect(parsed).toEqual(source);
      const profile = getModelProfile(source.href.slice("/models/".length));
      expect(profile).not.toBeNull();
      // 引用卡片标题口径：<系列> <比例> <中文名>
      expect(source.title).toBe(`${profile!.series} ${profile!.scale} ${profile!.nameZh}`);
    }

    for (const source of MODEL_GUIDE_SOURCES) {
      expect(source.scope).toBe(MODEL_SCOPE);
      expect(source.license).toBe("project");
      expect(source.sourceType).toBe("model_guide");
      expect(source.approved).toBe(true);
      expect(source.sourceId).toBe(`docs/models/guides/${source.file}`);
      expect(source.href).toBe(`/models/${source.file.replace(/\.md$/, "")}`);
      expect(isActiveAuthorization(source)).toBe(true);
      expect(authorizedSource(source.sourceId)).toEqual(source);
      const guide = getModelGuideMeta(source.file.replace(/\.md$/, ""));
      expect(guide).not.toBeNull();
      expect(source.title).toBe(guide!.title);
    }
  });

  it("未知、伪造、路径穿越与绝对路径一律拒绝", () => {
    const forged = [
      "docs/models/profiles/bandai-rg-1-144-0000000.md",
      "docs/models/profiles/../batch-1.json",
      "docs/models/profiles/../../etc/passwd.md",
      "docs/models/guides/../../etc/passwd.md",
      "docs/models/guides/not-a-guide.md",
      "docs/models/profiles/bandai-rg-1-144-2101510.md/../../x",
      "/docs/models/guides/decal.md",
      "docs\\models\\guides\\decal.md",
      "docs/help/../../etc/passwd",
      "docs/help/not-authorized.md",
      "",
    ];
    for (const sourceId of forged) {
      expect(authorizedSource(sourceId), sourceId).toBeNull();
      expect(authorizedModelSource(sourceId), sourceId).toBeNull();
    }
    // 形状合法但未登记的 canonicalId 只说明“前缀像模型档案”，授权仍必须查表拒绝。
    expect(sourceTypeForSourceId("docs/models/profiles/bandai-rg-1-144-0000000.md")).toBe("model_profile");
    for (const sourceId of [
      "docs/models/profiles/../batch-1.json",
      "docs/models/profiles/../../etc/passwd.md",
      "docs/models/guides/../../etc/passwd.md",
      "/docs/models/guides/decal.md",
      "docs\\models\\guides\\decal.md",
      "",
    ]) {
      expect(sourceTypeForSourceId(sourceId), sourceId).toBeNull();
    }
  });

  it("撤权 / scope 不匹配 / license 不匹配均不可用（不放宽成任意 scope）", () => {
    expect(isActiveAuthorization({ approved: false, license: "public-domain", scope: MODEL_SCOPE })).toBe(false);
    expect(isActiveAuthorization({ approved: true, license: "public-domain", scope: MODEL_SCOPE })).toBe(true);
    expect(isActiveAuthorization({ approved: true, license: "project", scope: MODEL_SCOPE })).toBe(true);
    // 档案与 guide 只登记 public-domain / project；licensed 不在模型 scope 白名单内。
    expect(isActiveAuthorization({ approved: true, license: "licensed", scope: MODEL_SCOPE })).toBe(false);
    expect(isActiveAuthorization({ approved: true, license: "unknown", scope: MODEL_SCOPE })).toBe(false);
    expect(isActiveAuthorization({ approved: true, license: "project", scope: "private" })).toBe(false);
    expect(isActiveAuthorization({ approved: true, license: "project", scope: "public-help" })).toBe(false);
    // 既有帮助 scope 行为不变。
    expect(isActiveAuthorization({ approved: true, license: "project", scope: HELP_SCOPE })).toBe(true);
    expect(isActiveAuthorization({ approved: true, license: "public-domain", scope: HELP_SCOPE })).toBe(true);
    expect(isActiveAuthorization({ approved: "true", license: "project", scope: HELP_SCOPE })).toBe(false);
  });

  it("authorizedModelSource 只返回模型资料，不把帮助文档混进来", () => {
    expect(authorizedModelSource("docs/help/publish-note.md")).toBeNull();
    expect(authorizedModelSource(MODEL_PROFILE_SOURCES[0].sourceId)?.sourceType).toBe("model_profile");
    expect(authorizedModelSource(MODEL_GUIDE_SOURCES[0].sourceId)?.sourceType).toBe("model_guide");
    expect(authorizedSource("docs/help/publish-note.md")?.sourceType).toBe("user_help");
  });

  it("来源类型按 sourceId 派发，证据层不信任响应里的 source_type", () => {
    expect(sourceTypeForSourceId("docs/help/publish-note.md")).toBe("user_help");
    expect(sourceTypeForSourceId(MODEL_PROFILE_SOURCES[0].sourceId)).toBe("model_profile");
    expect(sourceTypeForSourceId(MODEL_GUIDE_SOURCES[0].sourceId)).toBe("model_guide");

    const profileSource = MODEL_PROFILE_SOURCES[0];
    const guideSource = MODEL_GUIDE_SOURCES[0];
    const result = buildEvidence([
      hit({ chunk_id: "p", source_id: profileSource.sourceId, source_type: "user_help" }),
      hit({ chunk_id: "g", source_id: guideSource.sourceId, source_type: "model_profile" }),
      hit({ chunk_id: "x", source_id: "docs/models/guides/not-a-guide.md" }),
    ]);
    expect(result.items.map((item) => item.sourceType)).toEqual(["model_profile", "model_guide"]);
    expect(result.items.map((item) => item.href)).toEqual([profileSource.href, guideSource.href]);
    expect(result.items.map((item) => item.title)).toEqual([profileSource.title, guideSource.title]);
    expect(result.dropped.unauthorized).toBe(1);
  });

  it("引用持久化重建 sourceType；旧数据缺字段按 user_help 兼容", () => {
    const profileSource = MODEL_PROFILE_SOURCES[0];
    const guideSource = MODEL_GUIDE_SOURCES[0];
    const evidence = buildEvidence([
      hit({ chunk_id: "p", source_id: profileSource.sourceId }),
      hit({ chunk_id: "g", source_id: guideSource.sourceId }),
    ]);
    const audit = buildCitations(evidence.items, ["[S1]", "[S2]"], "idx.model.1");
    expect(audit.map((item) => item.sourceType)).toEqual(["model_profile", "model_guide"]);

    const parsed = parseStoredCitations(audit);
    expect(parsed.map((item) => item.sourceType)).toEqual(["model_profile", "model_guide"]);
    expect(parsed.map((item) => item.href)).toEqual([profileSource.href, guideSource.href]);

    const legacy = parseStoredCitations([
      {
        marker: "S1",
        title: "伪造标题",
        section: "图片数量",
        excerpt: "单帖最多 9 张图。",
        href: "https://evil.example",
        sourceId: "docs/help/publish-note.md",
        indexVersion: "idx2.test",
      },
    ]);
    expect(legacy).toHaveLength(1);
    expect(legacy[0].sourceType).toBe("user_help");
    expect(legacy[0].href).toBe("/help");

    // 来源被撤权（解析器返回 null）时历史引用不再返回。
    expect(parseStoredCitations(audit, () => null)).toEqual([]);

    // 客户端兜底接受模型站内链接，拒绝伪装成模型来源的外部链接。
    expect(normalizeClientCitations([{ ...parsed[0], href: profileSource.href }])).toHaveLength(1);
    expect(normalizeClientCitations([{ ...parsed[0], href: "https://evil.example/models/x" }])).toEqual([]);
  });
});
