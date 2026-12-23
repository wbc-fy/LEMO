import { useEffect, useRef, useState } from "react";
import { uploadConfig } from "@/lib/config";
import { compressImageFile } from "@/lib/image";

type Entry = { url?: string };
const limit = uploadConfig.maxBytes;

// 不支持 OffscreenCanvas 的旧 WebView 仍按张处理，不把九张原片挂到 DOM。
async function fallback(file: File, preview?: (blob: Blob) => void) {
  const upload = await compressImageFile(file, limit, "album");
  if (!preview) return upload;
  try {
    const image = await createImageBitmap(upload);
    const canvas = document.createElement("canvas");
    try {
      const scale = Math.min(1, 320 / Math.max(image.width, image.height));
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      canvas.getContext("2d")?.drawImage(image, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve));
      if (blob) preview(blob);
    } finally {
      image.close();
      canvas.width = canvas.height = 0;
    }
  } catch { /* 保留序号，仍可移除或上传浏览器无法预览的图片。 */ }
  return upload;
}

// 预览和队列共享同一份处理结果。卸载详情只回收预览，不中断已提交的任务。
const pending = new WeakMap<File, Promise<File>>();
let tail: Promise<void> = Promise.resolve();
let thread: Worker | undefined;
let idle: ReturnType<typeof setTimeout>;
function stopWorker() {
  thread?.terminate();
  thread = undefined;
}

async function processFile(file: File, preview?: (blob: Blob) => void) {
  clearTimeout(idle);
  try {
    if (typeof OffscreenCanvas !== "undefined") thread ??= new Worker("/album-photo-worker.js");
  } catch { /* 使用兼容路径 */ }
  const worker = thread;
  if (worker) {
    const upload = await new Promise<File | undefined>(resolve => {
      const finish = (result?: File) => {
        clearTimeout(timer);
        worker.onmessage = worker.onerror = null;
        resolve(result);
      };
      const timer = setTimeout(() => finish(), 30000);
      worker.onerror = () => finish();
      worker.onmessage = ({ data }) => data.thumb ? preview?.(data.thumb) : finish(data.upload);
      try { worker.postMessage({ file, limit, preview: !!preview }); } catch { finish(); }
    });
    if (upload) {
      idle = setTimeout(stopWorker, 1000);
      return upload;
    }
    stopWorker();
  }
  return fallback(file, preview);
}

export function albumFile(file: File, preview?: (blob: Blob) => void) {
  const existing = pending.get(file);
  if (existing) return existing;
  const result = tail.then(() => processFile(file, preview));
  pending.set(file, result);
  tail = result.then(() => {}, () => { pending.delete(file); });
  return result;
}

export function useAlbumPhotos(files: File[]) {
  const cache = useRef(new Map<File, Entry>());
  const [, refresh] = useState(0);
  useEffect(() => {
    const entries = cache.current;
    return () => {
      entries.forEach(entry => { if (entry.url) URL.revokeObjectURL(entry.url); });
      entries.clear();
    };
  }, []);
  useEffect(() => {
    const entries = cache.current;
    for (const [file, entry] of entries) {
      if (files.includes(file)) continue;
      if (entry.url) URL.revokeObjectURL(entry.url);
      entries.delete(file);
    }
    let stopped = false;
    async function run() {
      for (const file of files) {
        if (stopped) return;
        if (entries.has(file)) continue;
        const entry: Entry = {};
        entries.set(file, entry);
        await albumFile(file, blob => {
          if (entries.get(file) !== entry || entry.url) return;
          entry.url = URL.createObjectURL(blob);
          refresh(n => n + 1);
        }).catch(() => {});
      }
    }
    void run();
    return () => { stopped = true; };
  }, [files]);
  return files.map(file => cache.current.get(file));
}
