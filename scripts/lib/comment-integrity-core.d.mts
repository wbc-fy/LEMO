/** scripts/lib/comment-integrity-core.mjs 的类型声明（vitest/tsc 共用）。 */

export interface CoreComment {
  id?: string;
  legacyId?: string;
  postId?: string;
  targetType?: string;
  postRecord?: string;
  partRecord?: string;
  created?: string;
}

export interface CorePost {
  id?: string;
  legacyId?: string;
  repliesCount?: number;
}

export interface CorePart {
  id?: string;
  commentCount?: number;
  likeCount?: number;
  favoriteCount?: number;
}

export interface CoreSnapshot {
  posts?: CorePost[];
  parts?: CorePart[];
  comments?: CoreComment[];
  likes?: { partId?: string }[];
  favorites?: { partId?: string }[];
}

export type IssueCode =
  | "unknown-target-type"
  | "orphan-target"
  | "ambiguous-target"
  | "relation-missing"
  | "relation-stale"
  | "relation-wrong"
  | "legacy-id-missing"
  | "duplicate-legacy-id"
  | "count-drift";

export interface CoreIssue {
  code: IssueCode;
  severity: "error" | "warn";
  commentId?: string;
  legacyId?: string;
  targetId?: string;
  commentIds?: string[];
  candidates?: string[];
  collection?: "mod_parts" | "posts";
  id?: string;
  field?: string;
  current?: number;
  expected?: number;
  message: string;
}

export interface CoreFix {
  type: "set-relation" | "rekey" | "set-count";
  commentId?: string;
  field?: string;
  value?: string | number;
  legacyId?: string;
  collection?: "mod_parts" | "posts";
  id?: string;
}

export interface CoreSummary {
  comments: number;
  posts: number;
  parts: number;
  errors: number;
  warnings: number;
  fixes: number;
}

export function commentKind(comment: CoreComment): "post" | "mod_part";
export function randomLegacyId(random?: () => number): string;
export function analyzeSnapshot(
  snapshot: CoreSnapshot,
  options?: { random?: () => number }
): { issues: CoreIssue[]; fixes: CoreFix[]; summary: CoreSummary };
export function selectFixes(
  fixes: CoreFix[],
  options?: { allowRekey?: boolean; allowCounts?: boolean }
): CoreFix[];
