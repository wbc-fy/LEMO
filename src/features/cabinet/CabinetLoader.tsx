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
import { ErrorBox, SkeletonRows } from "@/components/ui/States";
import LoginPrompt from "@/features/auth/LoginPrompt";
import { useAuth } from "@/features/auth/useAuth";
import CabinetView from "@/features/cabinet/CabinetView";
import { getCollectionSets, getOwnedModels, getVirtualCollectibles } from "@/lib/api";
import type { CollectionSet, OwnedModel, VirtualCollectible } from "@/lib/types";

interface CabinetData {
  models: OwnedModel[];
  virtual: VirtualCollectible[];
  sets: CollectionSet[];
}

export default function CabinetLoader() {
  const { user, loggedOut, ready } = useAuth();
  const uid = user?.id ?? "";
  const uhandle = user?.handle ?? "";
  const [data, setData] = useState<CabinetData | null>(null);
  const [error, setError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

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
        const [models, virtual, sets] = await Promise.all([
          getOwnedModels(uid),
          getVirtualCollectibles(uid),
          getCollectionSets(uhandle),
        ]);
        if (active) setData({ models, virtual, sets });
      } catch {
        if (active) setError(true);
      }
    })();
    return () => {
      active = false;
    };
  }, [ready, loggedOut, uid, uhandle, reloadKey]);

  if (loggedOut) return <LoginPrompt title="登录后查看我的展柜" />;
  if (!ready || !user) return <SkeletonRows count={6} />;
  if (error) {
    return <ErrorBox desc="展柜数据加载失败，请重试" onRetry={() => setReloadKey((k) => k + 1)} />;
  }
  if (!data) return <SkeletonRows count={6} />;

  return (
    <CabinetView
      mode="own"
      owner={user}
      initialModels={data.models}
      initialVirtual={data.virtual}
      initialSets={data.sets}
    />
  );
}
