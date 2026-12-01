"use client";

/**
 * 展柜客户端加载器（批次2）——为什么存在：
 * /cabinet 原为 async RSC 直接 getCurrentUser 取数，但服务端读不到客户端会话
 * （PB authStore 持久化在 localStorage），无法解析"当前登录用户"。故把取数下沉到
 * 客户端：page.tsx 保留为瘦 RSC（仅导出 metadata + 挂本组件），本组件经 useAuth
 * 拿会话身份后再拉三路数据，渲染 CabinetView。
 *
 * 四态：登出（登录引导）→ 加载（骨架）→ 失败（可重试）→ 正文。
 * 依赖 user.id/handle（而非 user 对象）触发取数，避免 useAuth 每次重载的对象身份
 * 抖动导致无谓重拉；登录/登出切换时 id/handle 变化 → 自动按新身份重取。
 */
import { useEffect, useState } from "react";
import { ErrorBox, SkeletonGrid, SkeletonText } from "@/components/ui/States";
import TopBar from "@/components/ui/TopBar";
import LoginPrompt from "@/features/auth/LoginPrompt";
import { useAuth } from "@/features/auth/useAuth";
import CabinetView from "@/features/cabinet/CabinetView";
import { getCollectionSets, getFollowerCount, getOwnedModels, getPostsByAuthor, getVirtualCollectibles } from "@/lib/api";
import { listModPartsPage, type ModPartPage } from "@/lib/api/modparts";
import { featureFlags } from "@/lib/config";
import type { CollectionSet, OwnedModel, User, VirtualCollectible } from "@/lib/types";

interface CabinetData {
  uid: string;
  models: OwnedModel[];
  virtual: VirtualCollectible[];
  sets: CollectionSet[];
  works: ModPartPage | null;
  totalLikes: number;
}

/**
 * 进场占位：外形照抄正文（头卡 + 筛选行 + 藏品网格），不用通用的横条列表骨架——
 * 竖屏下"6 条密排灰横条 → 突然变成头卡+网格"会被看成页面先挤错一帧再自己修好。
 */
function CabinetSkeleton() {
  return (
    <div className="lm-col lm-v3-cabinet">
      <div className="lm-v31-cabinet-head" aria-hidden>
        <div className="lm-v31-profile-person">
          <div className="lm-skel lm-skel--circle lm-v3-identity__portrait" />
          <SkeletonText width="40%" height={20} />
        </div>
        <SkeletonText width="30%" height={12} />
        <div className="lm-v3-stats">
          {[48, 48, 36, 36].map((w, i) => (
            <div key={i} className="lm-v3-stats__item">
              <SkeletonText width={w * 0.5} height={18} />
              <SkeletonText width={w} height={12} />
            </div>
          ))}
        </div>
      </div>
      <div className="lm-v3-profile-tabs lm-tabs" aria-hidden>
        {[0, 1, 2].map((item) => <span key={item} className="lm-tab"><SkeletonText width={64} /></span>)}
      </div>
      <div className="lm-chip-row" aria-hidden>
        {[52, 78, 64, 88].map((w) => (
          <span key={w} className="lm-skel" style={{ width: w, height: 32, borderRadius: "var(--lemo-radius-pill)", flex: "none" }} />
        ))}
      </div>
      <SkeletonGrid count={6} ratio="1-1" />
    </div>
  );
}

export default function CabinetLoader() {
  const { user, loggedOut, ready } = useAuth();
  const uid = user?.id ?? "";
  const uhandle = user?.handle ?? "";
  const [data, setData] = useState<CabinetData | null>(null);
  const [error, setError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  /* 关注者数**单独取 1 条**，不搭 useAuth 的便车——见 users.mapRecordToUser 头注：
     TopBar 是每页各自渲染的，useAuth 因此每次路由切换都重跑，把 getUserStats 的
     6 条 count 挂在它身上 = 每切一页白发 6 个请求，而 CabinetHeader 只展示「关注者」
     一项。null = 尚未取到 → 沿用 user.stats 里的值（骨架映射给的 0），不闪 —。 */
  const [followers, setFollowers] = useState<{ uid: string; count: number } | null>(null);
  useEffect(() => {
    if (!uid) return;
    let active = true;
    void getFollowerCount(uid).then((n) => {
      if (active) setFollowers({ uid, count: n });
    });
    return () => {
      active = false;
    };
  }, [uid]);

  useEffect(() => {
    // 未就绪 / 登出 / 无身份 → 清空数据（渲染对应态），不以错误身份取数
    if (!ready || loggedOut || !uid) {
      setData(null);
      return;
    }
    let active = true;
    setError(false);
    void (async () => {
      try {
        const [models, virtual, sets, notes, works] = await Promise.all([
          getOwnedModels(uid),
          getVirtualCollectibles(uid),
          getCollectionSets(uhandle),
          getPostsByAuthor(uid),
          featureFlags.modPartsIndex ? listModPartsPage({ authorId: uid }) : Promise.resolve(null),
        ]);
        if (active) setData({ uid, models, virtual, sets, works, totalLikes: notes.reduce((sum, note) => sum + (note.likes ?? 0), 0) });
      } catch {
        if (active) setError(true);
      }
    })();
    return () => {
      active = false;
    };
  }, [ready, loggedOut, uid, uhandle, reloadKey]);

  if (loggedOut || !ready || !user || error || !data || data.uid !== uid) {
    return (
      <>
        <TopBar title="我的展柜" />
        <div className="lm-page lm-v3-cabinet-page">
          {loggedOut ? <LoginPrompt title="登录后查看我的展柜" /> : error
            ? <ErrorBox desc="展柜数据加载失败，请重试" onRetry={() => setReloadKey((key) => key + 1)} />
            : <CabinetSkeleton />}
        </div>
      </>
    );
  }

  /** 传给 CabinetHeader 的 owner：authStore 里的骨架资料 + 上面单独取到的关注者数 */
  const owner: User = {
    ...user,
    stats: { ...user.stats, followers: followers?.uid === uid ? followers.count : user.stats.followers },
  };

  return (
    <CabinetView
      mode="own"
      key={uid}
      owner={owner}
      initialModels={data.models}
      initialVirtual={data.virtual}
      initialSets={data.sets}
      works={data.works}
      totalLikes={data.totalLikes}
    />
  );
}
