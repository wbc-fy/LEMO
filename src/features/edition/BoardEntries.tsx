import { useState } from "react";
import { confirmAction } from "@/components/ui/ActionDialog";
import Button from "@/components/ui/Button";
import { IconComment, IconMail } from "@/components/ui/Icons";
import { EmptyState } from "@/components/ui/States";
import { timeAgo } from "@/lib/utils";
import type { Draft, Kind, Write } from "./BoardComposer";

type Entry = {
  id: number;
  author: string;
  body: string;
  created: number;
  recipient?: string;
  status?: "pending" | "published" | "hidden";
};

type Post = Entry & { title: string; comments: Entry[] };
type Report = { id: number; kind: Kind; target: number; body: string; excerpt?: string; status?: Entry["status"] };

export type Feed = { pendingComments?: (Entry & { kind: string; target: string })[]; posts: Post[]; messages: Entry[]; blocked: string[]; reports: Report[] };

export type Actions = {
  me: string;
  blocked: string[];
  busy: boolean;
  compose: (draft: Draft) => void;
  write: Write;
};

const kindLabel = { post: "帖子", comment: "评论", message: "私信" };

export function memberLabel(id: string) {
  return "模友 " + id.slice(0, 6) + "…" + id.slice(-4);
}

export function BlockAction({ peer, actions }: { peer: string; actions: Actions }) {
  const blocked = actions.blocked.includes(peer);
  const action = blocked ? "解除拉黑" : "拉黑";
  async function change() {
    const detail = blocked ? "解除后，你们可以再次互发私信。" : "拉黑后，你们将无法互发私信。";
    if (await confirmAction(action + memberLabel(peer), detail)) {
      await actions.write("/v1/block", { subject: peer, blocked: !blocked }, blocked ? "已解除拉黑" : "已拉黑");
    }
  }
  return <Button variant="soft" size="sm" disabled={actions.busy} onClick={change}>{action}</Button>;
}

function EntryView({ entry, kind, actions, post }: {
  entry: Entry; kind: Kind; actions: Actions; post?: Post;
}) {
  const { me, blocked, busy, compose, write } = actions;
  const { id, author, created, recipient, status } = entry;
  const own = author === me;
  const peer = kind === "message" && own ? recipient : author;
  const hidden = status === "hidden";
  const name = own ? "我" : memberLabel(author);

  async function remove() {
    if (await confirmAction("撤回" + kindLabel[kind], "撤回后将不再展示，确定继续吗？")) {
      await write("/v1/remove", { kind, target: id }, "已撤回");
    }
  }

  return (
    <div className="lm-col">
      <div className="lm-board__row lm-board__caption">
        <strong>{own && recipient ? "发给 " + memberLabel(recipient) : name}</strong>
        <span>{timeAgo(new Date(created).toISOString())}</span>
        {status === "pending" && <span className="lm-badge lm-badge--warning">待审核</span>}
        {hidden && <span className="lm-tag">已隐藏</span>}
      </div>
      {post && !hidden && <h3 className="lm-section-title">{post.title}</h3>}
      {!hidden && <p className="lm-board__text">{entry.body}</p>}
      {!hidden && (status !== "pending" || own) && (
        <div className="lm-board__row lm-board__actions">
          {post && status === "published" && (
            <Button variant="soft" size="sm" icon={<IconComment size={16} />} disabled={busy}
              onClick={() => compose({ type: "comment", postId: id, title: post.title })}>写评论</Button>
          )}
          {peer && peer !== me && !blocked.includes(peer) && (
            <Button variant="soft" size="sm" icon={<IconMail size={16} />} disabled={busy}
              onClick={() => compose({ type: "message", recipient: peer })}>
              {kind === "message" ? (own ? "继续写" : "回复") : "私信"}
            </Button>
          )}
          {!own && (
            <Button variant="soft" size="sm" disabled={busy}
              onClick={() => compose({ type: "report", kind, target: id })}>举报</Button>
          )}
          {peer && peer !== me && <BlockAction actions={actions} peer={peer} />}
          {own && kind !== "message" && <Button variant="soft" size="sm" disabled={busy} onClick={remove}>撤回</Button>}
        </div>
      )}
    </div>
  );
}

export function Discussion({ post, actions }: { post: Post; actions: Actions }) {
  const [expanded, setExpanded] = useState(false);
  const comments = post.comments;
  return (
    <article className="lm-card lm-card--pad lm-col lm-board__entry">
      <EntryView entry={post} post={post} kind="post" actions={actions} />
      {post.status === "published" && comments.length > 0 && (
        <div className="lm-col lm-board__replies">
          {(expanded ? comments : comments.slice(-2)).map(comment => (
            <EntryView key={comment.id} entry={comment} kind="comment" actions={actions} />
          ))}
          {comments.length > 2 && (
            <Button variant="secondary" size="sm" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
              {expanded ? "收起评论" : "展开 " + comments.length + " 条评论"}
            </Button>
          )}
        </div>
      )}
    </article>
  );
}

export function Letter({ entry, actions }: { entry: Entry; actions: Actions }) {
  return (
    <article className="lm-card lm-card--pad lm-board__entry">
      <EntryView entry={entry} kind="message" actions={actions} />
    </article>
  );
}

export function ReviewQueue({ feed, actions }: { feed: Feed; actions: Actions }) {
  const pending = feed.posts.flatMap(post => [
    { kind: "post" as const, entry: post, title: post.title },
    ...post.comments.map(entry => ({ kind: "comment" as const, entry, title: post.title })),
  ]).filter(item => item.entry.status === "pending");

  for (const entry of feed.pendingComments ?? []) {
    pending.push({ kind: "comment", entry, title: "站内评论 · " + entry.target });
  }

  async function review(kind: Kind | "report", target: number, action: "publish" | "hide" | "resolve") {
    const label = { publish: "通过审核", hide: "隐藏内容", resolve: "办结举报" }[action];
    const message = {
      publish: "该内容将对社区用户公开。", hide: "该内容将停止展示。", resolve: "确认已核查并处理此举报。"
    }[action];
    if (await confirmAction(label, message)) await actions.write("/v1/moderate", { kind, target, action }, "处理已完成");
  }

  if (!pending.length && !feed.reports.length) return <EmptyState text="暂无待审内容或举报" />;
  return (
    <>
      {feed.reports.map(report => (
        <article className="lm-card lm-card--pad lm-col lm-board__entry" key={"report-" + report.id}>
          <h3 className="lm-section-title">{kindLabel[report.kind]}举报 · #{report.target}</h3>
          <p className="lm-board__text">{report.body}</p>
          <p className="lm-board__replies lm-board__text">{report.excerpt || "当前没有可供核对的原文"}</p>
          <div className="lm-board__row">
            {report.status === "hidden" ? <span className="lm-tag">内容已隐藏</span> :
              <Button size="sm" variant="danger" disabled={actions.busy}
                onClick={() => review(report.kind, report.target, "hide")}>隐藏内容</Button>}
            <Button size="sm" variant="secondary" disabled={actions.busy}
              onClick={() => review("report", report.id, "resolve")}>办结举报</Button>
          </div>
        </article>
      ))}
      {pending.map(({ kind, entry, title }) => (
        <article className="lm-card lm-card--pad lm-col lm-board__entry" key={kind + entry.id}>
          <div className="lm-board__caption">{kindLabel[kind]}待审核 · {memberLabel(entry.author)}</div>
          <h3 className="lm-section-title">{title}</h3>
          <p className="lm-board__text">{entry.body}</p>
          <div className="lm-board__row">
            <Button size="sm" variant="secondary" disabled={actions.busy}
              onClick={() => review(kind, entry.id, "publish")}>通过审核</Button>
            <Button size="sm" variant="danger" disabled={actions.busy}
              onClick={() => review(kind, entry.id, "hide")}>隐藏内容</Button>
          </div>
        </article>
      ))}
    </>
  );
}
