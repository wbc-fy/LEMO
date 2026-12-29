import { businessApi } from "@/lib/edition/business";
import { pb, sessionUserId, toolUserId, toolToken } from "./pocketbase";
import { sharedAccount } from "./api/core/site-routing";

const photoToken = () => sharedAccount ? toolToken() : pb().authStore.token;
import type { Row } from "./api/core/records";
import type { PhotoEdit } from "./api/core/media";

type Ticket = { uploadUrl: string; fields: Record<string, string>; expiresAt: number };
type Grant = { id: string; tickets: Ticket[] };
type Job = {
  owner: string;
  grant: Promise<Grant>;
  ready: Promise<void>;
  controller: AbortController;
  committed: boolean;
  source: File;
  retry: () => Promise<void>;
};
const jobs = new WeakMap<File, Job>();
// 国际站续签会更换令牌。按账号隔离上传任务，不在缓存中长期保留令牌。
function activeOwner() {
  if (sharedAccount) {
    const site = sessionUserId(), owner = toolUserId();
    return site && owner && toolToken() ? site + ":" + owner : undefined;
  }
  const store = pb().authStore;
  return store.token && store.record?.id;
}
function requireOwner(owner = activeOwner()) {
  if (!owner || activeOwner() !== owner) throw Error("账号已切换，请重新选择照片");
  return owner;
}
// 直传时选择器持有展示图，草稿还要保留生成高清图所需的源文件。
export function originalPhoto(file: File) {
  return jobs.get(file)?.source ?? file;
}

/** IndexedDB 取回的文件没有内存里的上传凭据，确认保存时重新申请。 */
export async function prepareEditPhotos(files: File[], checkAccount?: () => void) {
  if (!directEnabled() || !navigator.onLine) {
    await waitForDisplay(files);
    return files;
  }
  const pending: File[] = [];
  for (const file of files) {
    const job = jobs.get(file);
    if (!job) pending.push(file);
    else {
      try { await job.ready; }
      catch {
        if (job.controller.signal.aborted) throw Error("已取消照片上传");
        pending.push(file);
      }
    }
  }
  if (!pending.length) return files;
  if (pending.some(file => file.type === "image/gif")) throw Error("直传暂不支持动图，请选择静态照片");
  const fresh = await prepareDirect(pending.map(originalPhoto), new AbortController().signal, () => {}, checkAccount);
  await waitForDisplay(fresh);
  const replacements = new Map(pending.map((file, i) => [file, fresh[i]]));
  return files.map(file => replacements.get(file) ?? file);
}
export const directEnabled = () =>
  Boolean(
    process.env.NEXT_PUBLIC_PHOTO_CDN && process.env.NEXT_PUBLIC_PHOTO_UPLOAD === "1" && photoToken() && (!sharedAccount || activeOwner()),
  );

async function call<T>(data: object, signal?: AbortSignal): Promise<T> {
  const owner = sharedAccount ? requireOwner() : undefined;
  const token = photoToken();
  if (!token) throw Error("请登录后同步照片");
  const res = await fetch(businessApi("/api/cabinet/photos"), {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: token },
    ...(sharedAccount ? { credentials: "omit" as const, redirect: "error" as const } : {}),
    body: JSON.stringify(data),
    signal,
  });
  if (!res.ok) throw Error(res.status === 429 ? "照片空间不足" : "照片同步失败，请重试");
  const result = await res.json();
  if (owner) requireOwner(owner);
  return result;
}

async function encode(bitmap: ImageBitmap, edge: number, limit: number, q: number) {
  const canvas = document.createElement("canvas");
  const scale = Math.min(1, edge / Math.max(bitmap.width, bitmap.height));
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  try {
    const ctx = canvas.getContext("2d");
    if (!ctx) throw Error("无法处理照片");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    for (const quality of [q, q - 0.09, q - 0.18, 0.55, 0.4]) {
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
      if (blob?.type === "image/jpeg" && blob.size <= limit) return blob;
    }
    throw Error("无法压缩照片");
  } finally {
    canvas.width = canvas.height = 0;
  }
}

// 根据网络提示和失败反馈调整页面内并发，展示优先于高清。
const connection = (typeof navigator !== "undefined" ? navigator : null) as
  | (Navigator & { connection?: { effectiveType: string; saveData: boolean } })
  | null;
const slow = connection?.connection?.saveData || /2g|3g/.test(connection?.connection?.effectiveType || "");
let active = 0,
  limit = slow ? 2 : 5;
const queue: (() => void)[] = [];
function pump() {
  while (active < limit && queue.length) {
    active++;
    queue.shift()!();
  }
}
async function put(ticket: Ticket, blob: Blob, signal: AbortSignal, owner: string, background = false) {
  for (let attempt = 0; attempt < 3; attempt++) {
    signal.throwIfAborted();
    await new Promise<void>((resolve) => {
      if (background) queue.push(resolve);
      else queue.unshift(resolve);
      pump();
    });
    try {
      signal.throwIfAborted();
      requireOwner(owner);
      const form = new FormData();
      for (const [k, v] of Object.entries(ticket.fields)) form.append(k, v);
      form.append("file", blob, "photo.jpg");
      const res = await fetch(ticket.uploadUrl, {
        method: "POST",
        body: form,
        priority: background ? "low" : "high",
        signal: AbortSignal.any([signal, AbortSignal.timeout(45000)]),
      });
      // 上一次成功但响应丢失时 OSS 拒绝覆盖，仍需业务端核验。
      if (!res.ok && res.status !== 409) throw Error("上传失败");
      if (!slow) limit = Math.min(6, limit + 1);
      return;
    } catch (err) {
      if (signal.aborted || activeOwner() !== owner || attempt === 2) throw err;
      limit = Math.max(2, limit - 1);
    } finally {
      active--;
      pump();
    }
    await new Promise((resolve) => setTimeout(resolve, 250 * (attempt + 1)));
  }
}

export function cancelPhoto(file?: File) {
  const job = file && jobs.get(file);
  if (job && !job.committed) job.controller.abort();
}

// 刚确认的展示图用同一批签名直接读取。仅存于本页内存，序列化仍保留稳定入口。
const recent = new Map<string, { url: string; until: number; owner: string }>();
export function currentDisplayUrl(stable: string) {
  const entry = recent.get(stable);
  if (entry && entry.until > Date.now() && entry.owner === activeOwner()) return entry.url;
  return stable;
}

function rememberDisplays(ids: string[], displays: string[] | undefined, removed: string[], owner: string) {
  const stable = (id: string) => "/api/cabinet/photos?id=" + id + "&edge=1440";
  for (const name of removed) if (name.startsWith("oss:")) recent.delete(stable(name.slice(4)));
  const loads: Promise<void>[] = [];
  if (!displays || !ids.length) return loads;
  const until = Date.now() + 60000;
  for (let i = 0; i < ids.length; i++) {
    const url = displays[i];
    if (!url?.startsWith(process.env.NEXT_PUBLIC_PHOTO_CDN + "/" + ids[i] + "/1440.jpg?auth_key=")) continue;
    if (recent.size >= 36) recent.delete(recent.keys().next().value!);
    recent.set(stable(ids[i]), { url, until, owner });
    // 只预取已绑定的新展示图。详情页复用同 URL 的在途请求，失败时仍可按需加载。
    if (!slow && typeof Image === "function") {
      loads.push(new Promise<void>((resolve) => {
        const image = new Image();
        image.fetchPriority = "high";
        image.onload = image.onerror = () => resolve();
        image.src = url;
      }).catch(() => {}));
    }
  }
  return loads;
}

function connectPhotos() {
  const base = process.env.NEXT_PUBLIC_PHOTO_CDN;
  if (!base || !base.startsWith("https://") || document.head.querySelector("link[data-cabinet-cdn]")) return;
  const link = document.createElement("link");
  link.rel = "preconnect";
  link.href = new URL(base).origin;
  link.dataset.cabinetCdn = "";
  document.head.appendChild(link);
}

export async function prepareDirect(files: File[], signal: AbortSignal, progress: (s: string) => void, checkAccount?: () => void) {
  const owner = requireOwner();
  let done = 0;
  connectPhotos();
  // 高内存设备可重叠两份小文件的解码。大文件和设备信息未知时仍逐张释放位图。
  const parallel = !slow && navigator.hardwareConcurrency > 2;
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 0;
  const decodeWidth = parallel && memory >= 8 && files.every(f => f.size < 3_000_000) ? 2 : 1;
  type Encoded = { file: File; thumb: Blob; source: File };
  const tasks: Promise<Encoded>[] = [];
  async function reserve(group: Promise<Encoded>[]) {
    const batch = await Promise.all(group);
    signal.throwIfAborted();
    checkAccount?.();
    requireOwner(owner);
    const grants = call<Grant[]>(
      { action: "reserve", items: batch.map((b) => [b.thumb.size, b.file.size, 2000000]) },
      signal,
    );
    batch.forEach(({ thumb, file, source }, i) => {
      const controller = new AbortController();
      const grant = grants.then((g) => g[i]);
      const upload = () =>
        grant.then(async ({ tickets }) => {
          const abort = AbortSignal.any([signal, controller.signal]);
          await Promise.all([put(tickets[1], file, abort, owner), put(tickets[0], thumb, abort, owner)]);
          progress("展示图已上传 " + ++done + "/" + files.length);
        });
      const ready = upload();
      void ready.catch(() => {
        if (!controller.signal.aborted && !signal.aborted) progress("部分照片待重试");
      });
      jobs.set(file, { owner, grant, ready, controller, source, committed: false, retry: upload });
    });
  }
  const groups: Promise<void>[] = [];
  let start = 0;
  async function processFile(source: File, index: number) {
    signal.throwIfAborted();
    progress("处理照片 " + (index + 1) + "/" + files.length);
    const bitmap = await createImageBitmap(source);
    try {
      signal.throwIfAborted();
      // encode 在首次 await 前已将像素绘入小画布，此处即可释放原图。
      return Promise.all([
        encode(bitmap, 480, 180000, 0.82),
        encode(bitmap, 1440, 500000, slow ? 0.8 : 0.83),
      ]).then(([thumb, view]) => ({
        file: new File([view], "photo.jpg", { type: "image/jpeg" }), thumb, source,
      }));
    } finally {
      bitmap.close();
    }
  }
  for (const source of files) {
    if (tasks.length >= decodeWidth) await tasks[tasks.length - decodeWidth];
    const task = processFile(source, tasks.length);
    void task.catch(() => {});
    tasks.push(task);
    if (tasks.length === 1 || tasks.length - start === 2 || tasks.length === files.length) {
      const group = reserve(tasks.slice(start));
      void group.catch(() => {});
      groups.push(group);
      start = tasks.length;
    }
  }
  await Promise.all(groups);
  return (await Promise.all(tasks)).map(item => item.file);
}

function notify(message: string) {
  window.dispatchEvent(new CustomEvent("lemo-photo", { detail: message }));
}

export async function commitDirect(collection: string, recordId: string, edit: PhotoEdit, base?: string) {
  const owner = requireOwner();
  const list = edit.add.map((f) => jobs.get(f));
  if (list.some((j) => !j)) throw Error("请重新选择照片");
  const pending = list as Job[];
  for (const job of pending) requireOwner(job.owner);
  await waitForDisplay(edit.add);
  const grants = await Promise.all(pending.map((j) => j.grant));
  requireOwner(owner);
  const batch = { collection, recordId, items: grants.map((g) => g.id) };
  const { row, hdTickets, displays } = await call<{ row: Row; hdTickets: Ticket[]; displays?: string[] }>({
    ...batch,
    action: "confirm",
    keep: edit.keep,
    remove: edit.remove,
    base,
  });
  requireOwner(owner);
  const loads = rememberDisplays(batch.items, displays, edit.remove, owner);
  if (pending.length) {
    notify("展示图已保存，高清同步中，请保持页面打开");
    pending.forEach((j) => {
      j.committed = true;
    });
    // 展示确认后再串行解码上传，留出连接与内存给新选的展示图。
    let next = 0;
    async function sync() {
      while (next < pending.length) {
        requireOwner(owner);
        const i = next++,
          j = pending[i];
        const bitmap = await createImageBitmap(j.source);
        let hd: Blob;
        try {
          hd = await encode(bitmap, 2560, 2000000, 0.93);
        } finally {
          bitmap.close();
        }
        await put(hdTickets[i], hd, j.controller.signal, owner, true);
      }
    }
    // 等待展示图读取，最长让出 1.2 秒，避免慢请求阻断高清同步。
    const displayWindow = loads.length
      ? Promise.race([Promise.all(loads), new Promise<void>(resolve => setTimeout(resolve, 1200))])
      : new Promise<void>((resolve) => {
          if (typeof requestIdleCallback === "function") requestIdleCallback(() => resolve(), { timeout: 500 });
          else setTimeout(resolve, 0);
        });
    void displayWindow
      .then(sync)
      .then(() => {
        requireOwner(owner);
        return call({ ...batch, action: "hd" });
      })
      .then(
        () => { if (activeOwner() === owner) notify("高清照片已同步"); },
        () => { if (activeOwner() === owner) notify("高清同步失败，展示图仍可用"); },
      );
  }
  return row;
}

export async function waitForDisplay(files: File[]) {
  await Promise.all(
    files.map(async (file) => {
      const job = jobs.get(file);
      if (!job) return;
      try {
        await job.ready;
      } catch {
        if (job.controller.signal.aborted) throw Error("已取消照片上传");
        job.ready = job.retry();
        await job.ready;
      }
    }),
  );
}

export function hasDirect(files: File[]) {
  return files.some((f) => jobs.has(f));
}
