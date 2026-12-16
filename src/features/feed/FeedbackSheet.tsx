"use client";

import Sheet from "@/components/ui/Sheet";
import type { Post } from "@/lib/types";
import { topicWeight, type Feedback } from "./feedback";

export default function FeedbackSheet({ post, feedback, tag, choose, close }: {
  post: Post;
  feedback: Feedback;
  tag: string;
  choose: (field: keyof Feedback, value: string) => void;
  close: () => void;
}) {
  const topics = [...new Set(post.tags?.filter(Boolean))].slice(0, 4);
  const reason = post.isAd ? "这是标注过的推广内容，不参与推荐打分。" :
    tag && topics.includes(tag) ? "匹配你优先选择的话题 #" + tag :
    topicWeight(post, feedback) > 0 ? "匹配你希望多看的话题。" :
    "按发布时间、点赞、收藏和讨论选取，并尽量错开同一作者。";
  return <Sheet open title="调整推荐" onClose={close}>
    <div className="lm-flow-tools">
      <b className="lm-flow-wrap">{post.title}</b>
      <p className="lm-meta lm-flow-wrap">{reason}</p>
      <button className="lm-list-item" onClick={() => choose("hidden", post.id)}>不感兴趣，隐藏这篇</button>
      {!post.isAd && post.authorId && <button className="lm-list-item" onClick={() => choose("muted", post.authorId)}>不再推荐这位作者</button>}
      {!post.isAd && topics.map(topic => <div key={topic} className="lm-flow-row">
        <span className="lm-feedback-tag lm-ellipsis-1">#{topic}</span>
        <button aria-pressed={feedback.more.includes(topic)} onClick={() => choose("more", topic)}>多看</button>
        <button aria-pressed={feedback.less.includes(topic)} onClick={() => choose("less", topic)}>少看</button>
      </div>)}
      <p className="lm-meta">只调整本机的推荐排序，不影响最新、讨论和关注。可在设置中重置。</p>
    </div>
  </Sheet>;
}
