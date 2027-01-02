import { apiConfig } from "../../config";
import { pb, toolPublic } from "../../pocketbase";
import { sharedAccount } from "../core/site-routing";
import { getAuthorSummary } from "../posts/authorStats";
import { getUserByHandle } from "../users";
import { publicCabinetOwner } from "./public-owner";

// 两库同号不代表同一人。公开展柜按公开 handle 定位，查不到不能拿社区编号回退。
export function shelfOwner(handle: string) {
  return sharedAccount ? publicCabinetOwner(handle) : getUserByHandle(handle);
}

export async function shelfOwnerId(handle: string, authorId: string) {
  return sharedAccount ? (await publicCabinetOwner(handle).catch(() => undefined))?.id : authorId;
}

export async function shelfNotes(handle: string, owner: { id: string; handle: string }) {
  if (!sharedAccount) return getAuthorSummary(owner.id);
  const author = await getUserByHandle(handle);
  return author?.handle === owner.handle ? getAuthorSummary(author.id) : null;
}

export async function showcase<Journal>(owner: string) {
  if (apiConfig.backend === "mock") return;
  const result = await (sharedAccount ? toolPublic() : pb()).send<{owner:string;view:Partial<Journal>|null}>("/api/lemo/cabinet/showcase", {
    ...(sharedAccount ? { credentials: "omit" as const, redirect: "error" as const } : {}),
    method: "GET", query: { owner }, cache: "no-store", requestKey: null,
  }).catch(() => null);
  return result?.owner === owner ? result.view ?? undefined : undefined;
}
