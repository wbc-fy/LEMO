import { readSiteSnapshots } from "@/lib/kitTags/catalog";
import { describeFeatures, rankLooks } from "@/lib/kitLookRanking";
import { sharedAccount } from "@/lib/api/core/site-routing";
import { pb } from "@/lib/pocketbase";
import { siteKit, siteLink } from "@lemo/cabinet/links";

// 受限图库不进入公开向量索引。缺少本站向量时沿用原排序器的共同人工核验门槛。
export async function catalogLooks(id: string) {
  if (!sharedAccount || !siteKit(id) || !siteLink(id)) return [];
  const client = pb();
  const token = client.authStore.token;
  if (!token) return [];
  const feature = (tags: Awaited<ReturnType<typeof readSiteSnapshots>>[number]) => describeFeatures({
    id: tags.kitId, key: tags.revision, tags, kind: tags.productType,
    name: tags.name, brand: tags.brand, files: [],
  });
  const [current] = await readSiteSnapshots(id);
  if (!current || client.authStore.token !== token || feature(current).signals.size < 2) return [];
  const pool = await readSiteSnapshots();
  const source = pool.find(row => row.kitId === id);
  if (!source || client.authStore.token !== token) return [];
  return rankLooks(feature(source), pool.map(feature)).slice(0, 4);
}
