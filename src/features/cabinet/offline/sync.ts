import type { OwnedModel } from "@/lib/types";
import { cabinetBridge } from "@/lib/nativeCabinet";
import { acknowledgeNative, nativeTransfer } from "./native";
import {
  account, canSync, clearMarkerIfEmpty, confirmJob, localItem,
  pendingKey, pendingRows, queueJob, type Pending,
} from "./store";
import { tryAdd, unmappedParts, upload } from "./upload";

export const syncEvent = "lemo:cabinet-sync";
type Progress =
  | { state: "pending" | "syncing" }
  | { state: "conflict" | "failed"; failed: true }
  | { state: "synced"; saved: OwnedModel };
export type CabinetSyncDetail = { owner: string; id: string } & Progress;

// 进度仅在当前页广播。未确认的任务始终留在队列，重新打开时可继续补传。
function notify(job: Pending, progress: Progress) {
  const { ownerId: owner, id } = job.item;
  if (account() !== owner) return;
  window.dispatchEvent(new CustomEvent<CabinetSyncDetail>(syncEvent, { detail: { owner, id, ...progress } }));
}

const running = new Map<string, Promise<void>>();
const polling = new Map<string, number>();

// 当前一轮可能已取完列表或经过待复查的任务，等它结束后再读一次。
async function flushAfterCurrent(owner: string) {
  await running.get(owner)?.catch(() => {});
  if (owner === account()) await flushCabinet().catch(() => {});
}

export async function enqueue(job: Pending) {
  const owner = job.item.ownerId;
  await queueJob(job);
  if (owner !== account()) throw Error("账号已切换，请返回展柜");
  notify(job, { state: "pending" });
  if (cabinetBridge()) setTimeout(() => void flushAfterCurrent(owner), 0);
  return localItem(job);
}

/** 只有事务落盘后才可以向用户承诺联网补传。 */
export async function addOrQueue(job: Pending) {
  const saved = await tryAdd(job);
  if (saved) return { saved, queued: false };
  return { saved: await enqueue(job), queued: true };
}

function pollNative(owner: string) {
  if (!navigator.onLine || document.hidden || polling.has(owner)) return;
  polling.set(owner, window.setTimeout(() => {
    polling.delete(owner);
    void flushAfterCurrent(owner);
  }, 2500));
}

async function flush(owner: string, retry: boolean) {
  if (account() !== owner) return;
  for (const job of await pendingRows(owner)) {
    if (account() !== owner) break;
    if (job.item.ownerId !== owner) continue;
    if (unmappedParts(job)) {
      notify(job, { state: "conflict", failed: true });
      continue;
    }
    try {
      if (!await nativeTransfer(job, retry)) {
        // 原生仍在排队时避免反复广播同一进度，监听者会重新读取含照片的列表。
        pollNative(owner);
        continue;
      }
      if (!navigator.onLine || account() !== owner) continue;
      notify(job, { state: "syncing" });
      const saved = await upload(job);
      if (!await confirmJob(job, saved) || !canSync(owner)) continue;
      void acknowledgeNative(job).catch(() => {});
      notify(job, { state: "synced", saved });
    } catch (error) {
      const conflict = (error as { status?: number })?.status === 409;
      notify(job, { state: conflict ? "conflict" : "failed", failed: true });
    }
  }
  await clearMarkerIfEmpty();
}

// 按账号合并自动触发。显式重试必须排在在途请求之后，不能丢失传给原生的 retry 指令。
export function flushCabinet(retry = false): Promise<void> {
  const owner = account();
  if (!owner || (!navigator.onLine && !cabinetBridge())) return Promise.resolve();
  const previous = running.get(owner);
  if (previous && !retry) return previous;
  const run = () => flush(owner, retry);
  const task = (previous ?? Promise.resolve()).catch(() => {}).then(async () => {
    if (navigator.locks) await navigator.locks.request(pendingKey(owner), run);
    else await run();
  }).finally(() => {
    if (running.get(owner) === task) running.delete(owner);
  });
  running.set(owner, task);
  return task;
}
