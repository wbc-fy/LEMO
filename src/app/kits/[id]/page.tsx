import { liveNotes } from "@/lib/liveNotes.server";
import { catalogNote } from "@/lib/catalogNote.server";
import { KitCoverProvider } from "@/features/kits/KitCovers";
import { kitCovers } from "../previews";
import Link from "next/link";
import TopBar from "@/components/ui/TopBar";
import { KitDetail } from "@/features/kits/Library";
import { notFound } from "next/navigation";

export const metadata = { title: "模型档案" };

export default async function KitPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(id)) notFound();
  const [covers, live] = await Promise.all([kitCovers(), liveNotes()]);
  const cover = Object.hasOwn(covers,id) ? covers[id] : undefined;
  return <>
    <TopBar title="模型档案" showBack backHref="/kits">
      <Link className="lm-product-link" href="/kits">全部模型</Link>
    </TopBar>
    <KitCoverProvider covers={cover ? { [id]:cover } : {}}>
      <KitDetail key={id} id={id} entry={Object.hasOwn(live, id) ? live[id] : catalogNote(id)} />
    </KitCoverProvider>
  </>;
}
