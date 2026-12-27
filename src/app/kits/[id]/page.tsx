import { liveNotes } from "@/lib/liveNotes.server";
import { catalogNote } from "@/lib/catalogNote.server";
import { KitCoverProvider } from "@/features/kits/KitCovers";
import { kitCovers } from "../previews";
import Link from "next/link";
import TopBar from "@/components/ui/TopBar";
import { KitDetail } from "@/features/kits/KitDetail";
import { apiConfig } from "@/lib/config";
import { readKitBatch } from "@/lib/api/modparts/kitSearch";
import { notFound } from "next/navigation";

export const metadata = { title: "模型档案" };

export default async function KitPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(id)) notFound();
  // 只读公开档案。与封面和介绍同时读取，直达、搜索和列表跳转均随首屏返回正文。
  const [covers, live, initial] = await Promise.all([
    kitCovers(), liveNotes(),
    apiConfig.backend === "mock" ? undefined : readKitBatch([id], AbortSignal.timeout(2000))
      .then(rows => rows.find(row => row.id === id)).catch(() => undefined),
  ]);
  const cover = Object.hasOwn(covers,id) ? covers[id] : undefined;
  return <>
    <TopBar title="模型档案" showBack backHref="/kits">
      <Link className="lm-product-link" href="/kits">全部模型</Link>
    </TopBar>
    <KitCoverProvider covers={cover ? { [id]:cover } : {}}>
      <KitDetail key={id} id={id} initial={initial} entry={Object.hasOwn(live, id) ? live[id] : catalogNote(id)} />
    </KitCoverProvider>
  </>;
}
