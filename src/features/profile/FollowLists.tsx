"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import AvatarLink from "@/components/ui/AvatarLink";
import Button from "@/components/ui/Button";
import SearchInput from "@/components/ui/SearchInput";
import Tabs from "@/components/ui/Tabs";
import { IconUsers } from "@/components/ui/Icons";
import { EmptyState, ErrorBox, SkeletonRows } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import LoginPrompt from "@/features/auth/LoginPrompt";
import { useAuth } from "@/features/auth/useAuth";
import { getFollowUsers, getMyBlocks, toggleFollow } from "@/lib/api";
import { featureFlags } from "@/lib/config";
import type { User } from "@/lib/types";

type Direction = "following" | "followers";
interface Relations {
  uid: string;
  following: User[];
  followers: User[];
}

export default function FollowLists({ initialTab }: { initialTab: Direction }) {
  const { user, loggedOut, ready, isRemote, refresh } = useAuth();
  const uid = user?.id;
  const toast = useToast();
  const [tab, setTab] = useState<string>(initialTab);
  const [query, setQuery] = useState("");
  const [relations, setRelations] = useState<Relations | null>(null);
  const [error, setError] = useState(false);
  const [reload, setReload] = useState(0);
  const pending = useRef(new Set<string>());
  const [busy, setBusy] = useState<string[]>([]);

  useEffect(() => {
    if (!ready || loggedOut || !uid) return;
    let active = true;
    setError(false);
    void Promise.all([
      getFollowUsers(uid, "following"),
      getFollowUsers(uid, "followers"),
      featureFlags.privateMessages && isRemote ? getMyBlocks() : Promise.resolve([]),
    ]).then(([following, followers, blocks]) => {
      if (!active) return;
      const blocked = new Set(blocks.map((block) => block.blockedId));
      setRelations({
        uid,
        following: following.filter((person) => !blocked.has(person.id)),
        followers: followers.filter((person) => !blocked.has(person.id)),
      });
    }).catch(() => {
      if (active) setError(true);
    });
    return () => { active = false; };
  }, [ready, loggedOut, uid, isRemote, reload]);

  const changeFollow = async (person: User) => {
    if (!isRemote || pending.current.has(person.id)) return;
    pending.current.add(person.id);
    setBusy((old) => [...old, person.id]);
    try {
      const following = await toggleFollow(person.id);
      setRelations((current) => current && current.uid === uid ? {
        ...current,
        following: following
          ? [person, ...current.following.filter((item) => item.id !== person.id)]
          : current.following.filter((item) => item.id !== person.id),
      } : current);
    } catch (err) {
      toast.show(err instanceof Error ? err.message : "操作失败，请重试", "error");
    } finally {
      pending.current.delete(person.id);
      setBusy((old) => old.filter((id) => id !== person.id));
    }
  };

  if (loggedOut) return <LoginPrompt title="登录后查看关注与粉丝" />;
  if (!ready) return <SkeletonRows count={4} />;
  if (!user || !isRemote) return <ErrorBox desc="无法连接关注服务" onRetry={() => void refresh()} />;
  if (error) return <ErrorBox desc="关注与粉丝加载失败" onRetry={() => setReload((value) => value + 1)} />;

  const current = relations?.uid === uid ? relations : null;
  const keyword = query.trim().toLocaleLowerCase();
  const panel = (direction: Direction) => {
    if (!current) return <SkeletonRows count={3} />;
    const list = current[direction].filter((person) =>
      `${person.name} ${person.handle} ${person.bio ?? ""}`.toLocaleLowerCase().includes(keyword),
    );
    if (!list.length) {
      return <EmptyState icon={<IconUsers size={40} />}
        text={keyword ? "没有找到匹配的用户" : direction === "following" ? "还没有关注任何人" : "还没有粉丝"} />;
    }

    const following = new Set(current.following.map((person) => person.id));
    const followers = new Set(current.followers.map((person) => person.id));
    return (
      <div className="lm-v31-rows">
        {list.map((person) => {
          const active = following.has(person.id);
          const label = active ? followers.has(person.id) ? "互相关注" : "已关注" : direction === "followers" ? "回关" : "关注";
          return (
            <div key={person.id} className="lm-v31-row lm-v31-follow-row">
              <AvatarLink handle={person.handle} name={person.name} cover={person.avatar} size={48} artSize={22} />
              {person.handle ? (
                <Link className="lm-v31-row-details" href={`/u/${encodeURIComponent(person.handle)}`}>
                  <b>{person.name}</b><span className="lm-meta lm-ellipsis-1">{person.bio || `LEMO 号：${person.handle}`}</span>
                </Link>
              ) : <span className="lm-v31-row-details"><b>{person.name}</b>{person.bio ? <span className="lm-meta">{person.bio}</span> : null}</span>}
              <Button variant={active ? "secondary" : "primary"} size="sm" className="lm-v31-pill lm-v31-follow-button"
                loading={busy.includes(person.id)} onClick={() => void changeFollow(person)} aria-pressed={active}>{label}</Button>
            </div>
          );
        })}
      </div>
    );
  };

  const search = <SearchInput value={query} onChange={setQuery} placeholder="搜索用户" ariaLabel="搜索用户" />;
  return (
    <Tabs className="lm-v3-profile-tabs" tabs={[
      { key: "following", label: `关注 ${current?.following.length ?? "—"}` },
      { key: "followers", label: `粉丝 ${current?.followers.length ?? "—"}` },
    ]}
      activeKey={tab}
      onChange={setTab}
      panels={{
        following: <div className="lm-v31-account-list">{search}{panel("following")}</div>,
        followers: <div className="lm-v31-account-list">{search}{panel("followers")}</div>,
      }}
    />
  );
}
