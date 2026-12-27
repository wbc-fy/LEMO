"use client";

/**
 * 批次13④：藏品多图编辑状态机（AddItemSheet 与 VirtualCard「管理图片」共用）。
 *
 * 为什么是 hook 不是组件内散装 state：keep/remove/add 三集合 + 封面选中键的
 * 一致性规则（删封面自动回落首图、local 离线项不可删不可选封面、终态索引换算）
 * 有两处消费方，散装必漂移——状态机收口单点，UI 组件（MultiPhotoPicker）纯受控。
 *
 * 数据流对齐 core.applyPhotoEdit 的 PhotoEdit 契约（P-I3 系列探针实证语义）：
 * - existing（有 filename）→ keep（有新增时 fetch-blob 重传）或 remove（photo- 文本值）；
 * - new（本地 File）→ add；
 * - local（离线副本/无远程行的 dataURL/url，无 filename）→ 只展示，不进 keep/remove
 *   （服务端本无此图可保/可删；提交只带 add 时它自然被 REPLACE 语义替换掉——
 *   离线本地图在联网编辑后由服务端真图接管，语义诚实）。
 */
import { cabinetBridge } from "@/lib/nativeCabinet";
import { directEnabled, prepareDirect, cancelPhoto } from "@/lib/cabinetPhotos";
import { useEffect, useCallback, useRef, useState } from "react";
import type { PhotoEdit } from "@/lib/api";
import { prepareCabinetPhoto } from "@/lib/image";
import { uploadConfig } from "@/lib/config";
import type { ModelPhoto } from "@/lib/types";
import type { AlbumDraft } from "./editDraft";

/** 图片条目（三态：existing=服务端已有 / new=本地待上传 / local=离线展示项） */
export interface PhotoEntry {
  /** 本地稳定键（existing 用 filename；new/local 用生成键） */
  key: string;
  /** 预览地址（existing=640x0 thumb url / new=FileReader dataURL / local=本地副本 url） */
  src: string;
  kind: "existing" | "new" | "local";
  /** 服务端文件名（仅 existing 有——keep/remove 计算依据） */
  filename?: string;
  /** 本地文件（仅 new 有——上传依据） */
  file?: File;
}

let entrySeq = 0;
function readPhoto(file: File): Promise<PhotoEntry> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({ key: nextKey("new"), src: String(reader.result), kind: "new", file });
    reader.onerror = reader.onabort = () => reject(Error("照片读取失败，请重试"));
    reader.readAsDataURL(file);
  });
}
const nextKey = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${(entrySeq += 1)}`;

export interface PhotoEditState {
  entries: PhotoEntry[];
  originalOrder: string[];
  /** 选中封面键；null = 默认（有图 → 首张可上传项；无图 → 预设渐变） */
  coverKey: string | null;
  /** 用户是否动过图片区（编辑态未动 → 封面保留原样，coverTouched 旧语义承接） */
  touched: boolean;
  reading: boolean;
  progress: string;
  /** 打开表单时初始化：photos=服务端派生三档（getOwnedModels 已带），fallbackUrl=
   *  无 photos 但 cover.url 有值（本地副本/mock 行）时的单条 local 展示项；
   *  coverFilename=**库里已选定的封面 filename**（批次14 修：不传就把封面重置到首张，
   *  用户编辑一次正文，封面悄悄跳回第一张图）。命中现有条目才置位，命中失败（图已删/
   *  旧数据无选中键）保持 null=effectiveCoverKey 回落首张可上传项。刻意不置 touched：
   *  预填不是用户动作，不能因此让 buildEdit 认为图被改过。 */
  init: (photos?: ModelPhoto[] | null, fallbackUrl?: string, coverFilename?: string) => void;
  /** 新建态清空 */
  reset: () => void;
  /** 追加本地新图（逐张 mime/5MB 校验 + 张数上限；FileReader dataURL 即时预览，
   *  旧 onPickPhoto 校验语义原样承接——toast 走 onError 回调） */
  addFiles: (files: File[]) => void;
  restoreAlbum: (album: AlbumDraft) => Promise<boolean>;
  removeEntry: (key: string) => void;
  pickCover: (key: string) => void;
  /** 提交用：无变更返回 null（saveOwnedModel 不动 photo 字段的信号）；
   *  纯重排（keep 顺序≠init 基线，无 add/remove）返回 reorder 意图——
   *  改件「首图=封面」管理端设封面用，展柜无重排动作恒 null 零回归 */
  buildEdit: () => PhotoEdit | null;
  /** 移到首位（改件管理端「点图设封面」=重排；展柜消费方不用） */
  moveFirst: (key: string) => void;
  /** 提交用：选中封面在终态 [keep..., add...] 中的索引；无可上传图返回 null
   *  （null 时 API 端按 cover.photo 命中 → photos[0] 兜底推断） */
  coverIndexOf: () => number | null;
  /** 当前有效封面键（coverKey ?? 首张可上传项 ?? 首条 local；无图 null=预设） */
  effectiveCoverKey: () => string | null;
}

export function usePhotoEditState(opts: {
  maxFiles?: number;
  preparePhotos?: boolean;
  localFirst?: boolean;
  localOnly?: boolean;
  onError: (msg: string) => void;
}): PhotoEditState {
  const maxFiles = opts.maxFiles ?? uploadConfig.maxPhotos;
  const pending = useRef({ count: 0, controller:new AbortController() });
  useEffect(()=>()=>pending.current.controller.abort(),[]);
  const [progress, setProgress] = useState("");
  const [reading, setReading] = useState(false);
  const [entries, setEntries] = useState<PhotoEntry[]>([]);
  const [removedFilenames, setRemovedFilenames] = useState<string[]>([]);
  const [coverKey, setCoverKey] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);
  /* init 时既有图顺序基线：纯重排判定用（keep 顺序≠基线 → reorder 意图） */
  const [originalOrder, setOriginalOrder] = useState<string[]>([]);

  const init = useCallback((photos?: ModelPhoto[] | null, fallbackUrl?: string, coverFilename?: string) => {
    pending.current.controller.abort();
    pending.current = { count: 0, controller:new AbortController() };
    setReading(false);
    setProgress("");
    setRemovedFilenames([]);
    setTouched(false);
    const list: PhotoEntry[] = (photos ?? [])
      .filter((p) => Boolean(p.filename))
      .map((p) => ({ key: p.filename, src: p.url, kind: "existing" as const, filename: p.filename }));
    if (!list.length && fallbackUrl) {
      list.push({ key: nextKey("local"), src: fallbackUrl, kind: "local" as const });
    }
    setEntries(list);
    setOriginalOrder(list.filter((e) => e.filename).map((e) => e.filename as string));
    /* 封面沿用库里已选定的那张：只在命中现有条目时置位，否则保持 null 回落首张
       （批次14 修——旧实现无条件 setCoverKey(null) 让每次编辑都把封面跳回第一张） */
    setCoverKey(coverFilename && list.some((e) => e.key === coverFilename) ? coverFilename : null);
  }, []);

  const reset = useCallback(() => {
    setEntries([]);
    pending.current.controller.abort();
    pending.current = { count: 0, controller:new AbortController() };
    setReading(false);
    setProgress("");
    setRemovedFilenames([]);
    setCoverKey(null);
    setTouched(false);
    setOriginalOrder([]);
  }, []);

  const moveFirst = useCallback((key: string) => {
    setEntries((prev) => {
      const i = prev.findIndex((e) => e.key === key);
      if (i <= 0) return prev;
      const next = [...prev];
      const [moved] = next.splice(i, 1);
      next.unshift(moved);
      return next;
    });
    setTouched(true);
  }, []);

  const addFiles = useCallback(
    (files: File[]) => {
      const incoming = Array.from(files ?? []);
      if (!incoming.length) return;
      // 文件读取必须在状态更新函数之外启动，避免严格模式重复执行副作用。
      const batch = pending.current;
      const room = maxFiles - entries.length - batch.count;
      if (room <= 0) {
        opts.onError(`最多上传 ${maxFiles} 张图片`);
        return;
      }
      const accepted: File[] = [];
      for (const f of incoming) {
        if (accepted.length >= room) {
          opts.onError(`最多上传 ${maxFiles} 张图片，已忽略多余选择`);
          break;
        }
        if (!uploadConfig.mimeTypes.includes(f.type)) {
          opts.onError(`「${f.name || "所选文件"}」格式不支持：只支持 JPG / PNG / GIF / WebP / AVIF`);
          continue;
        }
        if (!opts.preparePhotos && f.size > uploadConfig.maxBytes) {
          opts.onError(`「${f.name || "所选图片"}」超过 5MB，请压缩后再上传`);
          continue;
        }
        accepted.push(f);
      }
      if (!accepted.length) return;
      batch.count += accepted.length;
      setReading(true);
      // 同一批按选择顺序入列，首图不随异步读取速度变化。
      const read = (file: File) => readPhoto(file).catch(() => {
        if (pending.current === batch) opts.onError(`「${file.name || "所选图片"}」读取失败，请重试`);
        return null;
      });
      const prepare = async () => {
        if (!opts.preparePhotos) return Promise.all(accepted.map(read));
        if (!opts.localOnly && directEnabled() && navigator.onLine && !(opts.localFirst && cabinetBridge())) {
          if (accepted.some(f=>f.type==="image/gif")) throw Error("直传暂不支持动图，请选择静态照片");
          const files=await prepareDirect(accepted,batch.controller.signal,msg=>{
            if(pending.current===batch) setProgress(msg);
          });
          return Promise.all(files.map(read));
        }
        // 手机逐张解码，避免九张高像素原图同时占用内存。
        const results: (PhotoEntry | null)[] = [];
        for (const [index, source] of accepted.entries()) {
          if (pending.current !== batch) break;
          setProgress(`处理图片 ${index + 1}/${accepted.length}`);
          const file = await prepareCabinetPhoto(source, uploadConfig.maxBytes);
          if (pending.current !== batch) break;
          if (file.size > uploadConfig.maxBytes) {
            opts.onError(file.type === "image/gif"
              ? `「${source.name}」为保留动画，请选择 5MB 以内的 GIF`
              : `「${source.name}」无法压缩至 5MB，请换一张或导出为 JPG`);
            continue;
          }
          results.push(await read(file));
        }
        return results;
      };
      void prepare().catch((err): (PhotoEntry|null)[]=>{
        if(pending.current===batch) opts.onError(err instanceof Error?err.message:"照片处理失败");
        return [];
      }).then((results) => {
        if (pending.current !== batch) return;
        batch.count -= accepted.length;
        setReading(batch.count > 0);
        if (!batch.count && (opts.localOnly || !opts.preparePhotos || !directEnabled() || !results.length)) setProgress("");
        const added = results.filter((entry) => entry !== null);
        if (!added.length) return;
        setEntries((cur) => [...cur, ...added].slice(0, maxFiles));
        setTouched(true);
      });
    },
    [entries.length, maxFiles, opts]
  );

  // 恢复只读取本机文件，不发请求。只有整份相册可用时才一起换入，防止半途切号。
  const restoreAlbum = async (album: AlbumDraft) => {
    const batch = pending.current;
    if (batch.count || reading) return false;
    if (album.confirmed) {
      if (originalOrder.join("\0") !== album.confirmed.join("\0"))
        throw Error("已上传的照片有变化，请核对云端相册");
      album = { ...album, original: originalOrder, keep: originalOrder, files: [] };
    }
    const same = originalOrder.length === album.original.length &&
      originalOrder.every((name, i) => name === album.original[i]);
    const kept = entries.filter(e => e.kind === "existing" && (!same || album.keep.includes(e.key)));
    if (same && kept.length !== album.keep.length) throw Error("原照片有变化，请重新打开后核对");
    if (kept.length + album.files.length > maxFiles)
      throw Error("云端照片有变化，请先移除重复的选图，再恢复本机草稿");
    setReading(true);
    try {
      const added: PhotoEntry[] = [];
      for (const file of album.files) {
        // 直传草稿可能是高分辨率源图。只缩小预览，继续上传时仍使用原文件。
        const preview = file.size > uploadConfig.maxBytes ? await prepareCabinetPhoto(file, uploadConfig.maxBytes) : file;
        added.push({ ...await readPhoto(preview), file });
        if (pending.current !== batch) return false;
      }
      const all = [...kept, ...added];
      const index = album.coverIndex;
      const key = index === null ? null : index < album.keep.length
        ? kept.find(e => e.filename === album.keep[index])?.key
        : added[index - album.keep.length]?.key;
      entries.forEach(e => cancelPhoto(e.file));
      setProgress("");
      setEntries(all);
      setRemovedFilenames(originalOrder.filter(name => !kept.some(e => e.filename === name)));
      setCoverKey(key ?? null);
      setTouched(true);
      return true;
    } finally {
      if (pending.current === batch) setReading(false);
    }
  };

  const removeEntry = useCallback((key: string) => {
    cancelPhoto(entries.find(e=>e.key===key)?.file);
    setProgress("");
    setEntries((prev) => {
      const target = prev.find((e) => e.key === key);
      if (!target || target.kind === "local") return prev; // 离线展示项不可删（服务端无对应图）
      if (target.kind === "existing" && target.filename) {
        setRemovedFilenames((r) => (r.includes(target.filename!) ? r : [...r, target.filename!]));
      }
      return prev.filter((e) => e.key !== key);
    });
    setCoverKey((c) => (c === key ? null : c)); // 删的是封面 → 回落首图
    setTouched(true);
  }, [entries]);

  const pickCover = useCallback((key: string) => {
    setCoverKey(key);
    setTouched(true);
  }, []);

  const effectiveCoverKey = useCallback((): string | null => {
    if (coverKey) return coverKey;
    const firstUploadable = entries.find((e) => e.kind !== "local");
    return firstUploadable?.key ?? entries[0]?.key ?? null;
  }, [coverKey, entries]);

  const buildEdit = useCallback((): PhotoEdit | null => {
    const add = entries.filter((e) => e.kind === "new" && e.file).map((e) => e.file as File);
    const keep = entries
      .filter((e) => e.kind === "existing" && e.filename)
      .map((e) => e.filename as string);
    if (!add.length && !removedFilenames.length) {
      /* 纯重排：keep 顺序≠init 基线才发意图（展柜无重排动作 → 恒 null 零回归） */
      if (keep.length && keep.join("\0") !== originalOrder.join("\0")) {
        return { keep, remove: [], add: [], reorder: true };
      }
      return null; // 未动图
    }
    return { keep, remove: removedFilenames, add };
  }, [entries, removedFilenames, originalOrder]);

  const coverIndexOf = useCallback((): number | null => {
    // 终态顺序 = applyPhotoEdit 的 multipart append 顺序 [keep..., add...]
    const keep = entries.filter((e) => e.kind === "existing" && e.filename);
    const add = entries.filter((e) => e.kind === "new" && e.file);
    const order = [...keep, ...add];
    if (!order.length) return null;
    const active = effectiveCoverKey();
    const idx = order.findIndex((e) => e.key === active);
    return idx >= 0 ? idx : null; // 选中项是 local（不参与终态）→ null 交 API 兜底
  }, [entries, effectiveCoverKey]);

  return {
    entries,
    originalOrder,
    coverKey,
    touched,
    reading,
    progress,
    init,
    reset,
    addFiles,
    removeEntry,
    pickCover,
    moveFirst,
    buildEdit,
    restoreAlbum,
    coverIndexOf,
    effectiveCoverKey,
  };
}
