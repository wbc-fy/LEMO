import TopBar from "@/components/ui/TopBar";
import KitReleases from "@/features/kits/KitReleases";

export const metadata = { title:"新品区 · 发售日历" };

export default function NewKitsPage() {
  return <>
    <TopBar title="新品区" showBack backHref="/kits" />
    <KitReleases />
  </>;
}
