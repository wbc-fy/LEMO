import { emptyFeedback, topicWeight, type Feedback } from "./feedback";
import type { Post } from "@/lib/types";

export type FeedMode = "推荐" | "最新" | "讨论";
export type FeedTaste = { mode: FeedMode; tag: string };
export const defaultTaste: FeedTaste = { mode: "推荐", tag: "" };

// 以本页最新作品为基准，翻页或重新渲染时不随系统时钟重新洗牌。
export function rankBatch(posts: Post[], { mode, tag }: FeedTaste, feedback = emptyFeedback, previousAuthor?: string) {
  if (mode === "最新") return posts;
  const times = posts.map(post => Date.parse(post.time));
  const newest = times.reduce((max, time) => Number.isFinite(time) ? Math.max(max, time) : max, -Infinity);
  const candidates = posts.map((post, index) => {
    const replies = Math.max(0, post.repliesCount ?? post.comments?.length ?? 0);
    if (mode === "讨论") return { post, score: replies };
    // 比最新作品早两天时互动量按一半计算，缺失时间则不衰减。
    const days = Number.isFinite(times[index]) ? (newest - times[index]) / 86_400_000 : 0;
    const engagement = Math.max(0, post.likes || 0) + 2 * Math.max(0, post.favorites || 0) + 2 * replies;
    const score =
      (tag && post.tags?.includes(tag) ? 12 : 0) +
      Math.log1p(engagement / (1 + days / 2)) +
      2 * (1 - index / posts.length) + topicWeight(post, feedback);
    return { post, score };
  }).sort((a, b) => b.score - a.score);
  if (mode === "讨论") return candidates.map(item => item.post);
  const ordered: Post[] = [];
  while (candidates.length) {
    const previous = ordered.length ? ordered.at(-1)?.authorId : previousAuthor;
    const next = candidates.findIndex(({ post }) => !previous || post.authorId !== previous);
    ordered.push(candidates.splice(Math.max(0, next), 1)[0].post);
  }
  return ordered;
}

// 新一页只排本页，上一页末尾不足 20 条或去重后也不能被重新洗牌。
export function arrangeFeed(mine: Post[], pages: Post[][], taste: FeedTaste, hideAds: boolean, feedback: Feedback = emptyFeedback) {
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
    works.push(...rankBatch(page.filter(take), taste, feedback, works.at(-1)?.authorId));
    for (const post of ads.splice(0)) {
      const slot = Math.max(boundary, nextAd);
      works.splice(slot, 0, post);
      nextAd = slot + 6;
    }
  }
  return works;
}
