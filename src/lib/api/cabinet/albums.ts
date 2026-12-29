import { checkedRead, cabinetOwner, cabinetClient, cabinetPublic, reader, readOwner } from "./identity";
import { sharedAccount } from "../core/site-routing";
import { persistedUserId, sessionUserId } from "@/lib/pocketbase";
import { q, rk } from "../core";

export type Album = { id: string; collectionId: string; title: string; lead: string; photo: string[]; published: boolean; created: string };
export type AlbumInput = {
  owner: string; model: string; title: string; published: boolean; files: File[];
  append?: string; base?: string[];
};
const collection = "owned_albums";

export const isAlbumOwner = (owner: string) => sessionUserId() === owner && persistedUserId() === owner;

function requireOwner(ownerId: string) {
  if (sessionUserId() !== ownerId) throw Error("账号已切换，请返回展柜");
}

// 本人查看图集时，文件凭证在真正读取照片时获取，避免长时间停留后失效。
export function albumPhotoUrl(b: Album, name: string, owner: boolean, thumb = false) {
  const url = (sharedAccount ? cabinetPublic() : cabinetClient()).files.getURL({ collectionName: collection, id: b.id }, name, thumb ? { thumb: "320x320" } : {});
  return owner ? url + "#lemo-review" : url;
}

export function getAlbumRecord(ownerId: string, id: string) {
  return reader(ownerId).collection("owned_models").getFirstListItem<{ id: string }>(
    "ownerId=" + q(readOwner(ownerId)) + " && legacyId=" + q(id), { fields: "id", requestKey: rk() });
}

export function listAlbums(record: string, owner: boolean) {
  return checkedRead(() => (sharedAccount && !owner ? cabinetPublic() : cabinetClient()).collection(collection).getFullList<Album>({
    filter: "model=" + q(record) + (owner ? "" : " && published=true"),
    sort: "-created,-id", requestKey: rk(),
  }));
}

export async function setAlbumLead(ownerId: string, model: string, picks: string[], whole?: string) {
  requireOwner(ownerId);
  await cabinetClient().send("/api/lemo/cabinet/album-lead", {
    method: "POST", body: { model, picks, whole }, requestKey: rk(),
  });
}

export async function updateAlbumPhotos(ownerId: string, album: Album, photoOrder: string[]) {
  requireOwner(ownerId);
  return cabinetClient().collection(collection).update<Album>(album.id, {
    basePhotos: album.photo, photoOrder,
  }, { requestKey: rk() });
}

export async function removeAlbum(ownerId: string, id: string) {
  requireOwner(ownerId);
  await cabinetClient().collection(collection).delete(id);
}

// 队列负责持久化和压缩。这里按任务编号核对已上传的批次，切号时保留队列。
export async function uploadAlbum(job: AlbumInput & { id: string }, data: FormData) {
  const albums = cabinetClient().collection(collection);
  if (!isAlbumOwner(job.owner)) return false;
  const remote = cabinetOwner(job.owner);
  if (job.append) {
    const row = await albums.getOne(job.append, { requestKey: rk() });
    if (!isAlbumOwner(job.owner) || cabinetOwner(job.owner) !== remote) return false;
    if (row.model !== job.model || row.ownerId !== remote || row.published !== job.published) throw Error("changed");
    if (row.photo.some((name: string) => name.startsWith("a" + job.id))) return true;
    if (JSON.stringify(row.photo) !== JSON.stringify(job.base)) throw Error("changed");
    if (!isAlbumOwner(job.owner)) return false;
    await albums.update(job.append, data, { requestKey: rk() });
  } else {
    // 固定记录 ID。刷新或网络中断后重放同一笔任务不会再创建第二个图集。
    data.set("id", job.id);
    data.set("model", job.model);
    data.set("ownerId", remote);
    data.set("title", job.title);
    data.set("published", String(job.published));
    try {
      await albums.create(data, { requestKey: rk() });
    } catch (error) {
      if ((error as {status?: number}).status !== 400 || !isAlbumOwner(job.owner)) throw error;
      const existing = await albums.getOne(job.id, { requestKey: rk() }).catch(() => null);
      if (existing?.ownerId !== remote || existing.model !== job.model) throw error;
    }
  }
  return isAlbumOwner(job.owner) && cabinetOwner(job.owner) === remote;
}
