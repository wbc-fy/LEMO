"use client";

import { useEffect, useRef, useState } from "react";
import { useToast } from "@/components/ui/Toast";
import { apiConfig } from "@/lib/config";
import { useCloudJournal } from "./useCloudJournal";
import type { Box, Journal } from "./journalTypes";

export const emptyBox = (): Box => ({
  status: "stash",
  kind: "待确认",
  stage: "",
  date: "",
  channel: "",
  memo: "",
  logs: [],
});

const blank = (): Journal => ({
  boxes: {},
  favorites: [],
  tags: {},
  art: {},
  albums: [],
  stories: {},
  plans: {},
  goals: {},
  following: ["万代 / RG 高达", "摩动核 / 星甲魂将传"],
  virtual: [],
});

// 只复用数据库连接，数据仍按后端与账号分键。保存时直接开启事务，避免快速刷新打断异步开库。
let journalDB: IDBDatabase | undefined;
function store<T = Journal>(id: string, value?: T) {
  return new Promise<T | undefined>((resolve, reject) => {
    function run(db: IDBDatabase) {
      try {
        const write = value !== undefined;
        const tx = db.transaction("entries", write ? "readwrite" : "readonly");
        const table = tx.objectStore("entries");
        const op = write ? table.put(value, id) : table.get(id);
        tx.oncomplete = () => resolve(write ? value : op.result);
        tx.onabort = () => reject(tx.error);
        if (write) tx.commit?.();
      } catch (error) {
        reject(error);
      }
    }
    if (journalDB) return run(journalDB);
    const req = indexedDB.open("lemo.cabinet.journal", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("entries");
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const db = req.result;
      if (journalDB) {
        db.close();
        return run(journalDB);
      }
      journalDB = db;
      const close = () => {
        if (journalDB === db) journalDB = undefined;
        window.removeEventListener("pagehide", close);
        db.close();
      };
      db.onversionchange = close;
      db.onclose = close;
      window.addEventListener("pagehide", close);
      run(db);
    };
  });
}
export function useJournal(id: string, own: boolean, preview = false, publicJournal?: Partial<Journal>) {
  const mock = apiConfig.backend === "mock";
  const cloud = useCloudJournal(!mock && own ? id : "", store, blank);
  const [snap, set] = useState<{ key: string; state: Journal }>();
  const ref = useRef(blank());
  const { show } = useToast();
  const key = (own ? "owner:" : "viewer:") + id;
  useEffect(() => {
    let active = true;
    const accept = (state: Journal) => {
      if (active) {
        ref.current = state;
        set({ key, state });
      }
    };
    if (apiConfig.backend !== "mock") return;
    else
      store(id)
        .then((value) => {
          const state = { ...blank(), ...value };
          if (
            !value &&
            id === "u1" &&
            apiConfig.backend === "mock" &&
            process.env.NEXT_PUBLIC_CABINET_PREVIEW === "1"
          ) {
            state.favorites = ["om5", "om6", "om3"];
            state.tributes = {
              om5: { label: "入坑之作", caption: "第一台亲手喷涂的机甲，肩甲返工了七次。" },
              om6: { label: "巅峰之作", caption: "从小时候的橱窗，到今天的书桌。" },
              om3: { label: "非卖之作", caption: "蓝色是朋友替我调的，配方只有这一份。" },
            };
            state.stories = {
              om5: { text: "试了七次配色，终于调出了黄昏时的暗红色。", images: [], public: true },
              om6: { text: "小时候隔着橱窗看它，二十年后，把它停在了书桌上。", images: [], public: true },
              om3: { text: "留了一盒做素组，另一盒留给第一次改造。", images: [], public: true },
            };
          }
          if (!own) {
            const view = blank();
            view.favorites = state.favorites;
            view.tributes = Object.fromEntries(
              Object.entries(state.tributes ?? {}).filter(([id]) => state.favorites.includes(id)),
            );
            view.tags = state.tags;
            view.name = state.name;
            view.intro = state.intro;
            view.art = state.art;
            view.albums = state.albums.filter((a) => a.published);
            view.following = state.following;

            view.virtual = state.virtual;
            for (const [k, v] of Object.entries(state.stories)) if (v.public) view.stories[k] = v;
            for (const [k, v] of Object.entries(state.boxes))
              view.boxes[k] = v.map((b) => ({ ...emptyBox(), logs: b.logs.filter((l) => l.public) }));
            accept(view);
          } else accept(state);
        })
        .catch(() => {
          accept(blank());
          show("附加档案暂时无法读取", "error");
        });
    return () => {
      active = false;
    };
  }, [id, own, key, show, preview]);
  const ready = snap?.key === key;
  function save(patch: Partial<Journal>) {
    if (!own || !ready) return;
    const next = { ...ref.current, ...patch };
    ref.current = next;
    set({ key, state: next });
    void store(id, next).catch(() => show("浏览器未保存附加档案，请检查剩余空间", "error"));
  }
  if (!mock && own) return cloud;
  if (!mock)
    return {
      ...cloud,
      state: { ...blank(), following: [], ...publicJournal },
      ready: true,
      status: "synced" as const,
    };
  return { ...cloud, state: ready ? snap.state : blank(), save, ready, status: "local" as const };
}
