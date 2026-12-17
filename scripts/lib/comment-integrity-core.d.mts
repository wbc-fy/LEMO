/** scripts/lib/comment-integrity-core.mjs 的类型声明（vitest/tsc 共用）。 */

export interface CoreComment {
  id?: string;
  legacyId?: string;
  postId?: string;
  targetType?: string;
  postRecord?: string;
  kitRecord?: string;
  partRecord?: string;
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
  kits?: { id: string }[];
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

export interface CoreSummary {
  comments: number;
  posts: number;
  parts: number;
  errors: number;
  warnings: number;
}

export function commentKind(comment: CoreComment): "post" | "mod_part" | "kit" | undefined;
export function analyzeSnapshot(snapshot: CoreSnapshot): { issues: CoreIssue[]; summary: CoreSummary };
