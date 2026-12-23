import { useEffect, useRef, useState } from "react";
import { uploadConfig } from "@/lib/config";
import { prepareCabinetPhoto } from "@/lib/image";

type Entry = { url?: string; upload?: File };
const limit = uploadConfig.maxBytes;

// 不支持 OffscreenCanvas 的旧 WebView 仍按张处理，不把九张原片挂到 DOM。
async function fallback(file: File, preview: (blob: Blob) => void) {
  const upload = await prepareCabinetPhoto(file, limit);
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
    let worker: Worker | undefined;
    let cancel: (() => void) | undefined;
    async function run() {
      if (!files.length) return;
      try {
        if (typeof OffscreenCanvas !== "undefined") worker = new Worker("/album-photo-worker.js");
      } catch { /* 使用兼容路径 */ }
      for (const file of files) {
        if (stopped) return;
        const entry = entries.get(file) ?? {};
        if (entry.upload) continue;
        entries.set(file, entry);
        const preview = (blob: Blob) => {
          if (stopped || entry.url) return;
          entry.url = URL.createObjectURL(blob);
          refresh(n => n + 1);
        };
        const thread = worker;
        let upload: File | undefined;
        if (thread) {
          upload = await new Promise<File | undefined>(resolve => {
            let timer: ReturnType<typeof setTimeout>;
            const finish = (result?: File) => {
              clearTimeout(timer);
              thread.onmessage = thread.onerror = null;
              resolve(result);
            };
            timer = setTimeout(() => finish(), 30000);
            cancel = () => finish();
            thread.onerror = () => finish();
            thread.onmessage = ({ data }) => data.thumb ? preview(data.thumb) : finish(data.upload);
            try { thread.postMessage({ file, limit }); } catch { finish(); }
          });
          if (!upload) { thread.terminate(); worker = undefined; }
        }
        if (stopped) return;
        upload ??= await fallback(file, preview);
        if (stopped) return;
        entry.upload = upload;
        refresh(n => n + 1);
      }
      worker?.terminate();
    }
    void run();
    return () => { stopped = true; cancel?.(); worker?.terminate(); };
  }, [files]);
  return files.map(file => cache.current.get(file));
}
