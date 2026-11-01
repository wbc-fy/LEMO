/**
 * 改件索引列表页（M0-b，路由 /mod-parts）——RSC 一次拉全目录（getModPartCatalog），
 * 过滤/搜索全在 client 的 ModPartsList 本地做。不在 fullscreen 路由清单，
 * 自动带底导与桌面顶栏。flag=false 时直访给空态不崩（modPartsIndex 回退语义）。
 */
import TopBar from "@/components/ui/TopBar";
import { IconGrid } from "@/components/ui/Icons";
import { EmptyState } from "@/components/ui/States";
import ModPartsList from "@/features/modparts/ModPartsList";
import { getModPartCatalog } from "@/lib/api";
import { featureFlags } from "@/lib/config";

export const metadata = { title: "改件索引" };

interface Props {
  searchParams: Promise<{ kit?: string; q?: string }>;
}

export default async function ModPartsPage({ searchParams }: Props) {
  if (!featureFlags.modPartsIndex) {
    return (
      <>
        <TopBar />
        <div className="lm-page">
          <EmptyState icon={<IconGrid size={40} strokeWidth={1.5} />} text="改件索引维护中，敬请期待。" />
        </div>
      </>
    );
  }
  const sp = await searchParams;
  const { kits, parts } = await getModPartCatalog();
  return (
    <>
      <TopBar />
      <div className="lm-page">
        <ModPartsList parts={parts} kits={kits} initialKitId={sp.kit} initialKeyword={sp.q} />
      </div>
    </>
  );
}
