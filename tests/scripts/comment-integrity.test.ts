import { describe, expect, it } from "vitest";

import {
  analyzeSnapshot,
  commentKind,
  randomLegacyId,
  selectFixes,
} from "../../scripts/lib/comment-integrity-core.mjs";
import type { CoreIssue, CoreSnapshot } from "../../scripts/lib/comment-integrity-core.mjs";

const codes = (issues: CoreIssue[]) => issues.map((issue) => issue.code);

describe("commentKind", () => {
  it("空串与未知值按 post 解析，mod_part 单独识别", () => {
    expect(commentKind({})).toBe("post");
    expect(commentKind({ targetType: "" })).toBe("post");
    expect(commentKind({ targetType: "post" })).toBe("post");
    expect(commentKind({ targetType: "mod_part" })).toBe("mod_part");
    expect(commentKind({ targetType: "weird" })).toBe("post");
  });
});

describe("randomLegacyId", () => {
  it("生成 24 位小写字母数字", () => {
    const id = randomLegacyId(() => 0.42);
    expect(id).toHaveLength(24);
    expect(id).toMatch(/^[a-z0-9]{24}$/);
  });
});

describe("analyzeSnapshot", () => {
  it("干净快照不报问题", () => {
    const snapshot: CoreSnapshot = {
      posts: [{ id: "p1", legacyId: "L1", repliesCount: 1 }],
      parts: [{ id: "m1", commentCount: 1, likeCount: 1, favoriteCount: 0 }],
      comments: [
        { id: "c1", legacyId: "x1", postId: "L1", targetType: "post", postRecord: "p1", partRecord: "" },
        { id: "c2", legacyId: "x2", postId: "m1", targetType: "mod_part", postRecord: "", partRecord: "m1" },
      ],
      likes: [{ partId: "m1" }],
      favorites: [],
    };
    const { issues, fixes } = analyzeSnapshot(snapshot);
    expect(issues).toHaveLength(0);
    expect(fixes).toHaveLength(0);
  });

  it("关系列缺失时给出 set-relation 修复；歧义与孤儿只报不修", () => {
    const snapshot: CoreSnapshot = {
      posts: [
        { id: "p1", legacyId: "L1", repliesCount: 0 },
        { id: "p2", legacyId: "DUP", repliesCount: 0 },
        { id: "p3", legacyId: "DUP", repliesCount: 0 },
      ],
      parts: [],
      comments: [
        { id: "c1", legacyId: "x1", postId: "L1", targetType: "post", postRecord: "", partRecord: "" },
        { id: "c2", legacyId: "x2", postId: "DUP", targetType: "post", postRecord: "", partRecord: "" },
        { id: "c3", legacyId: "x3", postId: "missing", targetType: "post", postRecord: "", partRecord: "" },
      ],
      likes: [],
      favorites: [],
    };
    const { issues, fixes } = analyzeSnapshot(snapshot);
    expect(codes(issues)).toContain("relation-missing");
    expect(codes(issues)).toContain("ambiguous-target");
    expect(codes(issues)).toContain("orphan-target");
    expect(fixes).toEqual([
      { type: "set-relation", commentId: "c1", field: "postRecord", value: "p1" },
    ]);
    expect(codes(issues).filter((code) => code === "ambiguous-target")).toHaveLength(1);
  });

  it("重复 legacyId 保留最早一条，其余重换标识", () => {
    const snapshot: CoreSnapshot = {
      posts: [{ id: "p1", legacyId: "L1", repliesCount: 2 }],
      parts: [],
      comments: [
        { id: "a", legacyId: "same", postId: "L1", targetType: "post", postRecord: "p1", created: "2026-01-01T00:00:00Z" },
        { id: "b", legacyId: "same", postId: "L1", targetType: "post", postRecord: "p1", created: "2026-01-02T00:00:00Z" },
      ],
      likes: [],
      favorites: [],
    };
    const { issues, fixes } = analyzeSnapshot(snapshot, { random: () => 0.11 });
    const duplicate = issues.find((issue) => issue.code === "duplicate-legacy-id");
    expect(duplicate?.commentIds).toEqual(["a", "b"]);
    const rekeyFixes = fixes.filter((fix) => fix.type === "rekey");
    expect(rekeyFixes).toHaveLength(1);
    expect(rekeyFixes[0]).toMatchObject({ type: "rekey", commentId: "b" });
    expect(String(rekeyFixes[0].legacyId)).toHaveLength(24);
  });

  it("目标类型与关系列不一致时两边都报，并清掉错误的一侧", () => {
    const snapshot: CoreSnapshot = {
      posts: [{ id: "p1", legacyId: "L1", repliesCount: 0 }],
      parts: [{ id: "m1", commentCount: 0, likeCount: 0, favoriteCount: 0 }],
      comments: [
        { id: "c1", legacyId: "x1", postId: "L1", targetType: "post", postRecord: "", partRecord: "m1" },
      ],
      likes: [],
      favorites: [],
    };
    const { issues, fixes } = analyzeSnapshot(snapshot);
    expect(codes(issues)).toContain("relation-wrong");
    expect(codes(issues)).toContain("relation-missing");
    expect(fixes).toEqual(
      expect.arrayContaining([
        { type: "set-relation", commentId: "c1", field: "partRecord", value: "" },
        { type: "set-relation", commentId: "c1", field: "postRecord", value: "p1" },
      ])
    );
  });

  it("计数派生列漂移会给出 set-count，且默认不被 selectFixes 选中", () => {
    const snapshot: CoreSnapshot = {
      posts: [{ id: "p1", legacyId: "L1", repliesCount: 9 }],
      parts: [{ id: "m1", commentCount: 7, likeCount: 0, favoriteCount: 0 }],
      comments: [
        { id: "c1", legacyId: "x1", postId: "L1", targetType: "post", postRecord: "p1" },
      ],
      likes: [],
      favorites: [],
    };
    const { issues, fixes } = analyzeSnapshot(snapshot);
    const drifts = issues.filter((issue) => issue.code === "count-drift");
    expect(drifts.length).toBe(2);
    const countFixes = fixes.filter((fix) => fix.type === "set-count");
    expect(countFixes).toHaveLength(2);
    expect(selectFixes(fixes)).toHaveLength(0);
    expect(selectFixes(fixes, { allowCounts: true })).toHaveLength(2);
  });

  it("缺 legacyId 的评论会被重换标识", () => {
    const snapshot: CoreSnapshot = {
      posts: [],
      parts: [],
      comments: [{ id: "c1", legacyId: "", postId: "x", targetType: "post", postRecord: "" }],
      likes: [],
      favorites: [],
    };
    const { issues, fixes } = analyzeSnapshot(snapshot, { random: () => 0 });
    expect(codes(issues)).toContain("legacy-id-missing");
    expect(fixes).toEqual([
      { type: "rekey", commentId: "c1", legacyId: "a".repeat(24) },
    ]);
  });
});
