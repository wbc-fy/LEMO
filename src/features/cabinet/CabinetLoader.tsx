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
import { demoPhotos, flushCabinet, localItem, mock, pendingRows, readSnapshot, saveSnapshot, syncEvent, type Snapshot } from "./offline";
import { offlinePhotos, prepareCabinet } from "./offlineAssets";
import { persistedUserId } from "@/lib/pocketbase";
import styles from "./gallery.module.css";
import { ErrorBox, SkeletonGrid } from "@/components/ui/States";
import LoginPrompt from "@/features/auth/LoginPrompt";
import { useAuth } from "@/features/auth/useAuth";
import CabinetView from "@/features/cabinet/CabinetView";
import { getCabinetStage, getCollectionSets, getFollowerCount, getOwnedModels, getVirtualCollectibles } from "@/lib/api";
import type { CollectionSet, OwnedModel, User, VirtualCollectible } from "@/lib/types";

interface CabinetData {
  uid: string;
  cached: boolean;
  stage: OwnedModel[];
  models: OwnedModel[];
  virtual: VirtualCollectible[];
  sets: CollectionSet[];
}

/** 与展柜首屏一致，进入后避免大图将内容向下推。 */
function CabinetSkeleton() {
  return (
    <div className="lm-col" style={{gap:20}} aria-hidden>
      <div className={"lm-skel "+styles.skeleton} />
      <div className="lm-skel" style={{height:32,width:"55%"}}/>
      <SkeletonGrid count={6} ratio="1-1" />
    </div>
  );
}

export default function CabinetLoader() {
  const { user, loggedOut, ready } = useAuth();
  const uid = user && (mock || user.id === persistedUserId()) ? user.id : "";
  const uhandle = user?.handle ?? "";
  const [data, setData] = useState<CabinetData | null>(null);
  const [pending, setPending] = useState<string[]>([]);
  const [failed, setFailed] = useState(false);
  const [offline, setOffline] = useState(false);
  const [error, setError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!uid) return;
    let active = true;
    const refresh = async () => {
      const rows = await pendingRows(uid).catch(() => []);
      if (active) setPending(rows.map(job => job.item.id));
    };
    const sync = (event: Event) => {
      const { owner, saved, failed } = (event as CustomEvent).detail;
      if (owner !== uid) return;
      if (failed) setFailed(true);
      if (saved) setData(prev => prev && prev.uid === uid ? {
        ...prev, models: [saved, ...prev.models.filter(m => m.id !== saved.id)],
      } : prev);
      void refresh();
    };
    const connect = () => {
      setOffline(!navigator.onLine);
      if (navigator.onLine) {
        setFailed(false);
        void prepareCabinet().catch(() => {});
        setReloadKey(k => k + 1);
      }
    };
    setOffline(!navigator.onLine);
    void refresh();
    void prepareCabinet().catch(() => {});
    window.addEventListener(syncEvent, sync);
    window.addEventListener("offline", connect);
    window.addEventListener("online", connect);
    return () => {
      active = false;
      window.removeEventListener(syncEvent, sync);
      window.removeEventListener("offline", connect);
      window.removeEventListener("online", connect);
    };
  }, [uid]);

  /* 关注者数**单独取 1 条**，不搭 useAuth 的便车——见 users.mapRecordToUser 头注：
     TopBar 是每页各自渲染的，useAuth 因此每次路由切换都重跑，把 getUserStats 的
     6 条 count 挂在它身上 = 每切一页白发 6 个请求，而 CabinetHeader 只展示「关注者」
     一项。null = 尚未取到 → 沿用 user.stats 里的值（骨架映射给的 0），不闪 —。 */
  const [followers, setFollowers] = useState<number | null>(null);
  useEffect(() => {
    if (!uid) return;
    let active = true;
    void getFollowerCount(uid).then((n) => {
      if (active) setFollowers(n);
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
        let snapshot: Snapshot;
        let cached = false;
        try {
          if (!navigator.onLine) throw Error();
          await flushCabinet().catch(() => {});
          const [models, virtual, sets, stage] = await Promise.all([
            getOwnedModels(uid, !mock), getVirtualCollectibles(uid),
            getCollectionSets(uhandle), getCabinetStage(uid),
          ]);
          snapshot = { models, virtual, sets, stage };
          if (active) void saveSnapshot(uid, snapshot)?.catch(() => {});
        } catch {
          cached = true;
          const local = await readSnapshot(uid);
          if (!local) throw Error();
          snapshot = await offlinePhotos(uid, local).catch(() => local);
        }
        const jobs = await pendingRows(uid).catch(() => []);
        const queued = new Set(jobs.map(job => job.item.id));
        const loaded = await demoPhotos(uid, snapshot.models).catch(() => snapshot.models);
        const models = [...jobs.map(localItem), ...loaded.filter(m => !queued.has(m.id))];
        if (active) {
          setData({ ...snapshot, uid, models, cached });
          setPending([...queued]);
        }
      } catch {
        if (active) setError(true);
      }
    })();
    return () => {
      active = false;
    };
  }, [ready, loggedOut, uid, uhandle, reloadKey]);

  if (loggedOut || (ready && !uid)) return <LoginPrompt title="登录后查看我的展柜" />;
  if (!ready || !user) return <CabinetSkeleton />;
  if (error) {
    return <ErrorBox desc="展柜数据加载失败，请重试" onRetry={() => setReloadKey((k) => k + 1)} />;
  }
  if (!data || data.uid!==uid) return <CabinetSkeleton />;

  /** 传给 CabinetHeader 的 owner：authStore 里的骨架资料 + 上面单独取到的关注者数 */
  const owner: User = {
    ...user,
    stats: { ...user.stats, followers: followers ?? user.stats.followers },
  };

  return <>
    {(pending.length > 0 || offline || data.cached) && <div className={styles.queue} role="status">
      <span>{pending.length ? "已存本机 · " + pending.length + " 件待上传" : "离线浏览 · 可以继续入柜"}</span>
      {pending.length > 0 && !offline && <button type="button" onClick={() => {
        setFailed(false);
        void flushCabinet(true).catch(() => setFailed(true));
      }}>{failed ? "重新上传" : "立即同步"}</button>}
    </div>}
    <CabinetView
      pendingIds={pending}
      key={owner.id}
      mode="own"
      initialStage={data.stage}
      owner={owner}
      initialModels={data.models}
      initialVirtual={data.virtual}
      initialSets={data.sets}
    />
  </>;
}
