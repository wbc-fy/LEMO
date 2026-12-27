"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import Button from "@/components/ui/Button";
import { EmptyState, ErrorBox, SkeletonRows } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { archiveContact, readArchive, type ArchiveCursor, type ArchiveItem } from "@/lib/edition/archive";
import { pb, sessionUserId } from "@/lib/pocketbase";
import { parsePBDate } from "@/lib/utils";

const subscribe = (notify: () => void) => pb().authStore.onChange(notify);

export default function Archive({ owner, active }: { owner: string | null; active: boolean }) {
  const current = useSyncExternalStore(subscribe, sessionUserId, () => null);
  if (!owner || owner !== current) return <EmptyState text="账号已变化，请重新选择历史私信" />;
  return <History key={owner} owner={owner} active={active} />;
}

function History({ owner, active }: { owner: string; active: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [items, setItems] = useState<ArchiveItem[]>([]);
  const [query, setQuery] = useState<{ before?: ArchiveCursor }>({});
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [opening, setOpening] = useState("");
  const contactVersion = useRef(0);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setLoading(true);
    setError(false);
    void readArchive(owner, signal, query.before).then(page => {
      if (signal.aborted || sessionUserId() !== owner) return;
      setItems(previous => [...previous, ...page.items]);
      setMore(page.hasMore);
    }).catch(() => {
      if (!signal.aborted) setError(true);
    }).finally(() => {
      if (!signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [owner, query]);

  useEffect(() => {
    if (!active) setOpening("");
    return () => { contactVersion.current++; };
  }, [active]);

  async function contact(item: ArchiveItem) {
    if (!active || opening) return;
    const version = ++contactVersion.current;
    const valid = () => version === contactVersion.current && sessionUserId() === owner;
    setOpening(item.id);
    try {
      const subject = await archiveContact(owner, item.peerId);
      if (!valid()) return;
      if (subject) router.push("/messages/" + subject);
      else toast.show("对方暂未开通国际版，无法发送新私信", "info");
    } catch {
      if (valid()) toast.show("暂时无法联系这位模友，请稍后重试", "error");
    } finally {
      if (valid()) setOpening("");
    }
  }

  if (!items.length) {
    if (loading) return <SkeletonRows count={4} />;
    if (error) return <ErrorBox title="历史私信加载失败" desc="请检查网络连接后重试。" onRetry={() => setQuery({})} />;
    return <EmptyState text="国内版还没有历史私信" />;
  }
  const last = items[items.length - 1];
  return (
    <section className="lm-msg-inbox" aria-label="国内版历史私信">
      <p className="lm-meta">国内版历史私信仅供查看，最新消息在前。联系对方会打开国际版会话，旧消息不会转发。</p>
      <ul className="lm-msg-inbox__list">
        {items.map(item => {
          const date = new Date(parsePBDate(item.created));
          return (
            <li key={item.id} className="lm-card lm-card--pad lm-col">
              <div className="lm-msg-inbox__notice">
                <div className="lm-msg-conv__main">
                  <strong className="lm-ellipsis-1">{item.mine ? "发给 " : "来自 "}{item.name}</strong>
                  <time className="lm-meta" dateTime={date.toISOString()}>
                    {date.toLocaleString("zh-CN", { dateStyle: "short", timeStyle: "short" })}
                  </time>
                </div>
                <Button variant="soft" size="sm" disabled={!!opening} loading={opening === item.id}
                  onClick={() => void contact(item)}>在国际版联系</Button>
              </div>
              <div className={item.mine ? "lm-msg-row lm-msg-row--mine" : "lm-msg-row lm-msg-row--peer"}>
                <p className={item.mine ? "lm-msg-bubble lm-msg-bubble--mine" : "lm-msg-bubble lm-msg-bubble--peer"}>
                  {item.text}
                </p>
              </div>
            </li>
          );
        })}
      </ul>
      {error && <p role="status" className="lm-meta">更早的私信加载失败，已加载的消息仍可查看。</p>}
      {more && <Button variant="secondary" className="lm-msg-inbox__more" loading={loading}
        onClick={() => setQuery({ before: { id: last.id, created: last.created } })}>
        {error ? "重试加载" : "加载更早的私信"}
      </Button>}
    </section>
  );
}
