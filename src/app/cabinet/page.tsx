/**
 * 我的数字展柜（一级入口 3/4，路由 /cabinet）
 * 双核心之二：实体收藏（收藏展示/预定中/堆积中/已完成）/ 虚拟收藏 / 收藏集。
 *
 * 批次2：本文件保留为瘦 RSC —— 仅导出 metadata（客户端组件无法导出）并挂载
 * CabinetLoader；实际"当前登录用户"解析与三路取数下沉到客户端（服务端读不到
 * localStorage 里的 PB 会话）。身份/取数逻辑见 @/features/cabinet/CabinetLoader。
 */
import TopBar from "@/components/ui/TopBar";
import Link from "next/link";
import { IconUser } from "@/components/ui/Icons";
import CabinetLoader from "@/features/cabinet/CabinetLoader";

export const metadata = { title: "我的数字展柜" };

export default function CabinetPage() {
  return (
    <>
      <TopBar title="展柜">
        <Link href="/me" className="lm-icon-btn lm-topbar__mobile-action" aria-label="我的">
          <IconUser size={22} />
        </Link>
      </TopBar>
      <div className="lm-page lm-v3-cabinet-page">
        <CabinetLoader />
      </div>
    </>
  );
}
