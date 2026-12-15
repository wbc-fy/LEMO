import { KitCoverProvider } from "@/features/kits/KitCovers";
import { kitCovers } from "./previews";

export default async function KitLayout({ children }: { children: React.ReactNode }) {
  return <KitCoverProvider covers={await kitCovers()}>{children}</KitCoverProvider>;
}
