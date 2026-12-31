import type PocketBase from "pocketbase";

export const MEMORY_LIMIT = 300;
export const PHOTO_MARK = "【识图】";
export const CABINET_MARK = "【我的展柜】";
export const imageLimit = 1100000;
export function memoryProposal(text: string) {
  return text
    .trim()
    .match(
      /^(?:小乐[，, ]*)?(?:请|帮我|请帮我)?(?:记住|记一下|记下)(?:我的偏好)?[：:，, ]*([\s\S]+)$/,
    )?.[1]
    ?.trim();
}

export async function readMemory(client: PocketBase, uid: string) {
  const page = await client.collection("agent_memories").getList(1, 1, {
    filter: client.filter("ownerId = {:u}", { u: uid }),
    fields: "id,ownerId,preference",
    requestKey: null,
    signal: AbortSignal.timeout(5000),
  });
  const row = page.items[0];
  if (!row) return null;
  if (row.ownerId !== uid || typeof row.preference !== "string")
    throw Error("偏好记录不匹配");
  return { id: row.id, text: row.preference.slice(0, MEMORY_LIMIT) };
}

export async function saveMemory(
  client: PocketBase,
  uid: string,
  id: string | undefined,
  value: string,
) {
  if (!uid || client.authStore.record?.id !== uid)
    throw Error("登录状态已变化");
  const preference = value.trim();
  if (preference.length > MEMORY_LIMIT) throw Error("偏好过长");
  const table = client.collection("agent_memories");
  if (!preference) {
    if (id) await table.delete(id);
    return;
  }
  if (id) await table.update(id, { preference });
  else await table.create({ ownerId: uid, preference });
}
