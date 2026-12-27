import { uploadConfig } from "@/lib/config";
import { pb, persistedUserId, sessionUserId } from "@/lib/pocketbase";
import { rk } from "@/lib/api/core";
import { transaction } from "./offline/db";
import { albumFile } from "./useAlbumPhotos";

type Input = {
  owner: string; model: string; title: string; published: boolean; files: File[];
  append?: string; base?: string[];
};
type Job = Input & { id: string; error?: string; retryable?: boolean };
export type AlbumStatus = Pick<Job, "id" | "title" | "append" | "error"> & { count: number };
export const albumEvent = "lemo:album-sync";
const marker = "lemo.album.outbox";
const prefix = (owner: string) => "album:" + owner + ":";
const key = (job: Job) => prefix(job.owner) + job.model + ":" + (job.append || job.id);
const range = (start: string) => IDBKeyRange.bound(start, start + "\uffff");
const live = new Map<string, File[]>();
const sameUser = (owner: string) => sessionUserId() === owner && persistedUserId() === owner;
const notify = (job: Job, saved = false) => window.dispatchEvent(new CustomEvent(albumEvent, {
  detail: { owner: job.owner, model: job.model, saved },
}));

export async function albumStatuses(owner: string, model: string): Promise<AlbumStatus[]> {
  const jobs = await transaction<Job[]>("readonly", store => store.getAll(range(prefix(owner) + model + ":")));
  return jobs.map(({id, title, append, error, files}) => ({id, title, append, error, count: files.length}));
}

export async function enqueueAlbum(input: Input) {
  if (!sameUser(input.owner)) throw Error("账号已切换，请返回展柜");
  const id = Array.from(crypto.getRandomValues(new Uint8Array(15)), n => (n % 36).toString(36)).join("");
  const job = { ...input, id };
  try {
    // 每个已有图集同一时间只接收一批，避免两个窗口抢占剩余张数。
    await transaction("readwrite", store => store.add(job, key(job)));
  } catch (error) {
    if (error instanceof DOMException && error.name === "ConstraintError") throw Error("该图集有照片待同步");
    throw Error("无法保存到本机，请检查剩余空间后重试");
  }
  if (navigator.onLine) live.set(id, input.files);
  try { localStorage.setItem(marker, "1"); } catch { /* 详情打开时也会检查本地队列 */ }
  notify(job);
  void flushAlbums().catch(() => {}).finally(() => live.delete(id));
}

async function send(job: Job) {
  const albums = pb().collection("owned_albums");
  const data = new FormData();
  const files = live.get(job.id) ?? job.files;
  for (const [i, source] of files.entries()) {
    if (!sameUser(job.owner)) return false;
    const file = await albumFile(source);
    if (file.size > uploadConfig.maxBytes || !uploadConfig.mimeTypes.includes(file.type)) throw Error("format");
    // 上传回包丢失时可认出已追加的批次，不再重复添加。
    data.append("photo", file, "a" + job.id + "_" + i + "." + file.type.split("/")[1]);
  }
  if (!sameUser(job.owner)) return false;
  if (job.append) {
    const row = await albums.getOne(job.append, { requestKey: rk() });
    if (row.model !== job.model || row.ownerId !== job.owner || row.published !== job.published) throw Error("changed");
    if (row.photo.some((name: string) => name.startsWith("a" + job.id))) return true;
    if (JSON.stringify(row.photo) !== JSON.stringify(job.base)) throw Error("changed");
    if (!sameUser(job.owner)) return false;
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
      if ((error as {status?: number}).status !== 400 || !sameUser(job.owner)) throw error;
      const existing = await albums.getOne(job.id, { requestKey: rk() }).catch(() => null);
      if (existing?.ownerId !== job.owner || existing.model !== job.model) throw error;
    }
  }
  return true;
}

async function sync(owner: string, retry?: string, discard = false) {
  const keys = await transaction("readonly", store => store.getAllKeys(range(prefix(owner))));
  for (const k of keys) {
    const job = await transaction<Job | undefined>("readonly", store => store.get(k));
    if (!job || job.owner !== owner || (retry && job.id !== retry)) continue;
    if (!sameUser(owner)) break;
    if (discard && retry && job.error) {
      await transaction("readwrite", store => store.delete(k));
      live.delete(job.id);
      notify(job);
      continue;
    }
    if (discard || !navigator.onLine || (job.error && !retry && !job.retryable)) continue;
    try {
      if (!await send(job)) break;
    } catch (error) {
      const {status, message, response} = error as {status?: number; message?: string; response?: {message?: string}};
      job.retryable = !["format", "changed"].includes(message ?? "") && (!status || status >= 500 || status === 429);
      job.error = message === "format" ? "照片格式或大小不支持" :
        message === "changed" ? "图集已变动，请核对后重新添加" :
        status === 429 ? response?.message || "稍后自动重试" :
        job.retryable ? "网络异常，稍后自动重试" : response?.message || "未能同步，请重试";
      await transaction("readwrite", store => store.put(job, k));
      live.delete(job.id);
      notify(job);
      continue;
    }
    await transaction("readwrite", store => store.delete(k));
    live.delete(job.id);
    notify(job, true);
  }
  if (!await transaction("readonly", store => store.count(range("album:")))) {
    try { localStorage.removeItem(marker); } catch { /* 仅用于加速启动 */ }
  }
}

let tail = Promise.resolve();
export function flushAlbums(retry?: string, discard = false) {
  const owner = persistedUserId();
  if (!owner || !sameUser(owner)) return Promise.resolve();
  const run = () => sync(owner, retry, discard);
  const task = tail.then(async () => {
    if (navigator.locks) await navigator.locks.request(prefix(owner), run);
    else await run();
  });
  tail = task.catch(() => {});
  return task;
}
