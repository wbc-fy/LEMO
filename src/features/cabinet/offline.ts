import type { CollectionSet, OwnedModel, VirtualCollectible } from "@/lib/types";
import { apiConfig } from "@/lib/config";
import { cabinetBridge } from "@/lib/nativeCabinet";
import { persistedToken, persistedUserId, sessionUserId } from "@/lib/pocketbase";
import { CURRENT_USER_ID } from "@/lib/mock/users";
import { addOwnedModel, syncOwnedModTags } from "@/lib/api/cabinet";
import { remoteBoot, serializeOwnedModel } from "@/lib/api/core";

export type Snapshot = { models: OwnedModel[]; virtual: VirtualCollectible[]; sets: CollectionSet[]; stage: OwnedModel[] };
export type Pending = { item: OwnedModel; files: File[]; coverIndex: number; parts: string[]; modNote: string };
export const syncEvent = "lemo:cabinet-sync";
export const mock = apiConfig.backend === "mock";
const account = () => mock ? CURRENT_USER_ID : persistedUserId();
const namespace = (owner: string) => (mock ? "demo:" : "user:") + owner;
const pendingKey = (owner: string) => "queue:" + namespace(owner) + ":";
const savedKey = (owner: string) => "snapshot:" + namespace(owner);

export function transaction<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    const open = indexedDB.open("lemo.cabinet.offline", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("records");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      try {
        const tx = db.transaction("records", mode);
        const request = run(tx.objectStore("records"));
        tx.oncomplete = () => resolve(request.result);
        tx.onabort = () => reject(tx.error);
      } catch (error) { reject(error); }
      finally { db.close(); }
    };
  });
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

export async function enqueue(job: Pending) {
  if (job.item.ownerId !== account()) throw Error("账号已切换，请返回展柜");
  const key = pendingKey(job.item.ownerId) + job.item.id;
  try {
    await transaction("readwrite", store => store.put(job, key));
  } catch {
    throw Error("本机存储不足或不可用，未入柜，请保留照片并重试");
  }
  try { localStorage.setItem("lemo.cabinet.outbox", "1"); } catch { /* IndexedDB 为准 */ }
  window.dispatchEvent(new CustomEvent(syncEvent, { detail: { owner: job.item.ownerId } }));
  if (cabinetBridge()) setTimeout(() => void flushCabinet().catch(() => {}), 0);
  return localItem(job);
}

/** 新增统一入口。只有事务落盘后才可以向用户承诺联网补传。 */
export async function addOrQueue(job: Pending) {
  const { item, files, coverIndex } = job;
  if (navigator.onLine && !(files.length && cabinetBridge())) {
    try {
      const saved = await addOwnedModel(item, files, coverIndex, !mock);
      return { saved, queued: false };
    } catch (error) {
      const status = (error as { status?: number })?.status;
      if (mock || (status && status >= 400 && status < 500 && status !== 408)) throw error;
    }
  }
  return { saved: await enqueue(job), queued: true };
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

async function upload(job: Pending) {
  const { item, files, coverIndex, parts, modNote } = job;
  if (mock) {
    // 演示站没有远端存储，沿用本地入柜接口，不报告云端成功。
    if (files.length) await transaction("readwrite", store => store.put(job, "demoPhotos:" + item.ownerId + ":" + item.id));
    await addOwnedModel(item);
    return localItem(job);
  }
  if (!await remoteBoot() || sessionUserId() !== item.ownerId) throw Error();
  const saved = await addOwnedModel(item, files, coverIndex, true);
  if (sessionUserId() !== item.ownerId) throw Error();
  if ((parts.length || modNote) && !await syncOwnedModTags(item.id, parts, modNote, item.ownerId)) throw Error();
  return saved;
}

async function nativeTransfer(job: Pending, retry: boolean) {
  const bridge = cabinetBridge();
  if (!bridge || !job.files.length || mock) return true;
  const { ownerId: owner, id } = job.item;
  if (sessionUserId() !== owner) throw Error();
  const auth = { owner, id, api: apiConfig.pbUrl.replace(/\/+$/, ""), token: persistedToken() };
  const status = await bridge(retry ? "retry" : "status", auth);
  if (status?.state === "done") return true;
  if (status?.state === "missing") {
    // 每次只跨桥一张，返回展柜不等待照片编码和网络。
    for (const [index, file] of job.files.entries()) {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(",")[1]);
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      if (sessionUserId() !== owner) throw Error();
      await bridge("file", { owner, id, index, base64 });
    }
    if (sessionUserId() !== owner) throw Error();
    await bridge("commit", { ...auth, job: {
      row: serializeOwnedModel(job.item), types: job.files.map(file => file.type),
      coverIndex: Math.max(0, job.coverIndex),
    } });
  }
  return false;
}

let poll: number | undefined;
let running: Promise<void> | undefined;
export function flushCabinet(retry = false) {
  return running ??= flush(retry).finally(() => { running = undefined; });
}
async function flush(retry: boolean) {
  const owner = account();
  if ((!navigator.onLine && !cabinetBridge()) || !owner) return;
  const run = async () => {
    for (const job of await pendingRows(owner)) {
      if (account() !== owner || job.item.ownerId !== owner) break;
      let saved: OwnedModel;
      try {
        if (!await nativeTransfer(job, retry)) {
          if (navigator.onLine && !document.hidden) {
            clearTimeout(poll);
            poll = window.setTimeout(() => void flushCabinet().catch(() => {}), 2500);
          }
          continue;
        }
        if (!navigator.onLine) continue;
        saved = await upload(job);
      } catch {
        window.dispatchEvent(new CustomEvent(syncEvent, { detail: { owner, failed: true } }));
        continue;
      }
      const snap = await readSnapshot(owner);
      if (snap) await saveSnapshot(owner, { ...snap, models: [mock ? job.item : saved, ...snap.models.filter(m => m.id !== saved.id)] });
      await transaction("readwrite", store => store.delete(pendingKey(owner) + saved.id));
      if (job.files.length && sessionUserId() === owner) {
        void cabinetBridge()?.("ack", { owner, id: saved.id, token: persistedToken(), api: apiConfig.pbUrl.replace(/\/+$/, "") }).catch(() => {});
      }
      window.dispatchEvent(new CustomEvent(syncEvent, { detail: { owner, saved } }));
    }
  };
  if (navigator.locks) await navigator.locks.request(pendingKey(owner), run);
  else await run();
  if (!await transaction("readonly", store => store.count(IDBKeyRange.bound("queue:", "queue:\uffff")))) {
    localStorage.removeItem("lemo.cabinet.outbox");
  }
}
