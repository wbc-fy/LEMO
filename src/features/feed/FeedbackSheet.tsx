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
  const reason = post.isAd ? "推广" :
    tag && topics.includes(tag) ? "已选话题 #" + tag :
    topicWeight(post, feedback) > 0 ? "已选「多看」的话题" :
    null;
  return <Sheet open title="调整推荐" onClose={close}>
    <div className="lm-flow-tools">
      <b className="lm-flow-wrap">{post.title}</b>
      {reason && <p className="lm-meta lm-flow-wrap">{reason}</p>}
      <button className="lm-list-item" onClick={() => choose("hidden", post.id)}>不感兴趣</button>
      {!post.isAd && post.authorId && <button className="lm-list-item" onClick={() => choose("muted", post.authorId)}>不再推荐这位作者</button>}
      {!post.isAd && topics.map(topic => <div key={topic} className="lm-flow-row">
        <span className="lm-feedback-tag lm-ellipsis-1">#{topic}</span>
        <button aria-pressed={feedback.more.includes(topic)} onClick={() => choose("more", topic)}>多看</button>
        <button aria-pressed={feedback.less.includes(topic)} onClick={() => choose("less", topic)}>少看</button>
      </div>)}
    </div>
  </Sheet>;
}
