"use client";

import { capabilities } from "@/lib/edition/capabilities";
import { showUnsupported } from "@/features/mascot/unsupported";

import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { VerifyBadge } from "@/components/ui/Badges";
import Button from "@/components/ui/Button";
import Cover from "@/components/ui/Cover";
import SearchInput from "@/components/ui/SearchInput";
import { EmptyState, ErrorBox, SkeletonRows } from "@/components/ui/States";
import Tabs from "@/components/ui/Tabs";
import { useToast } from "@/components/ui/Toast";
import LoginPrompt from "@/features/auth/LoginPrompt";
import { useAuth } from "@/features/auth/useAuth";
import { loadMyFollowLists, setFollowState, type MyFollowLists } from "@/lib/api/follows";
import { pb, sessionUserId } from "@/lib/pocketbase";
import type { User } from "@/lib/types";

type Direction = keyof MyFollowLists;
const PAGE_SIZE = 30;

function subscribeSession(notify: () => void) {
  return pb().authStore.onChange(notify);
}

export default function FollowLists({ initialTab }: { initialTab: Direction }) {
  const { ready } = useAuth();
  const ownerId = useSyncExternalStore(subscribeSession, sessionUserId, () => null);
  if (!ready) return <SkeletonRows count={4} />;
  if (!ownerId) return <LoginPrompt title="登录后查看关注与粉丝" />;
  return <Directory key={ownerId} ownerId={ownerId} initialTab={initialTab} />;
}

function PersonRow({ person, following, mutual, busy, onChange }: {
  person: User;
  following: boolean;
  mutual: boolean;
  busy: boolean;
  onChange: (button: HTMLButtonElement) => void;
}) {
  const identity = (
    <>
      <span className="lm-follow-list__avatar" aria-hidden="true"><Cover cover={person.avatar} height={44} artSize={20} /></span>
      <span className="lm-follow-list__identity">
        <span className="lm-follow-list__name">
          <span className="lm-ellipsis-1">{person.name || "乐模用户"}</span>
          {person.official ? <VerifyBadge /> : null}
        </span>
        {person.bio || person.handle ? <span className="lm-meta lm-ellipsis-1">{person.bio || "@" + person.handle}</span> : null}
      </span>
    </>
  );
  const state = mutual ? "互相关注" : following ? "已关注" : "关注";
  return (
    <li className="lm-follow-list__row">
      {person.handle ? (
        <Link href={`/u/${encodeURIComponent(person.handle)}`} className="lm-follow-list__person"
          aria-label={`访问 ${person.name || person.handle} 的主页`}>
          {identity}
        </Link>
      ) : <div className="lm-follow-list__person">{identity}</div>}
      <Button type="button" variant={following ? "soft" : "primary"} className="lm-follow-list__action"
        aria-busy={busy || undefined} aria-disabled={busy || undefined} aria-pressed={following} aria-label={`${following ? "取消关注" : "关注"} ${person.name || person.handle || "乐模用户"}${mutual ? "（互相关注）" : ""}`}
        onClick={(event) => onChange(event.currentTarget)}>
        {busy ? <span className="lm-btn__spinner" aria-hidden="true" /> : state}
      </Button>
    </li>
  );
}

function Directory({ ownerId, initialTab }: { ownerId: string; initialTab: Direction }) {
  const [tab, setTab] = useState<Direction>(initialTab);
  const [queries, setQueries] = useState({ following: "", followers: "" });
  const [limits, setLimits] = useState({ following: PAGE_SIZE, followers: PAGE_SIZE });
  const [lists, setLists] = useState<MyFollowLists | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [pending, setPending] = useState<ReadonlySet<string>>(new Set());
  const writes = useRef(new Set<string>());
  const root = useRef<HTMLDivElement>(null);
  const toast = useToast();

  useEffect(() => {
    let active = true;
    setError(false);
    void loadMyFollowLists(ownerId).then((next) => {
      if (active) setLists(next);
    }).catch(() => {
      if (active) setError(true);
    });
    return () => { active = false; };
  }, [ownerId, attempt]);

  async function change(person: User, next: boolean, direction: Direction, currentButton: HTMLButtonElement) {
    if (writes.current.has(person.id) || sessionUserId() !== ownerId) return;
    if (!capabilities.follow && next) return showUnsupported();
    writes.current.add(person.id);
    setPending(new Set(writes.current));
    try {
      const following = await setFollowState(person.id, next, ownerId);
      if (sessionUserId() !== ownerId) return;
      if (!following && direction === "following" && document.activeElement === currentButton) {
        root.current?.querySelector<HTMLButtonElement>('[role="tab"][aria-selected="true"]')?.focus();
      }
      setLists((current) => current && ({
        ...current,
        following: following
          ? [person, ...current.following.filter((other) => other.id !== person.id)]
          : current.following.filter((other) => other.id !== person.id),
      }));
    } catch {
      if (sessionUserId() === ownerId) toast.show("关注状态更新失败，请重试。", "error");
    } finally {
      writes.current.delete(person.id);
      setPending(new Set(writes.current));
    }
  }

  const followingIds = new Set(lists?.following.map(({ id }) => id));
  const followerIds = new Set(lists?.followers.map(({ id }) => id));

  function panel(direction: Direction) {
    if (error) return <ErrorBox desc="关注与粉丝加载失败，请重试" onRetry={() => setAttempt((value) => value + 1)} />;
    if (!lists) return <SkeletonRows count={4} />;
    const query = queries[direction].trim().toLowerCase();
    const results = lists[direction].filter((person) =>
      [person.name, person.handle, person.bio].some((value) => value?.toLowerCase().includes(query)) ||
      (query.startsWith("@") && person.handle.toLowerCase().includes(query.slice(1))),
    );
    return (
      <>
        <SearchInput value={queries[direction]} ariaLabel={direction === "following" ? "搜索关注的人" : "搜索粉丝"}
          placeholder="搜索用户" onChange={(value) => {
            setQueries((current) => ({ ...current, [direction]: value }));
            setLimits((current) => ({ ...current, [direction]: PAGE_SIZE }));
          }} />
        {results.length ? (
          <ul className="lm-follow-list__people">
            {results.slice(0, limits[direction]).map((person) => (
              <PersonRow key={person.id} person={person} following={followingIds.has(person.id)}
                mutual={followingIds.has(person.id) && followerIds.has(person.id)} busy={pending.has(person.id)}
                onChange={(button) => void change(person, !followingIds.has(person.id), direction, button)} />
            ))}
          </ul>
        ) : <EmptyState text={query ? "没找到匹配的用户" : direction === "following" ? "你还没有关注任何人" : "你还没有粉丝"}
          action={!query && direction === "following" ? <Link href="/" className="lm-btn lm-btn--soft">去发现</Link> : undefined} />}
        {results.length > limits[direction] ? (
          <Button type="button" variant="soft" className="lm-follow-list__more"
            onClick={() => setLimits((current) => ({ ...current, [direction]: current[direction] + PAGE_SIZE }))}>加载更多</Button>
        ) : null}
      </>
    );
  }

  return (
    <div ref={root}>
      <Tabs tabs={[
        { key: "following", label: lists && !error ? `关注 ${lists.following.length}` : "关注" },
        { key: "followers", label: lists && !error ? `粉丝 ${lists.followers.length}` : "粉丝" },
      ]} activeKey={tab} onChange={(key) => setTab(key === "followers" ? "followers" : "following")}
        className="lm-follow-list__tabs" panels={{ following: panel("following"), followers: panel("followers") }} />
    </div>
  );
}
