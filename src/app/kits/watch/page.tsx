import TopBar from "@/components/ui/TopBar";
import WatchList from "@/features/kits/WatchList";
import { localKitPreviews } from "../previews";

export const metadata = { title: "想买清单" };

export default async function WatchPage() {
  return <>
    <TopBar title="想买清单" showBack backHref="/kits" />
    <WatchList previews={await localKitPreviews()} />
  </>;
}
