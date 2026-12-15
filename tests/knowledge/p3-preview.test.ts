import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { buildAnswerContext } from "../../src/lib/agent/context";
import { buildCitations, parseStoredCitations } from "../../src/lib/knowledge/citation-metadata";
import { normalizeClientCitations } from "../../src/lib/knowledge/citation-types";
import { knowledgeHitSchema } from "../../src/lib/knowledge/contracts";
import { buildEvidence, renderEvidenceBlock } from "../../src/lib/knowledge/evidence";
import products from "../../docs/models/batch-1.json";
import manifest from "../../docs/models/pilot.json";

it("P3 隔离引用链按 sourceId 派发模型来源，并保持最终编号与撤权重验", () => {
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
        // Python 侧目前仍写 user_help；服务端证据层必须按 source_id 重新派发。
        source_type: "user_help", source_url: i === 0 ? product.source : null,
        source_updated_at: product.updatedAt,
        score: 1, matched_terms: 1, keyword_score: null, vector_score: null,
        rank_keyword: null, rank_vector: null,
      }));
  expect(hits.map(h => h.source_id)).toEqual(ids);
  // 商品命中携带万代官方商品页 URL；契约接受它，但证据层不采用。
  expect(hits[0].source_url).toBe(product.source);
  expect(hits.map(h => h.source_updated_at)).toEqual([product.updatedAt, guide.updatedAt]);

  // 175 条模型资料已进入正式注册表：不需要测试内伪造解析器。
  const { items } = buildEvidence(hits.map(h => ({ ...h, source_url: "https://invalid.example" })));
  expect(items.map(item => item.sourceType)).toEqual(["model_profile", "model_guide"]);
  expect(items.map(item => item.href)).toEqual([
    "/models/" + product.canonicalId,
    "/models/decal",
  ]);
  expect(items.map(item => item.title)).toEqual(titles);

  const { evidenceMarkers } = buildAnswerContext([], "资料", {
    appendUser: true, evidence: items, renderEvidence: renderEvidenceBlock,
  });
  const audit = buildCitations(items, evidenceMarkers, result?.index ?? "fixture");
  expect(audit.map(a => a.marker)).toEqual(["S1", "S2"]);
  expect(audit.map(a => a.sourceType)).toEqual(["model_profile", "model_guide"]);
  expect(JSON.stringify(audit)).not.toContain("invalid.example");

  const roundTrip = normalizeClientCitations(parseStoredCitations(audit));
  expect(roundTrip.map(a => a.title)).toEqual(titles);
  expect(roundTrip.map(a => a.href)).toEqual(["/models/" + product.canonicalId, "/models/decal"]);
  // 未知来源（历史撤销）不能被二次授权。
  expect(parseStoredCitations([{ ...audit[0], sourceId: "docs/models/profiles/not-authorized.md" }])).toEqual([]);
});
