export type Progress<Model> =
  | { state: "pending" | "syncing" }
  | { state: "conflict" | "failed"; failed: true }
  | { state: "synced"; saved: Model };

type QueuePort<Model, Pending> = {
  account(): string | null | undefined;
  online(): boolean;
  cabinetBridge(): boolean;
  canSync(owner: string): boolean;
  lock(owner: string, run: () => Promise<void>): Promise<void>;
  pendingRows(owner: string): Promise<Pending[]>;
  queueJob(job: Pending): Promise<unknown>;
  localItem(job: Pending): Model;
  notify(job: Pending, progress: Progress<Model>): void;
  unmappedParts(job: Pending): boolean;
  nativeTransfer(job: Pending, retry: boolean): Promise<boolean>;
  tryAdd(job: Pending): Promise<Model | undefined>;
  upload(job: Pending): Promise<Model>;
  confirmJob(job: Pending, saved: Model): Promise<boolean>;
  acknowledgeNative(job: Pending): Promise<unknown>;
  clearMarkerIfEmpty(): Promise<unknown>;
  pollNative(owner: string): void;
};

// 每个应用只创建一次。IndexedDB、Web Locks 与原生桥由当前应用提供，不创建第二个队列。
export function createCabinetSync<Model, Pending extends { item: { ownerId: string } }>(
  { account, online, cabinetBridge, canSync, lock, pendingRows, queueJob, localItem, notify, unmappedParts,
    nativeTransfer, tryAdd, upload, confirmJob, acknowledgeNative, clearMarkerIfEmpty, pollNative }: QueuePort<Model, Pending>,
) {
  const running = new Map<string, Promise<void>>();
  // 当前一轮可能已取完列表或经过待复查的任务，等它结束后再读一次。
  async function flushAfterCurrent(owner: string) {
    await running.get(owner)?.catch(() => {});
    if (owner === account()) await flushCabinet().catch(() => {});
  }

  async function enqueue(job: Pending) {
    const owner = job.item.ownerId;
    await queueJob(job);
    if (owner !== account()) throw Error("账号已切换，请返回展柜");
    notify(job, { state: "pending" });
    if (cabinetBridge()) setTimeout(() => void flushAfterCurrent(owner), 0);
    return localItem(job);
  }

  /** 只有事务落盘后才可以向用户承诺联网补传。 */
  async function addOrQueue(job: Pending) {
    const saved = await tryAdd(job);
    if (saved) return { saved, queued: false };
    return { saved: await enqueue(job), queued: true };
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
        if (!online() || account() !== owner) continue;
        notify(job, { state: "syncing" });
        const saved = await upload(job);
        if (!canSync(owner) || !await confirmJob(job, saved) || !canSync(owner)) continue;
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
  function flushCabinet(retry = false): Promise<void> {
    const owner = account();
    if (!owner || (!online() && !cabinetBridge())) return Promise.resolve();
    const previous = running.get(owner);
    if (previous && !retry) return previous;
    const run = () => flush(owner, retry);
    const task = (previous ?? Promise.resolve()).catch(() => {}).then(async () => {
      await lock(owner, run);
    }).finally(() => {
      if (running.get(owner) === task) running.delete(owner);
    });
    running.set(owner, task);
    return task;
  }

  return { enqueue, addOrQueue, flushCabinet, flushAfterCurrent };
}
