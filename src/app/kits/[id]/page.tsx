import { kitCovers } from "../previews";
import Link from "next/link";
import TopBar from "@/components/ui/TopBar";
import { KitDetail } from "@/features/kits/Library";
import { notFound } from "next/navigation";

export const metadata = { title: "模型档案" };

export default async function KitPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(id)) notFound();
  const cover = (await kitCovers())[id];
  return <>
    <TopBar title="模型档案" showBack backHref="/kits">
      <Link className="lm-product-link" href="/kits">全部模型</Link>
    </TopBar>
    <KitDetail key={id} id={id} supplement={{ gallery:cover?.gallery, info:cover?.info }} />
  </>;
}
