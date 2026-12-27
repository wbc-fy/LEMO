import { useEffect, useRef, useState } from "react";
import { pb, sessionUserId, ensureSession } from "@/lib/pocketbase";
import { featuredKey } from "./featured";
import { storageGet } from "@/lib/utils";
import { apiConfig } from "@/lib/config";
import type { Journal } from "./journalTypes";

type Snapshot = { state: Journal; version: number; dirty: boolean };
type Wire = { owner: string; version: number; payload: string };
type Status = "loading" | "synced" | "saving" | "failed" | "conflict" | "import" | "invalid";
type Store = <T>(id: string, value?: T) => Promise<T | undefined>;
const endpoint = "/api/lemo/cabinet/journal";

// 单个页面串行提交，保存期间再编辑时只发送最新快照。版本由服务端在事务中比较。
function connect(
  id: string,
  store: Store,
  blank: () => Journal,
  notify: (status: Status, state?: Journal) => void,
) {
  const key = "sync:" + apiConfig.pbUrl + ":" + id;
  let snap: Snapshot | undefined,
    other: Snapshot | undefined,
    busy = false,
    active = true,
    verified = false,
    loaded = false;
  const publish = (status: Status) => {
    if (active) notify(status, sessionUserId() === id ? snap?.state : undefined);
  };
  const persist = async () => {
    if (snap)
      await store(key, snap).catch(() => {
        if (active && snap?.dirty) publish("failed");
      });
  };
  async function sync(refresh = true): Promise<void> {
    if (busy || other) return;
    busy = true;
    try {
      if (!loaded) {
        snap = await store<Snapshot>(key).catch(() => undefined);
        if (!snap) {
          const old = await store<Journal>(id).catch(() => undefined);
          const whole = storageGet<string[]>(featuredKey(id) + ".whole", []);
          if (old || whole.length) snap = { state: { ...blank(), ...old, whole }, version: -1, dirty: true };
        }
        loaded = true;
      }
      if (!active && !snap?.dirty) return;
      if ((await ensureSession()) !== id) throw Error();
      if (refresh || !snap || snap.version < 0) {
        // 仅对当前页面已验证的快照使用条件读取，首次进入始终以服务端为准。
        const known = refresh && snap && !snap.dirty && verified ? snap.version : undefined;
        const result = await pb().send<Wire>(endpoint, {
          method: "GET",
          query: known === undefined ? {} : { known },
          cache: "no-store",
          requestKey: null,
        });
        if (result.owner !== id || sessionUserId() !== id) throw Error();
        if (known !== undefined && result.version === known && result.payload === undefined) {
          if (!snap?.dirty) {
            publish("synced");
            return;
          }
        } else {
          verified = true;
          const remote = {
            state: { ...blank(), ...(result.payload ? JSON.parse(result.payload) : {}) },
            version: result.version,
            dirty: false,
          };
          if (
            snap?.dirty &&
            snap.version !== remote.version &&
            JSON.stringify(snap.state) !== result.payload
          ) {
            other = remote;
            publish(snap.version < 0 && remote.version === 0 ? "import" : "conflict");
            return;
          }
          if (!snap?.dirty || snap.version !== remote.version) {
            snap = remote;
            await persist();
          }
        }
      }
      while (snap?.dirty) {
        publish("saving");
        const current: Snapshot = snap;
        await persist();
        if (sessionUserId() !== id) throw Error();
        const result = await pb().send<Wire>(endpoint, {
          method: "PUT",
          requestKey: null,
          body: { owner: id, version: current.version, payload: JSON.stringify(current.state) },
        });
        if (result.owner !== id || result.version !== current.version + 1) throw Error();
        snap = { state: snap.state, version: result.version, dirty: snap.state !== current.state };
        await persist();
      }
      publish("synced");
    } catch (error) {
      const status = (error as { status?: number })?.status;
      if (status === 409) {
        queueMicrotask(retry);
        return;
      }
      publish(status === 400 || status === 413 ? "invalid" : "failed");
    } finally {
      busy = false;
    }
  }
  function save(patch: Partial<Journal>) {
    if (!snap || !active) return;
    snap = { ...snap, state: { ...snap.state, ...patch }, dirty: true };
    publish(other ? (snap.version < 0 && other.version === 0 ? "import" : "conflict") : "saving");
    void persist();
    void sync(false);
  }
  function resolve(local: boolean) {
    if (!other || !snap) return;
    snap = local ? { ...snap, version: other.version } : other;
    other = undefined;
    publish(local ? "saving" : "synced");
    void persist();
    if (local) void sync(false);
  }
  const retry = () => void sync();
  window.addEventListener("online", retry);
  window.addEventListener("focus", retry);
  retry();
  return {
    save,
    resolve,
    retry,
    stop() {
      active = false;
      window.removeEventListener("online", retry);
      window.removeEventListener("focus", retry);
    },
  };
}

export function useCloudJournal(id: string, store: Store, blank: () => Journal) {
  const ref = useRef<ReturnType<typeof connect> | null>(null);
  const [view, set] = useState<{ id: string; status: Status; state?: Journal }>();
  useEffect(() => {
    if (!id) return;
    const client = connect(id, store, blank, (status, state) => set({ id, status, state }));
    ref.current = client;
    return () => {
      ref.current = null;
      client.stop();
    };
  }, [id, store, blank]);
  const current = view?.id === id ? view : undefined;
  return {
    state: current?.state ?? blank(),
    ready: !!current?.state,
    status: current?.status ?? ("loading" as Status),
    save: (patch: Partial<Journal>) => ref.current?.save(patch),
    retry: () => ref.current?.retry(),
    resolve: (local: boolean) => ref.current?.resolve(local),
  };
}
