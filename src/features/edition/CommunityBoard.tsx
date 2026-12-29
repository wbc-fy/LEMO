import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import Button from "@/components/ui/Button";
import { copyText } from "@/lib/utils";
import { IconEdit, IconMail, IconShield, IconUser } from "@/components/ui/Icons";
import { EmptyState, ErrorBox } from "@/components/ui/States";
import TabsPanels from "@/components/ui/TabsPanels";
import { useToast } from "@/components/ui/Toast";
import BoardComposer, { type Draft, type Write } from "./BoardComposer";
import { BlockAction, Discussion, Letter, ReviewQueue, type Actions, type Feed } from "./BoardEntries";
import { domesticUrl, observePublications, publicationTransport, publicationVersion, type Session } from "@/lib/edition/session";
import { PublicationNotes } from "./PublicationNotes";

type BoardProps = {
  session: Session;
  request: <T>(path: string, body?: unknown) => Promise<T>;
};

const tabs = [
  { key: "forum", label: "帖子" },
  { key: "mail", label: "私信" },
  { key: "blocked", label: "黑名单" },
];

/** 切号时由上层连同抽屉一起销毁，草稿、私信和审核记录只保存在当前页面。 */
export default function CommunityBoard({ session, request }: BoardProps) {
  const me = session.subject;
  const toast = useToast();
  const [tab, setTab] = useState("forum");
  const revision = useSyncExternalStore(observePublications, publicationVersion, () => 0);
  const canRead = !!publicationTransport();
  const sections = [...tabs];
  if (canRead) sections.splice(1, 0, { key: "notes", label: "笔记" });
  if (session.admin) sections.push({ key: "review", label: "审核" });
  const [feed, setFeed] = useState<Feed>();
  const [error, setError] = useState("");
  const [draft, setDraft] = useState<Draft>();
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const active = useRef(false);
  const version = useRef(0);
  const writing = useRef(false);

  const refresh = useCallback(async () => {
    const current = ++version.current;
    setRefreshing(true);
    try {
      const next = await request<Feed>("/v1/feed");
      if (version.current !== current) return;
      setFeed(next);
      setError("");
    } catch (reason) {
      if (version.current !== current) return;
      setError(reason instanceof Error ? reason.message : "请检查网络连接后再试");
    } finally {
      if (version.current === current) setRefreshing(false);
    }
  }, [request]);

  useEffect(() => {
    active.current = true;
    void refresh();
    return () => {
      active.current = false;
      version.current++;
    };
  }, [refresh]);

  const write: Write = async (path, data, success) => {
    if (writing.current || !active.current) return false;
    writing.current = true;
    setBusy(true);
    try {
      await request(path, data);
      if (!active.current) return false;
      toast.show(success);
      // 写入已经收到回执。后续刷新失败时只重试读取，避免重复发送。
      void refresh();
      return true;
    } catch (reason) {
      if (active.current) toast.show(reason instanceof Error ? reason.message : "操作未确认，请刷新核对", "error");
      return false;
    } finally {
      writing.current = false;
      if (active.current) setBusy(false);
    }
  };

  async function copyId() {
    if (await copyText(me)) toast.show("已复制社区号");
    else toast.show("请选中完整社区号手动复制", "info");
  }

  const actions: Actions = { me, busy, blocked: feed?.blocked ?? [], compose: setDraft, write };
  function toolbar(create?: "post" | "message") {
    return (
      <>
        <div className="lm-row--between lm-board__toolbar">
          <Button variant="secondary" disabled={busy || refreshing} onClick={refresh}>
            {refreshing ? "刷新中" : "刷新"}
          </Button>
          {create && (
            <Button disabled={busy || !feed} icon={create === "post" ? <IconEdit size={17} /> : <IconMail size={17} />}
              onClick={() => setDraft({ type: create })}>
              {create === "post" ? "发帖" : "写私信"}
            </Button>
          )}
        </div>
        {error ? <ErrorBox title={feed ? "刷新失败，仍显示上次内容" : "暂时无法加载论坛"}
          desc={error} onRetry={refreshing ? undefined : refresh} /> :
          !feed && <p className="lm-meta" role="status">正在加载论坛…</p>}
      </>
    );
  }

  return (
    <section aria-label="论坛" className="lm-board">
      <aside className="lm-card lm-board__identity" aria-label="社区账号">
        <div className="lm-row--between">
          <strong className="lm-row"><IconUser size={17} />我的社区号</strong>
          <Button size="sm" variant="soft" onClick={copyId}>复制</Button>
        </div>
        <span className="lm-board__caption lm-board__number">{me}</span>
        <p className="lm-board__caption lm-board__help">把社区号分享给模友，对方就能给你发私信。</p>
        <a className="lm-btn lm-btn--soft lm-board__manage" href={domesticUrl("/community?manage=1")}>
          <IconShield size={17} />管理授权
        </a>
      </aside>
      <TabsPanels tabs={sections}
        activeKey={tab === "notes" && !canRead ? "forum" : tab} onChange={setTab} className="lm-board__tabs" panels={{
          notes: canRead && <PublicationNotes key={revision} active={tab === "notes"} />,
          forum: (
            <div className="lm-col lm-col--loose">
              {toolbar("post")}
              {feed?.posts.map(post => <Discussion key={post.id} post={post} actions={actions} />)}
              {feed && !feed.posts.length && <EmptyState text="还没有帖子，聊聊最近在做的模型吧" />}
            </div>
          ),
          mail: (
            <div className="lm-col lm-col--loose">
              {toolbar("message")}
              {feed?.messages.slice().reverse().map(entry => <Letter key={entry.id} entry={entry} actions={actions} />)}
              {feed && !feed.messages.length && <EmptyState icon={<IconMail size={40} />}
                text="还没有私信。可以从帖子联系模友，也可以输入对方的社区号。" />}
            </div>
          ),
          blocked: (
            <div className="lm-col lm-col--loose">
              {toolbar()}
              {feed?.blocked.map(peer => (
                <div key={peer} className="lm-card lm-card--pad lm-row--between">
                  <span className="lm-board__caption">{peer}</span>
                  <BlockAction actions={actions} peer={peer} />
                </div>
              ))}
              {feed && !feed.blocked.length && <EmptyState icon={<IconShield size={40} />}
                text="黑名单为空。拉黑后，双方将无法互发私信。" />}
            </div>
          ),
          review: session.admin && <div className="lm-col lm-col--loose">
            {toolbar()}
            {feed && <ReviewQueue feed={feed} actions={actions} />}
          </div>,
        }} />
      {draft && <BoardComposer draft={draft} subject={me} busy={busy} write={write}
        onClose={() => setDraft(undefined)} />}
    </section>
  );
}
