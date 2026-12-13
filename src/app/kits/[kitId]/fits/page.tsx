import { notFound } from "next/navigation";
import TopBar from "@/components/ui/TopBar";
import FitResults, { fitPage } from "@/features/modparts/FitResults";
import { featureFlags } from "@/lib/config";

export default async function KitFitsPage({ params, searchParams }: {
  params: Promise<{ kitId: string }>;
  searchParams: Promise<{ fitPage?: string }>;
}) {
  const { kitId } = await params;
  if (!featureFlags.modPartsIndex || !/^[A-Za-z0-9]{15}$/.test(kitId)) notFound();
  return (
    <>
      <TopBar title="机体适配记录" showBack backHref="/mod-parts" />
      <main className="lm-page lm-work">
        <FitResults kitId={kitId} page={fitPage((await searchParams).fitPage)} />
      </main>
    </>
  );
}
