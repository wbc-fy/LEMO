import { affinity, defaults, postFeatures, randomScore, type Interests, type Tuning } from "@/lib/discovery";
import { emptyFeedback, topicWeight, type Feedback } from "./feedback";
import type { Post } from "@/lib/types";

export type FeedMode = "推荐" | "最新" | "讨论";
export type FeedTaste = { mode: FeedMode; tag: string };
export const defaultTaste: FeedTaste = { mode: "推荐", tag: "" };

export type FeedContext = {
  seed: number;
  weights: Tuning;
  interests?: Interests;
  favorites?: Set<string>;
  follows?: Set<string>;
};

// 各项均为实际加分，调试页与线上共用。只使用当前批次的收藏建立关联。
export function explainBatch(posts: Post[], { mode, tag }: FeedTaste, feedback = emptyFeedback,
  previousAuthor?: string, context: FeedContext = { seed: 0, weights: defaults }) {
  const { seed, weights, interests, favorites, follows } = context;
  const liked = posts.filter(p => favorites?.has(p.id));
  const authors = new Set(liked.map(p => p.authorId));
  const kits = new Set(liked.map(p => p.kitId).filter(Boolean));
  const times = posts.map(post => Date.parse(post.time));
  const newest = times.reduce((max, t) => Number.isFinite(t) ? Math.max(max, t) : max, -Infinity);
  const candidates = posts.map((post, index) => {
    const replies = Math.max(0, post.repliesCount ?? post.comments?.length ?? 0);
    const days = Number.isFinite(times[index]) ? (newest - times[index]) / 86_400_000 : 0;
    const engagement = Math.max(0, post.likes || 0) + 2 * Math.max(0, post.favorites || 0) + 2 * replies;
    const heat = Math.log1p(engagement / (1 + days / 2)) * weights.heat / 100;
    const freshness = 2 * (1 - index / posts.length) * weights.freshness / 100;
    const interest = (3 * affinity(postFeatures(post), interests) + (follows?.has(post.authorId) ? 2 : 0)
      + (authors.has(post.authorId) || kits.has(post.kitId) ? 1 : 0)) * weights.interest / 100;
    const explicit = (tag && post.tags?.includes(tag) ? 12 : 0) + topicWeight(post, feedback);
    const featured = post.featured ? .8 : 0;
    const score = mode === "讨论" ? replies : heat + freshness + interest + explicit + featured;
    return { post, index, score, heat, freshness, interest, explicit, featured, source: "综合" };
  });
  if (mode === "最新") return candidates;
  candidates.sort((a, b) => b.score - a.score);
  if (mode === "讨论") return candidates;
  const ordered: typeof candidates = [];
  // 每十个位置保留两个新品位，探索比例按累计目标分配，优先遵守作者打散和负反馈。
  let explored = 0;
  while (candidates.length) {
    const previous = ordered.at(-1)?.post.authorId ?? previousAuthor;
    const different = candidates.filter(c => !previous || c.post.authorId !== previous);
    const pool = different.length ? different : candidates;
    const eligible = pool.filter(c => c.explicit >= 0);
    let next = pool[0];
    const slot = ordered.length + 1;
    if (eligible.length && slot % 5 === 3) {
      next = eligible.reduce((a,b) => a.index < b.index ? a : b);
      next.source = "新帖";
    } else if (eligible.length && Math.round(slot * weights.explore / 100) > explored) {
      next = eligible.reduce((a,b) => randomScore(seed, a.post.id) > randomScore(seed, b.post.id) ? a : b);
      next.source = "探索";
      explored++;
    }
    ordered.push(next);
    candidates.splice(candidates.indexOf(next), 1);
  }
  return ordered;
}

export function rankBatch(posts: Post[], taste: FeedTaste, feedback = emptyFeedback, previousAuthor?: string, context?: FeedContext) {
  return explainBatch(posts, taste, feedback, previousAuthor, context).map(row => row.post);
}

// 新一页只排本页，上一页末尾不足 20 条或去重后也不能被重新洗牌。
export function arrangeFeed(mine: Post[], pages: Post[][], taste: FeedTaste, hideAds: boolean, feedback: Feedback = emptyFeedback, context?: FeedContext) {
  const seen = new Set<string>();
  const ads: Post[] = [];
  const take = (post: Post) => {
    if (!post?.id || seen.has(post.id)) return false;
    seen.add(post.id);
    if (taste.mode === "推荐" && (feedback.hidden.includes(post.id) || feedback.muted.includes(post.authorId))) return false;
    if (!post.isAd) return true;
    if (!hideAds) ads.push(post);
    return false;
  };
  const works = mine.filter(take);
  let nextAd = 4;
  for (const page of pages) {
    const boundary = works.length;
    works.push(...rankBatch(page.filter(take), taste, feedback, works.at(-1)?.authorId, context));
    for (const post of ads.splice(0)) {
      const slot = Math.max(boundary, nextAd);
      works.splice(slot, 0, post);
      nextAd = slot + 6;
    }
  }
  return works;
}
