import { pb, persistedUserId, sessionUserId } from "@/lib/pocketbase";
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
  const url = pb().files.getURL({ collectionName: collection, id: b.id }, name, thumb ? { thumb: "320x320" } : {});
  return owner ? url + "#lemo-review" : url;
}

export function getAlbumRecord(ownerId: string, id: string) {
  return pb().collection("owned_models").getFirstListItem<{ id: string }>(
    "ownerId=" + q(ownerId) + " && legacyId=" + q(id), { fields: "id", requestKey: rk() });
}

export function listAlbums(record: string, owner: boolean) {
  return pb().collection(collection).getFullList<Album>({
    filter: "model=" + q(record) + (owner ? "" : " && published=true"),
    sort: "-created,-id", requestKey: rk(),
  });
}

export async function setAlbumLead(ownerId: string, model: string, picks: string[], whole?: string) {
  requireOwner(ownerId);
  await pb().send("/api/lemo/cabinet/album-lead", {
    method: "POST", body: { model, picks, whole }, requestKey: rk(),
  });
}

export async function updateAlbumPhotos(ownerId: string, album: Album, photoOrder: string[]) {
  requireOwner(ownerId);
  return pb().collection(collection).update<Album>(album.id, {
    basePhotos: album.photo, photoOrder,
  }, { requestKey: rk() });
}

export async function removeAlbum(ownerId: string, id: string) {
  requireOwner(ownerId);
  await pb().collection(collection).delete(id);
}

// 队列负责持久化和压缩。这里按任务编号核对已上传的批次，切号时保留队列。
export async function uploadAlbum(job: AlbumInput & { id: string }, data: FormData) {
  const albums = pb().collection(collection);
  if (!isAlbumOwner(job.owner)) return false;
  if (job.append) {
    const row = await albums.getOne(job.append, { requestKey: rk() });
    if (row.model !== job.model || row.ownerId !== job.owner || row.published !== job.published) throw Error("changed");
    if (row.photo.some((name: string) => name.startsWith("a" + job.id))) return true;
    if (JSON.stringify(row.photo) !== JSON.stringify(job.base)) throw Error("changed");
    if (!isAlbumOwner(job.owner)) return false;
    await albums.update(job.append, data, { requestKey: rk() });
  } else {
    // 固定记录 ID。刷新或网络中断后重放同一笔任务不会再创建第二个图集。
    data.set("id", job.id);
    data.set("model", job.model);
    data.set("ownerId", job.owner);
    data.set("title", job.title);
    data.set("published", String(job.published));
    try {
      await albums.create(data, { requestKey: rk() });
    } catch (error) {
      if ((error as {status?: number}).status !== 400 || !isAlbumOwner(job.owner)) throw error;
      const existing = await albums.getOne(job.id, { requestKey: rk() }).catch(() => null);
      if (existing?.ownerId !== job.owner || existing.model !== job.model) throw error;
    }
  }
  return true;
}
