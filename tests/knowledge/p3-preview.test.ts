import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { buildAnswerContext } from "../../src/lib/agent/context";
import { buildCitations, parseStoredCitations } from "../../src/lib/knowledge/citation-metadata";
import { normalizeClientCitations } from "../../src/lib/knowledge/citation-types";
import { knowledgeHitSchema } from "../../src/lib/knowledge/contracts";
import { buildEvidence, renderEvidenceBlock } from "../../src/lib/knowledge/evidence";
import * as sources from "../../src/lib/knowledge/sources";
import products from "../../docs/models/batch-1.json";
import manifest from "../../docs/models/pilot.json";

it("P3 隔离引用链按最终编号、来源登记及撤权处理，P2 正式注册表始终拒绝草稿", () => {
  const product = products.find(p => p.itemNo === "2555540")!;
  const guide = manifest.files.find(f => f.path === "guides/decal.md")!;
  const ids = ["docs/models/profiles/" + product.canonicalId + ".md", "docs/models/" + guide.path];
  const titles = [product.series + " " + product.scale + " " + product.nameZh, guide.title!];
  // 本地可直接喂入 pilot_models.py 的 BGE 命中。普通 CI 没有模型，使用同契约小样。
  const path = process.env.P3_PREVIEW_JSON;
  const result = path ? JSON.parse(readFileSync(path, "utf8").replace(/^\uFEFF/, "")) : null;
  const hits = ids.map((source_id, i) => knowledgeHitSchema.parse(result
    ? (i ? result.guides[0] : result.profile)
    : {
        source_id, chunk_id: "test", doc_id: "test", section: "正文", excerpt: titles[i],
        source_type: "user_help", source_url: i === 0 ? product.source : null,
        source_updated_at: product.updatedAt,
        score: 1, matched_terms: 1, keyword_score: null, vector_score: null,
        rank_keyword: null, rank_vector: null,
      }));
  expect(hits.map(h => h.source_id)).toEqual(ids);
  // 商品命中携带万代官方商品页 URL；契约接受它，但证据层不采用（见下一段）。
  expect(hits[0].source_url).toBe(product.source);
  expect(hits.map(h => h.source_updated_at)).toEqual([product.updatedAt, guide.updatedAt]);
  expect(buildEvidence(hits).items).toEqual([]);

  // 仅替换本测试中的来源解析，不扩大线上授权或伪造 /help 子锚点。
  const resolver = vi.spyOn(sources, "authorizedSource").mockImplementation(sourceId => {
    const i = ids.indexOf(sourceId);
    return i < 0 ? null : {
      sourceId, title: titles[i], file: sourceId.slice("docs/models/".length),
      href: sources.HELP_LANDING, approved: true, license: "project", scope: "public-user-help",
    };
  });
  try {
    const { items } = buildEvidence(hits.map(h => ({ ...h, source_url: "https://invalid.example" })));
    const { evidenceMarkers } = buildAnswerContext([], "资料", {
      appendUser: true, evidence: items, renderEvidence: renderEvidenceBlock,
    });
    const audit = buildCitations(items, evidenceMarkers, result?.index ?? "fixture");
    expect(audit.map(a => a.marker)).toEqual(["S1", "S2"]);
    expect(audit.map(a => a.href)).toEqual(["/help", "/help"]);
    expect(normalizeClientCitations(parseStoredCitations(audit)).map(a => a.title)).toEqual(titles);
    resolver.mockRestore();
    expect(parseStoredCitations(audit)).toEqual([]);
  } finally {
    resolver.mockRestore();
  }
});
