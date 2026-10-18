/**
 * 我的数字展柜（一级入口 3/4，路由 /cabinet）
 * 双核心之二：实体收藏（收藏展示/预定中/堆积中/已完成）/ 虚拟收藏 / 收藏集。
 * 首版 mock 当前登录用户；后端接入后由会话决定身份。
 */
import TopBar from "@/components/ui/TopBar";
import CabinetView from "@/features/cabinet/CabinetView";
import { getCollectionSets, getCurrentUser, getOwnedModels, getVirtualCollectibles } from "@/lib/api";

export const metadata = { title: "我的数字展柜" };

export default async function CabinetPage() {
  const user = await getCurrentUser();
  /* 并行取数：实体藏品 / 虚拟收藏 / 收藏集 */
  const [models, virtual, sets] = await Promise.all([
    getOwnedModels(user.id),
    getVirtualCollectibles(user.id),
    getCollectionSets(user.handle),
  ]);

  return (
    <>
      <TopBar title="我的数字展柜" />
      <div className="lm-page">
        <CabinetView
          mode="own"
          owner={user}
          initialModels={models}
          initialVirtual={virtual}
          initialSets={sets}
        />
      </div>
    </>
  );
}
