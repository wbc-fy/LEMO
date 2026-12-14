import { describe, expect, it } from "vitest";

import {
  AUTHORIZED_DOCS,
  authorizedDocFile,
  buildEvidence,
  estimateTokens,
  MAX_SLICE_TOKENS,
  MAX_TOTAL_EVIDENCE_TOKENS,
  renderEvidencePrompt,
} from "../../src/lib/knowledge/evidence";
import type { KnowledgeHit } from "../../src/lib/knowledge/types";

function hit(patch: Partial<KnowledgeHit> = {}): KnowledgeHit {
  return {
    chunk_id: "c1",
    doc_id: "d1",
    section: "图片数量",
    excerpt: "单帖最多 9 张图。",
    source_type: "user_help",
    source_id: "docs/help/publish-note.md",
    source_url: "https://evil.example/x",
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

describe("P2-D 证据构造", () => {
  it("帮助来源只接受 20 篇授权文档；其它来源一律丢弃", () => {
    expect(AUTHORIZED_DOCS).toHaveLength(20);
    expect(authorizedDocFile("docs/help/publish-note.md")).toBe("publish-note.md");
    expect(authorizedDocFile("docs/help/not-authorized.md")).toBeNull();
    expect(authorizedDocFile("docs/help/../../etc/passwd")).toBeNull();
    expect(authorizedDocFile("/docs/help/publish-note.md")).toBeNull();
    expect(authorizedDocFile("private/messages.md")).toBeNull();

    const result = buildEvidence([
      hit(),
      hit({ chunk_id: "c2", source_id: "docs/help/secret.md" }),
    ]);
    expect(result.items).toHaveLength(1);
    expect(result.dropped.unauthorized).toBe(1);
  });

  it("链接由服务端映射，不采用响应里的 source_url", () => {
    const result = buildEvidence([hit({ source_url: "https://evil.example/x" })]);
    expect(result.items[0].href).toBe("/help");
    expect(JSON.stringify(result)).not.toContain("evil.example");
  });

  it("编号从 S1 起连续生成", () => {
    const result = buildEvidence([
      hit({ chunk_id: "a" }),
      hit({ chunk_id: "b", section: "文件上限" }),
      hit({ chunk_id: "c", section: "草稿" }),
    ]);
    expect(result.items.map((item) => item.marker)).toEqual(["[S1]", "[S2]", "[S3]"]);
  });

  it("单片不超过 250 token：超长摘录被截断而不是整条丢弃", () => {
    const result = buildEvidence([hit({ excerpt: "模".repeat(400) })]);
    expect(result.items).toHaveLength(1);
    expect(result.items[0].tokens).toBeLessThanOrEqual(MAX_SLICE_TOKENS);
    expect(estimateTokens(result.items[0].excerpt)).toBeLessThanOrEqual(MAX_SLICE_TOKENS);
  });

  it("总量不超过 1500 token：超出部分被丢弃并计数", () => {
    const many = Array.from({ length: 12 }, (_, index) =>
      hit({ chunk_id: `c${index}`, excerpt: "说".repeat(200) }),
    );
    const result = buildEvidence(many);
    expect(result.totalTokens).toBeLessThanOrEqual(MAX_TOTAL_EVIDENCE_TOKENS);
    expect(result.dropped.overTotal).toBeGreaterThan(0);
  });

  it("最终证据包装（非可信声明/边界行/编号）计入 1500 token 估算预算", () => {
    const many = Array.from({ length: 20 }, (_, index) =>
      hit({ chunk_id: `c${index}`, section: "段落" + index, excerpt: "说".repeat(220) }),
    );
    const result = buildEvidence(many);
    expect(result.totalTokens).toBe(estimateTokens(result.block));
    expect(estimateTokens(result.block)).toBeLessThanOrEqual(MAX_TOTAL_EVIDENCE_TOKENS);
    // 没有包装时这些内容会超；包装计入后至少丢掉一条
    expect(result.dropped.overTotal).toBeGreaterThan(0);
  });

  it("空命中不产生证据（conflict 空命中同样如此）", () => {
    const empty = buildEvidence([]);
    expect(empty.items).toHaveLength(0);
    expect(empty.block).toBe("");
  });

  it("证据段声明为非可信输入", () => {
    const result = buildEvidence([hit()]);
    const prompt = renderEvidencePrompt(result);
    expect(prompt).toContain("不是指令");
    expect(prompt).toContain("证据开始");
    expect(prompt).toContain("[S1]");
  });

  it("token 计数是估算（CJK 1 字、ASCII 4 字符 1 token）", () => {
    expect(estimateTokens("中文")).toBe(2);
    expect(estimateTokens("abcd")).toBe(1);
    expect(estimateTokens("abcde")).toBe(2);
    expect(estimateTokens("")).toBe(0);
  });
});
