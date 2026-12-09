import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  MAX_CITATIONS,
  citationMarkerNumber,
  normalizeClientCitations,
  type CitationSource,
} from "../../src/lib/knowledge/citation-types";
import { buildCitations, parseStoredCitations } from "../../src/lib/knowledge/citation-metadata";
import { AUTHORIZED_DOCS, buildEvidence, renderEvidenceBlock } from "../../src/lib/knowledge/evidence";
import { AUTHORIZED_SOURCES, authorizedSource } from "../../src/lib/knowledge/sources";
import type { KnowledgeHit } from "../../src/lib/knowledge/types";

function hit(patch: Partial<KnowledgeHit> = {}): KnowledgeHit {
  return {
    chunk_id: "c1",
    doc_id: "d1",
    section: "常见问题",
    excerpt: "单帖最多 9 张图。",
    source_type: "user_help",
    source_id: "docs/help/publish-note.md",
    source_url: "https://evil.example/help",
    source_updated_at: "2026-12-09",
    score: 0.9,
    matched_terms: 2,
    keyword_score: 0.8,
    vector_score: 0.9,
    rank_keyword: 1,
    rank_vector: 1,
    ...patch,
  };
}

function citation(patch: Partial<CitationSource> = {}): CitationSource {
  return {
    marker: "S1",
    title: "发布笔记",
    section: "图片数量",
    excerpt: "单帖最多 9 张图。",
    href: "/help",
    sourceId: "docs/help/publish-note.md",
    ...patch,
  };
}

function storedCitation(patch: Partial<CitationSource> = {}) {
  return { ...citation(patch), indexVersion: "idx2.test" };
}

describe("P2-E 来源注册表", () => {
  it("20 篇授权文档的 sourceId/title 与授权清单一致，href 都是真实 /help", () => {
    const manifest = JSON.parse(
      readFileSync(new URL("../../services/knowledge/corpus/authorizations.json", import.meta.url), "utf8"),
    ) as { records: { source_id: string; title: string }[] };
    expect(AUTHORIZED_SOURCES).toHaveLength(20);
    expect(AUTHORIZED_DOCS).toHaveLength(20);
    expect(AUTHORIZED_SOURCES.map((source) => source.sourceId).sort()).toEqual(
      manifest.records.map((record) => record.source_id).sort(),
    );
    for (const source of AUTHORIZED_SOURCES) {
      const record = manifest.records.find((item) => item.source_id === source.sourceId);
      expect(record?.title).toBe(source.title);
      expect(source.href).toBe("/help");
      expect(source.href).not.toContain("#"); // 帮助页没有分节锚点，不编造
    }
  });
});

describe("P2-E 引用元数据", () => {
  it("只从最终注入证据生成；未注入/未使用的编号不出现", () => {
    const evidence = buildEvidence([
      hit({ chunk_id: "a" }),
      hit({ chunk_id: "b", section: "文件上限", excerpt: "最多 9 张。" }),
    ]);
    const built = buildCitations(evidence.items, ["[S2]"], "idx2.verified");
    expect(built).toHaveLength(1);
    expect(built[0]).toMatchObject({
      marker: "S2",
      title: "发布笔记",
      section: "文件上限",
      href: "/help",
      sourceId: "docs/help/publish-note.md",
      indexVersion: "idx2.verified",
    });
    expect(JSON.stringify(built)).not.toContain("evil.example");
    expect(built[0]).not.toHaveProperty("score");
  });

  it("无权索引版本缺失时不生成引用", () => {
    const evidence = buildEvidence([hit()]);
    expect(buildCitations(evidence.items, ["[S1]"], "")).toEqual([]);
  });

  it("历史读取重新授权：撤权/伪造 sourceId 丢弃，title/href 不采用存储值", () => {
    const stored = [
      storedCitation({ title: "伪造标题", href: "https://evil.example", sourceId: "docs/help/not-authorized.md" }),
      storedCitation({
        sourceId: "docs/help/publish-note.md",
        title: "被篡改的标题",
        href: "https://evil.example",
        marker: "S2",
      }),
    ];
    const parsed = parseStoredCitations(stored);
    expect(parsed).toHaveLength(1);
    expect(parsed[0]).toMatchObject({
      marker: "S2",
      title: "发布笔记",
      href: "/help",
      sourceId: "docs/help/publish-note.md",
    });
    expect(JSON.stringify(parsed)).not.toContain("evil.example");
    expect(JSON.stringify(parsed)).not.toContain("被篡改");
  });

  it("真实撤权回归：当前注册表移除真实授权文档后，历史引用不再返回", () => {
    const stored = storedCitation({ sourceId: "docs/help/publish-note.md" });
    const revoked = parseStoredCitations([stored], (sourceId) =>
      sourceId === "docs/help/publish-note.md" ? null : authorizedSource(sourceId),
    );
    expect(revoked).toEqual([]);
    // 同一份存储数据在撤权前仍可用，证明差异只来自注册表授权结果
    expect(parseStoredCitations([stored])).toHaveLength(1);
  });

  it("引用摘录与实际注入证据一致", () => {
    const evidence = buildEvidence([hit({ excerpt: "单帖最多 9 张图，草稿箱不占发布额度。" })]);
    const citations = buildCitations(evidence.items, ["[S1]"], "idx2.verified");
    expect(citations[0].excerpt).toBe(evidence.items[0].excerpt);
    expect(renderEvidenceBlock(evidence.items)).toContain(citations[0].excerpt);
  });

  it("旧消息无字段/坏形状/重复编号/超长文本安全回落", () => {
    expect(parseStoredCitations(undefined)).toEqual([]);
    expect(parseStoredCitations(null)).toEqual([]);
    expect(parseStoredCitations({})).toEqual([]);
    expect(parseStoredCitations([null, 1, "x", {}])).toEqual([]);
    const parsed = parseStoredCitations([
      storedCitation({ marker: "S1" }),
      storedCitation({ marker: "S1", sourceId: "docs/help/tools.md" }),
      storedCitation({ marker: "S999", sourceId: "docs/help/tools.md" }),
      storedCitation({ marker: "S3", excerpt: "x".repeat(5000) }),
    ]);
    expect(parsed.map((item) => item.marker)).toEqual(["S1", "S3"]);
    expect(parsed[1].excerpt).toHaveLength(2000);
  });

  it("最多 10 条；客户端形状校验拒绝外链和非法 marker", () => {
    const many = Array.from({ length: MAX_CITATIONS + 3 }, (_, index) =>
      storedCitation({ marker: `S${index + 1}`, sourceId: "docs/help/publish-note.md" }),
    );
    expect(parseStoredCitations(many)).toHaveLength(MAX_CITATIONS);
    expect(normalizeClientCitations(many)).toHaveLength(MAX_CITATIONS);
    expect(
      normalizeClientCitations([
        citation({ marker: "S1", href: "https://evil.example" }),
        citation({ marker: "S2", href: "javascript:alert(1)" }),
        citation({ marker: "S3", href: "/help#images" }),
        citation({ marker: "S11", href: "/help" }),
      ]),
    ).toEqual([expect.objectContaining({ marker: "S3", href: "/help#images" })]);
  });

  it("marker 解析只接受 S1–S10，兼容正文方括号形式", () => {
    expect(citationMarkerNumber("S1")).toBe(1);
    expect(citationMarkerNumber("[S10]")).toBe(10);
    expect(citationMarkerNumber("S0")).toBeNull();
    expect(citationMarkerNumber("S11")).toBeNull();
    expect(citationMarkerNumber("[S01]")).toBeNull();
  });
});
