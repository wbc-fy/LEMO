import { reader, readOwner, cabinetClient } from "./identity";
import { sessionUserId } from "@/lib/pocketbase";
import { q, rk } from "../core";

export async function getGuestbookRecord(ownerId: string, modelId: string) {
  const row = await reader(ownerId).collection("owned_models").getFirstListItem<{ id: string; commentsClosed: boolean }>(
    "ownerId=" + q(readOwner(ownerId)) + " && legacyId=" + q(modelId), { fields: "id,commentsClosed", requestKey: rk() });
  if (typeof row.commentsClosed !== "boolean") throw Error();
  return row;
}

export async function setGuestbookClosed(ownerId: string, record: string, closed: boolean) {
  if (sessionUserId() !== ownerId) throw Error("账号已切换，请返回展柜");
  await cabinetClient().collection("owned_models").update(record, { commentsClosed: closed });
}
