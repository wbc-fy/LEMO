import type { CollectionSet, OwnedModel, VirtualCollectible } from "@/lib/types";
import { apiConfig } from "@/lib/config";
import { persistedUserId, sessionUserId } from "@/lib/pocketbase";
import { CURRENT_USER_ID } from "@/lib/mock/users";
import { uid15 } from "@/lib/utils";
import { transaction } from "./db";

export type Snapshot = { models: OwnedModel[]; virtual: VirtualCollectible[]; sets: CollectionSet[]; stage: OwnedModel[] };
export type Pending = { item: OwnedModel; files: File[]; coverIndex: number; parts: string[]; modNote: string; queueId?: string };

export const mock = apiConfig.backend === "mock";
export const account = () => mock ? CURRENT_USER_ID : persistedUserId();
const namespace = (owner: string) => (mock ? "demo:" : "user:") + owner;
export const pendingKey = (owner: string) => "queue:" + namespace(owner) + ":";
const savedKey = (owner: string) => "snapshot:" + namespace(owner);

const marker = "lemo.cabinet.outbox";

// 离线读取使用落盘的账号。提交和确认前还要核对已经水合的会话。
export function canSync(owner: string) {
  return account() === owner && (mock || sessionUserId() === owner);
}

export function pendingRows(owner: string): Promise<Pending[]> {
  const start = pendingKey(owner);
  return transaction("readonly", store => store.getAll(IDBKeyRange.bound(start, start + "\uffff")));
}

export function localItem(job: Pending): OwnedModel {
  if (!job.files.length) return job.item;
  const photos = job.files.map((file, i) => {
    const url = URL.createObjectURL(file);
    return { filename: "local-" + i, url, urlLg: url, urlFull: url };
  });
  const cover = photos[job.coverIndex] ?? photos[0];
  return { ...job.item, photos, cover: { ...job.item.cover, url: cover.url, photo: cover.filename } };
}

export function saveSnapshot(owner: string, snap: Snapshot) {
  if (account() !== owner) return;
  return transaction("readwrite", store => store.put(snap, savedKey(owner)));
}
export async function readSnapshot(owner: string) {
  return transaction<Snapshot | undefined>("readonly", store => store.get(savedKey(owner)));
}

// 演示站也把照片放在 IndexedDB，避免多图撑满文字草稿使用的 localStorage。
export async function demoPhotos(owner: string, items: OwnedModel[]) {
  if (!mock) return items;
  const saved = await transaction<Pending[]>("readonly", store => store.getAll(
    IDBKeyRange.bound("demoPhotos:" + owner + ":", "demoPhotos:" + owner + ":\uffff")));
  return items.map(item => {
    const job = saved.find(row => row.item.id === item.id);
    return job && !item.photos?.length ? localItem({ ...job, item }) : item;
  });
}

// 只给新任务分配批次号。旧任务仍可直接读取、重试和确认，无需升级库。
export async function queueJob(job: Pending) {
  const { ownerId, id } = job.item;
  if (!ownerId || ownerId !== account()) throw Error("账号已切换，请返回展柜");
  try {
    // 原生队列和云端新增按藏品编号去重。覆盖待办会把原照片的回执误当作新稿成功。
    await transaction("readwrite", store => store.add({ ...job, queueId: uid15() }, pendingKey(ownerId) + id));
  } catch (error) {
    if ((error as { name?: string })?.name === "ConstraintError")
      throw Object.assign(Error("这件藏品已在等待上传，请保留当前内容并核对展柜"), { status: 409 });
    throw Error("本机存储不足或不可用，未入柜，请保留照片并重试");
  }
  try { localStorage.setItem(marker, "1"); } catch { /* IndexedDB 为准 */ }
}

// 本次确认不能清掉另一页重新入队的任务。比对、更新最新快照、出队必须同成同败。
export async function confirmJob(job: Pending, saved: OwnedModel) {
  const { ownerId: owner, id } = job.item;
  if (saved.id !== id || saved.ownerId !== owner || !canSync(owner)) return false;
  const key = pendingKey(owner) + id;
  let accepted = false;
  await transaction("readwrite", store => {
    const pending = store.get(key);
    pending.onsuccess = () => {
      const current: Pending | undefined = pending.result;
      if (!current || current.item.ownerId !== owner || current.item.id !== id || current.queueId !== job.queueId) return;
      const snapshot = store.get(savedKey(owner));
      snapshot.onsuccess = () => {
        if (!canSync(owner)) return;
        const snap: Snapshot | undefined = snapshot.result;
        if (snap) {
          const models = [mock ? job.item : saved, ...snap.models.filter(m => m.id !== id)];
          store.put({ ...snap, models }, savedKey(owner));
        }
        if (mock && job.files.length) store.put(job, "demoPhotos:" + owner + ":" + id);
        store.delete(key);
        accepted = true;
      };
    };
    return pending;
  });
  return accepted;
}

export async function clearMarkerIfEmpty() {
  const count = await transaction("readonly", store => store.count(IDBKeyRange.bound("queue:", "queue:\uffff")));
  if (!count) {
    try { localStorage.removeItem(marker); } catch { /* 提示标记不可用不影响已提交的任务 */ }
  }
}
