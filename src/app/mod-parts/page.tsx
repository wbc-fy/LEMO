/**
 * 改件发现（指南 03）——/mod-parts 由「308 跳 /build」恢复为独立发现页。
 *
 * 历史：M0-c 时改件并入预拼装「全部」，本列表页退役为 308（见 git 历史）；
 * 指南 29 又把 /build 收回「只出品牌型号」，改件因此失去可见入口。现按指南 03
 * 恢复独立页，并把底部栏第 2 位从「预拼装」换成「改件」；/build 仍可从工具箱
 * 「3D 预拼装」入口与旧链接直达，条目的详情页 /mod-parts/[id] 不变。
 *
 * 页面只加载摘要（listModPartsPage 服务端分页），不请求 GLB。
 */
import type { Metadata } from "next";
import Link from "next/link";
import TopBar from "@/components/ui/TopBar";
import ModPartDiscovery from "@/features/modparts/ModPartDiscovery";

export const metadata: Metadata = { title: "改件市场" };

export default async function ModPartsPage({ searchParams }: { searchParams: Promise<{ kit?: string | string[] }> }) {
  const { kit } = await searchParams;
  const kitId = typeof kit === "string" && /^[a-zA-Z0-9_-]{1,64}$/.test(kit) ? kit : "";
  return (
    <>
      <TopBar title="改件市场"><Link href="/kits" className="lm-library-entry">模型库</Link></TopBar>
      {/* Batch 01：发现页专用版心修饰符（顶部留白收到 12px、移动两侧 12px，见 modparts-discovery.css） */}
      <div className="lm-page lm-page--discovery">
        <ModPartDiscovery key={kitId} kitId={kitId} />
      </div>
    </>
  );
}
