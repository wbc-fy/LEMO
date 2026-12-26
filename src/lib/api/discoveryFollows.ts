import { q, rk } from "./core";
import { pb } from "../pocketbase";

export async function listFollowingIds(userId: string) {
  const follows = await pb().collection("follows").getFullList<{ targetId: string }>({
    filter: `ownerId=${q(userId)}`,
    fields: "targetId",
    requestKey: rk(),
  });
  return [...new Set(follows.map(({ targetId }) => targetId).filter(Boolean))];
}
