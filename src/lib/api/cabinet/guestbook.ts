import { pb, sessionUserId } from "@/lib/pocketbase";
import { q, rk } from "../core";

export async function getGuestbookRecord(ownerId: string, modelId: string) {
  const row = await pb().collection("owned_models").getFirstListItem<{ id: string; commentsClosed: boolean }>(
    "ownerId=" + q(ownerId) + " && legacyId=" + q(modelId), { fields: "id,commentsClosed", requestKey: rk() });
  if (typeof row.commentsClosed !== "boolean") throw Error();
  return row;
}

export async function setGuestbookClosed(ownerId: string, record: string, closed: boolean) {
  if (sessionUserId() !== ownerId) throw Error("账号已切换，请返回展柜");
  await pb().collection("owned_models").update(record, { commentsClosed: closed });
}
