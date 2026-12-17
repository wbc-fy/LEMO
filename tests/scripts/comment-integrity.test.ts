import { describe, expect, it } from "vitest";

import {
  analyzeSnapshot,
  commentKind,
} from "../../scripts/lib/comment-integrity-core.mjs";
import type { CoreIssue, CoreSnapshot } from "../../scripts/lib/comment-integrity-core.mjs";

const codes = (issues: CoreIssue[]) => issues.map((issue) => issue.code);

describe("commentKind", () => {
  it("空串按历史帖子处理，未知类型不关联到任何目标", () => {
    expect(commentKind({})).toBe("post");
    expect(commentKind({ targetType: "" })).toBe("post");
    expect(commentKind({ targetType: "post" })).toBe("post");
    expect(commentKind({ targetType: "mod_part" })).toBe("mod_part");
    expect(commentKind({ targetType: "weird" })).toBeUndefined();
  });
});

describe("analyzeSnapshot", () => {
  it("干净快照不报问题", () => {
    const snapshot: CoreSnapshot = {
      posts: [{ id: "p1", legacyId: "L1", repliesCount: 1 }],
      kits: [{ id: "k1" }],
      parts: [{ id: "m1", commentCount: 1, likeCount: 1, favoriteCount: 0 }],
      comments: [
        { id: "c3", legacyId: "x3", postId: "k1", targetType: "kit", kitRecord: "k1" },
        { id: "c1", legacyId: "x1", postId: "L1", targetType: "post", postRecord: "p1", partRecord: "" },
        { id: "c2", legacyId: "x2", postId: "m1", targetType: "mod_part", postRecord: "", partRecord: "m1" },
      ],
      likes: [{ partId: "m1" }],
      favorites: [],
    };
    const { issues } = analyzeSnapshot(snapshot);
    expect(issues).toHaveLength(0);
  });

  it("报告缺失关系、歧义和孤儿评论", () => {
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
    const { issues } = analyzeSnapshot(snapshot);
    expect(codes(issues)).toContain("relation-missing");
    expect(codes(issues)).toContain("ambiguous-target");
    expect(codes(issues)).toContain("orphan-target");
    expect(issues.find((issue) => issue.code === "relation-missing")?.message).toContain("p1");
    expect(codes(issues).filter((code) => code === "ambiguous-target")).toHaveLength(1);
  });

  it("列出共用 legacyId 的所有评论", () => {
    const snapshot: CoreSnapshot = {
      posts: [{ id: "p1", legacyId: "L1", repliesCount: 2 }],
      parts: [],
      comments: [
        { id: "a", legacyId: "same", postId: "L1", targetType: "post", postRecord: "p1" },
        { id: "b", legacyId: "same", postId: "L1", targetType: "post", postRecord: "p1" },
      ],
      likes: [],
      favorites: [],
    };
    const { issues } = analyzeSnapshot(snapshot);
    const duplicate = issues.find((issue) => issue.code === "duplicate-legacy-id");
    expect(duplicate?.commentIds).toEqual(["a", "b"]);
  });

  it("目标类型与关系列不一致时报告两张关系列的差异", () => {
    const snapshot: CoreSnapshot = {
      posts: [{ id: "p1", legacyId: "L1", repliesCount: 0 }],
      parts: [{ id: "m1", commentCount: 0, likeCount: 0, favoriteCount: 0 }],
      comments: [
        { id: "c1", legacyId: "x1", postId: "L1", targetType: "post", postRecord: "", partRecord: "m1" },
      ],
      likes: [],
      favorites: [],
    };
    const { issues } = analyzeSnapshot(snapshot);
    expect(codes(issues)).toContain("relation-wrong");
    expect(codes(issues)).toContain("relation-missing");
  });

  it("按已绑定关系聚合计数并报告漂移", () => {
    const snapshot: CoreSnapshot = {
      posts: [{ id: "p1", legacyId: "L1", repliesCount: 9 }],
      parts: [{ id: "m1", commentCount: 7, likeCount: 0, favoriteCount: 0 }],
      comments: [
        { id: "c1", legacyId: "x1", postId: "L1", targetType: "post", postRecord: "p1" },
        { id: "c2", legacyId: "x2", postId: "m1", targetType: "mod_part" },
        { id: "c3", legacyId: "x3", postId: "L1", targetType: "unknown", postRecord: "p1" },
      ],
      likes: [],
      favorites: [],
    };
    const { issues } = analyzeSnapshot(snapshot);
    const drifts = issues.filter((issue) => issue.code === "count-drift");
    expect(drifts).toMatchObject([{ expected: 0, current: 7 }, { expected: 1, current: 9 }]);
    expect(codes(issues)).toContain("unknown-target-type");
  });

  it("报告缺 legacyId 的评论", () => {
    const snapshot: CoreSnapshot = {
      posts: [],
      parts: [],
      comments: [{ id: "c1", legacyId: "", postId: "x", targetType: "post", postRecord: "" }],
      likes: [],
      favorites: [],
    };
    const { issues } = analyzeSnapshot(snapshot);
    expect(codes(issues)).toContain("legacy-id-missing");
  });
});
