import { createHash } from "node:crypto";
import sharp from "sharp";
import { validPostCover } from "../../../../../lib/postCoverPath";

// 仅在进程内保留有限数量的小图。命中时仍向 PB 匿名确认文件存在且可读。
const cache = new Map<string, Uint8Array<ArrayBuffer>>();
const validators = new WeakMap<Uint8Array, string>();
const pending = new Map<string, Promise<Uint8Array<ArrayBuffer> | null>>();
const MAX_SOURCE = 5 * 1024 * 1024;
const MAX_PREVIEW = 96 * 1024;
const waiting: Array<() => void> = [];
let active = 0;

async function scheduled(key: string) {
  if (cache.has(key)) return preview(key);
  if (active >= 2) await new Promise<void>(resolve => waiting.push(resolve));
  else active++;
  try {
    return await preview(key);
  } finally {
    const next = waiting.shift();
    if (next) next();
    else active--;
  }
}

async function preview(key: string): Promise<Uint8Array<ArrayBuffer> | null> {
  const base = process.env.LEMO_PB_SERVER_URL ?? process.env.NEXT_PUBLIC_POCKETBASE_URL ?? "http://127.0.0.1:8090";
  const hit = cache.get(key);
  const res = await fetch(new URL(key, base), {
    method: hit ? "HEAD" : "GET", redirect: "error", cache: "no-store",
    signal: AbortSignal.timeout(4000),
  });
  if (res.status !== 200 || res.headers.get("content-type") !== "image/webp") {
    cache.delete(key);
    await res.body?.cancel();
    return null;
  }
  if (hit) {
    cache.delete(key);
    cache.set(key, hit);
    return hit;
  }
  const size = Number(res.headers.get("content-length"));
  if (!(size > 0 && size <= MAX_SOURCE)) {
    await res.body?.cancel();
    return null;
  }
  const original = Buffer.from(await res.arrayBuffer());
  if (original.length !== size) return null;
  const image = sharp(original, { limitInputPixels: 12_000_000 });
  const meta = await image.metadata();
  if (meta.format !== "webp" || (meta.pages ?? 1) > 1) return null;
  const small = size <= 56 * 1024 ? original : await image.rotate()
    .resize({ width: 480, height: 720, fit: "inside", withoutEnlargement: true })
    .webp({ quality: 70, effort: 3 }).toBuffer();
  const bytes = new Uint8Array(small.length < size ? small : original);
  if (bytes.length <= MAX_PREVIEW) {
    if (cache.size >= 128) cache.delete(cache.keys().next().value!);
    cache.set(key, bytes);
  }
  return bytes;
}

export async function GET(_request: Request, context: { params: Promise<{ id: string; file: string }> }) {
  const { id, file } = await context.params;
  if (!validPostCover(id, file)) return new Response(null, { status: 404 });
  const key = "/api/files/posts/" + id + "/" + file;
  const fallback = () => Response.redirect(new URL(key,
    process.env.NEXT_PUBLIC_POCKETBASE_URL ?? "http://127.0.0.1:8090"), 302);

  // 同一封面只解码一次。处理饱和时沿用原图，不让排队挤占 Web 内存。
  let job = pending.get(key);
  if (!job) {
    if (pending.size >= 16) return fallback();
    job = scheduled(key).catch(() => null).finally(() => pending.delete(key));
    pending.set(key, job);
  }
  const body = await job;
  if (!body) return fallback();
  // 保留匿名可见性校验。命中后用内容摘要协商，弱引用随缓存一起回收。
  let etag = validators.get(body);
  if (!etag) {
    etag = '"' + createHash("sha256").update(body).digest("base64url") + '"';
    validators.set(body, etag);
  }
  const matches = _request.headers.get("if-none-match")?.split(",")
    .some(tag => tag.trim().replace(/^W\//, "") === etag || tag.trim() === "*");
  if (matches) return new Response(null, { status: 304, headers: { ETag: etag, "Cache-Control": "private, max-age=60" } });
  return new Response(body, { headers: {
    ETag: etag,
    "Content-Type": "image/webp", "Cache-Control": "private, max-age=60",
    "X-Content-Type-Options": "nosniff",
  } });
}
