import { pocketBuild } from "@/lib/pocketBuild";
import { createCabinetSync, type Progress } from "@lemo/cabinet/offline";
import type { OwnedModel } from "@/lib/types";
import { cabinetBridge } from "@/lib/nativeCabinet";
import { acknowledgeNative, nativeTransfer } from "./native";
import {
  account, canSync, clearMarkerIfEmpty, confirmJob, localItem,
  pendingKey, pendingRows, queueJob, type Pending,
} from "./store";
import { tryAdd, unmappedParts, upload } from "./upload";

export const syncEvent = "lemo:cabinet-sync";
export type CabinetSyncDetail = { owner: string; id: string } & Progress<OwnedModel>;

// 进度仅在当前页广播。未确认的任务始终留在队列，重新打开时可继续补传。
function notify(job: Pending, progress: Progress<OwnedModel>) {
  const { ownerId: owner, id } = job.item;
  if (account() !== owner) return;
  window.dispatchEvent(new CustomEvent<CabinetSyncDetail>(syncEvent, { detail: { owner, id, ...progress } }));
}

const polling = new Map<string, number>();

function pollNative(owner: string) {
  if (!navigator.onLine || document.hidden || polling.has(owner)) return;
  polling.set(owner, window.setTimeout(() => {
    polling.delete(owner);
    void flushAfterCurrent(owner);
  }, 2500));
}

const { flushAfterCurrent, flushCabinet, enqueue, addOrQueue } = createCabinetSync<OwnedModel, Pending>({
  account: () => account(), canSync: owner => canSync(owner), notify, pollNative,
  pendingRows: owner => pendingRows(owner), queueJob: job => queueJob(job), localItem: job => localItem(job),
  unmappedParts: job => unmappedParts(job), nativeTransfer: (job, retry) => nativeTransfer(job, retry),
  tryAdd: job => tryAdd(job), upload: job => upload(job),
  confirmJob: (job, saved) => confirmJob(job, saved), acknowledgeNative: job => acknowledgeNative(job),
  clearMarkerIfEmpty: () => clearMarkerIfEmpty(),
  online: () => pocketBuild || navigator.onLine,
  cabinetBridge: () => !!cabinetBridge(),
  lock: async (owner, run) => {
    if (navigator.locks) await navigator.locks.request(pendingKey(owner), run);
    else await run();
  },
});

export { flushCabinet, enqueue, addOrQueue };
