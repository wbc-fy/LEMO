import "server-only";
import { kitIndex } from "../kitIndex.server";
export type { KitTagSnapshot, Tag as EffectiveKitTag } from "./model";
import type { KitTagSnapshot } from "./model";
export async function getEffectiveKitTagsBatch(kitIds: string[]) {
  const { snapshots } = await kitIndex();
  const result = new Map<string, KitTagSnapshot>();
  for (const id of kitIds) {
    const snapshot = snapshots.get(id);
    if (snapshot) result.set(id, structuredClone(snapshot));
  }
  return result;
}
export async function getEffectiveKitTags(id: string) {
  return (await getEffectiveKitTagsBatch([id])).get(id);
}
