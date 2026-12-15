import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { isLocalPreview } from "@/lib/kitPreviews";
import TopBar from "@/components/ui/TopBar";
import SyncPanel from "@/features/kits/SyncPanel";

export default async function Page() {
  if (process.env.LEMO_LOCAL_SYNC_PANEL !== "1" ||
      !isLocalPreview((await headers()).get("host") ?? "",process.env.NEXT_PUBLIC_LEMO_BACKEND)) notFound();
  return <><TopBar title="厂商与自动采集" showBack backHref="/kits" />
    <main className="lm-page lm-library"><SyncPanel /></main></>;
}
