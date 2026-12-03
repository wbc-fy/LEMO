"use client";

/**
 * 关注与粉丝列表（批次4，路由 /me/follows）——兑现「将在后端接入后开放」的空头支票。
 * 四态照 CabinetLoader 先例：登出（登录引导）→ 加载（骨架）→ 失败（可重试）→ 正文。
 * 两 tab（关注/粉丝）复用 Tabs 组件（Radix，同 ProfileTabs 视觉语言）；
 * 数据 = getFollowUsers（follows 集合真实行，-created 新在前）；
 * 行 = 头像 + 昵称 + LEMO号 → 点击进 /u/[handle] 公开主页。
 * 依赖 user.id（而非 user 对象）触发取数，避免 useAuth 对象身份抖动导致无谓重拉。
 */
import Link from "next/link";
import { useEffect, useState } from "react";
import Cover from "@/components/ui/Cover";
import Tabs from "@/components/ui/Tabs";
import { IconUsers } from "@/components/ui/Icons";
import { EmptyState, ErrorBox, SkeletonRows } from "@/components/ui/States";
import LoginPrompt from "@/features/auth/LoginPrompt";
import { useAuth } from "@/features/auth/useAuth";
import { getFollowUsers } from "@/lib/api";
import type { User } from "@/lib/types";

/** 单个用户行：头像 + 昵称/LEMO号 + 箭头；有 handle 才可跳主页（异常行降级为纯展示） */
function FollowRow({ u }: { u: User }) {
  const inner = (
    <div className="lm-list-item">
      <span style={{ display: "block", width: 44, height: 44, borderRadius: "50%", overflow: "hidden", flex: "none" }}>
        <Cover cover={u.avatar} height={44} artSize={20} />
      </span>
      <span className="lm-list-item__main" style={{ minWidth: 0 }}>
        <span style={{ display: "block", fontWeight: 600, fontSize: 14 }}>{u.name}</span>
        <span className="lm-meta">LEMO号：{u.handle || "（未设置）"}</span>
      </span>
    </div>
  );
  return u.handle ? (
    <Link href={`/u/${u.handle}`} style={{ display: "block" }} aria-label={`访问 ${u.name} 的主页`}>
      {inner}
    </Link>
  ) : (
    inner
  );
}

export default function FollowLists({ initialTab }: { initialTab: "following" | "followers" }) {
  const { user, loggedOut, ready } = useAuth();
  const uid = user?.id ?? "";
  const [tab, setTab] = useState<string>(initialTab);
  const [following, setFollowing] = useState<User[] | null>(null);
  const [followers, setFollowers] = useState<User[] | null>(null);
  const [error, setError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    // 未就绪 / 登出 / 无身份 → 清空数据（渲染对应态），不以错误身份取数
    if (!ready || loggedOut || !uid) {
      setFollowing(null);
      setFollowers(null);
      return;
    }
    let active = true;
    setError(false);
    void (async () => {
      try {
        const [fing, fers] = await Promise.all([
          getFollowUsers(uid, "following"),
          getFollowUsers(uid, "followers"),
        ]);
        if (active) {
          setFollowing(fing);
          setFollowers(fers);
        }
      } catch {
        if (active) setError(true);
      }
    })();
    return () => {
      active = false;
    };
  }, [ready, loggedOut, uid, reloadKey]);

  if (loggedOut) return <LoginPrompt title="登录后查看关注与粉丝" />;
  if (!ready || !user) return <SkeletonRows count={4} />;
  if (error) {
    return <ErrorBox desc="关注与粉丝加载失败，请重试" onRetry={() => setReloadKey((k) => k + 1)} />;
  }

  const panel = (list: User[] | null, emptyText: string) => (
    <div>
      {!list ? (
        <SkeletonRows count={3} />
      ) : list.length === 0 ? (
        <EmptyState icon={<IconUsers size={40} strokeWidth={1.5} />} text={emptyText} />
      ) : (
        <div className="lm-panel">
          {list.map((u, i) => (
            <div key={u.id}>
              {i > 0 ? <div className="lm-panel__divider" /> : null}
              <FollowRow u={u} />
            </div>
          ))}
        </div>
      )}
    </div>
  );

  return (
    <Tabs
      tabs={[
        { key: "following", label: `关注 ${following?.length ?? 0}` },
        { key: "followers", label: `粉丝 ${followers?.length ?? 0}` },
      ]}
      activeKey={tab}
      onChange={setTab}
      panels={{
        following: panel(following, "还没有关注任何人，去广场发现有趣的玩家吧"),
        followers: panel(followers, "还没有粉丝，发布笔记让更多人认识你"),
      }}
    />
  );
}
