import { notFound, redirect } from "next/navigation";
import { pbPublic } from "@/lib/pocketbase";

// 从消息或举报记录按藏品真实行 ID 回到公开分享页。
export default async function CollectibleRedirect({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[a-zA-Z0-9]{15}$/.test(id)) notFound();
  const client = pbPublic();
  const model = await client.collection("owned_models").getOne(id, { fields: "ownerId,legacyId", requestKey: null }).catch(() => null);
  if (!model?.legacyId) notFound();
  const owner = await client.collection("users").getOne(model.ownerId, { fields: "handle", requestKey: null }).catch(() => null);
  if (!owner?.handle) notFound();
  redirect("/u/" + encodeURIComponent(owner.handle) + "/collectibles/" + encodeURIComponent(model.legacyId) + "#lm-comments");
}
