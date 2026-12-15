import { localKitPreviews } from "../previews";
import TopBar from "@/components/ui/TopBar";
import { KitDetail } from "@/features/kits/Library";
import { notFound } from "next/navigation";

export const metadata = { title: "模型档案" };

export default async function KitPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(id)) notFound();
  return <>
    <TopBar title="模型档案" showBack backHref="/kits" />
    <KitDetail previews={await localKitPreviews()} key={id} id={id} />
  </>;
}
