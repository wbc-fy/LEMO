import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { coverDigest, coverPath, parsePublicCovers } from "../src/lib/publicKitCovers";
import { pictureBank } from "../src/lib/knowledge/clip";

vi.mock("server-only", () => ({}));

// 候选清单只用于离线复核，不能从这里切换线上图库。
const candidateDigest = "146ffca91ae963a1ed6f53d32ff319ba9b5e7f45c87be0775836c1004976b79a";
type Evidence = { file: string; publicDisplay: boolean | null; evidence: string };

function missing(files: string[], records: Evidence[], bank?: { has(file: string): boolean }) {
  const approved = new Set(records.filter(r =>
    r.publicDisplay === true && typeof r.evidence === "string" && r.evidence.trim()
  ).map(r => r.file));
  return {
    rights: files.filter(f => !approved.has(f)).length,
    vectors: bank ? files.filter(f => !bank.has(f)).length : null,
  };
}

it("同款换图须逐文件重验公开授权和向量，区分未挂载和空库", () => {
  const old = "abcdefghijklmno-1234567890abcdefabcd.jpg";
  const next = old.replace("123", "456");
  const record = { file: old, publicDisplay: true, evidence: "A1" };
  expect(missing([next], [record])).toEqual({ rights: 1, vectors: null });
  expect(missing([next], [{ ...record, file: next, evidence: " " }], new Set([old])))
    .toEqual({ rights: 1, vectors: 1 });
  expect(missing([next], [{ ...record, file: next, publicDisplay: false }], new Set()))
    .toEqual({ rights: 1, vectors: 1 });
  expect(missing([old], [record], new Set([old]))).toEqual({ rights: 0, vectors: 0 });
});

const candidate = process.env.LEMO_GALLERY_CANDIDATE;
if (candidate) {
  it("用发布解析器核对高清候选批次与现行型号、授权记录及 CLIP 文件名", async () => {
    const before = parsePublicCovers(readFileSync(process.env.LEMO_GALLERY_BASE!, "utf8"), coverDigest);
    const after = parsePublicCovers(readFileSync(candidate, "utf8"), candidateDigest);
    for (const [id, row] of Object.entries(before)) {
      expect(after[id]?.identity, id).toEqual(row.identity);
    }
    const rows = Object.values(after);
    const files = rows.flatMap(row => [row.image, ...(row.gallery ?? [])])
      .map(image => image.slice(coverPath.length));
    expect(rows.length).toBe(883);
    expect(rows.filter(row => row.gallery?.length).length).toBe(850);
    expect(new Set(files).size).toBe(3943);
    const review = process.env.LEMO_GALLERY_REVIEW;
    const records: Evidence[] = review ? JSON.parse(readFileSync(review, "utf8")) : [];
    const gaps = missing(files, records, await pictureBank());
    console.info("候选批次核对完成，待核授权数与缺少向量数（null 表示向量库不可用）", gaps);
    expect(gaps, "发布资料未齐，保持现行图库").toEqual({ rights: 0, vectors: 0 });
  }, 30_000);
}
