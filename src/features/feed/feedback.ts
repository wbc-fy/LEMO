import type { Post } from "@/lib/types";

export type Feedback = { hidden: string[]; muted: string[]; more: string[]; less: string[] };
export const emptyFeedback: Feedback = { hidden: [], muted: [], more: [], less: [] };
export const feedbackKey = (owner: string | null) => "lemo.discover.feedback.v1." + (owner || "guest");

export function readFeedback(key: string): Feedback {
  try {
    const stored = JSON.parse(localStorage.getItem(key) || "{}");
    const copy = { ...emptyFeedback };
    for (const field of Object.keys(copy) as (keyof Feedback)[]) {
      if (Array.isArray(stored[field])) copy[field] = stored[field]
        .filter((value: unknown) => typeof value === "string" && value.length > 0 && value.length <= 120).slice(0, 100);
    }
    return copy;
  } catch { return emptyFeedback; }
}

export function feedbackChange(before: Feedback, field: keyof Feedback, value: string): Feedback {
  const next = { ...before, [field]: [value, ...before[field].filter(id => id !== value)].slice(0, 100) };
  if (field === "more") next.less = before.less.filter(tag => tag !== value);
  if (field === "less") next.more = before.more.filter(tag => tag !== value);
  return next;
}

export function topicWeight(post: Post, feedback: Feedback) {
  if (post.isAd) return 0;
  if (post.tags?.some(tag => feedback.less.includes(tag))) return -10;
  if (post.tags?.some(tag => feedback.more.includes(tag))) return 6;
  return 0;
}
