import { KitCoverProvider } from "@/features/kits/KitCovers";
import { kitCovers } from "./previews";

export default async function KitLayout({ children }: { children: React.ReactNode }) {
  // 列表只传首图。额外图片和参数按当前型号在详情页提供。
  const covers = Object.fromEntries(Object.entries(await kitCovers()).map(([id, row]) => {
    const { image, site, page, identity } = row;
    return [id, { image, site, page, identity }];
  }));
  return <KitCoverProvider covers={covers}>{children}</KitCoverProvider>;
}
