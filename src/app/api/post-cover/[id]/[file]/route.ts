import { createHash } from "node:crypto";
import sharp from "sharp";
import { validPostCover } from "../../../../../lib/postCoverPath";

// 仅在进程内保留有限数量的小图。命中时仍向 PB 匿名确认文件存在且可读。
type Preview = { bytes: Uint8Array<ArrayBuffer>; mime: string };
const cache = new Map<string, Preview>();
const validators = new WeakMap<Uint8Array, string>();
const pending = new Map<string, Promise<Preview | null>>();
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

async function preview(key: string): Promise<Preview | null> {
  const base = process.env.LEMO_PB_SERVER_URL ?? process.env.NEXT_PUBLIC_POCKETBASE_URL ?? "http://127.0.0.1:8090";
  const hit = cache.get(key);
  const res = await fetch(new URL(key, base), {
    method: hit ? "HEAD" : "GET", redirect: "error", cache: "no-store",
    signal: AbortSignal.timeout(4000),
  });
  const mime = res.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  const format = key.endsWith("?thumb=640x0") ? (mime === "image/png" ? "png" : "jpeg") : "webp";
  if (res.status !== 200 || mime !== "image/" + format) {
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
  if (meta.format !== format || (meta.pages ?? 1) > 1) return null;
  const small = size <= 56 * 1024 ? original : await image.rotate()
    .resize({ width: 480, height: 720, fit: "inside", withoutEnlargement: true })
    .webp({ quality: 70, effort: 3 }).toBuffer();
  // 已经很小或转码变大的缩略图沿用源字节，响应类型与实际内容一致。
  const bytes = new Uint8Array(small.length < size ? small : original);
  const result = { bytes, mime: small.length < size ? "image/webp" : mime };
  if (bytes.length <= MAX_PREVIEW) {
    if (cache.size >= 128) cache.delete(cache.keys().next().value!);
    cache.set(key, result);
  }
  return result;
}

export async function GET(_request: Request, context: { params: Promise<{ id: string; file: string }> }) {
  const { id, file } = await context.params;
  if (!validPostCover(id, file)) return new Response(null, { status: 404 });
  // JPEG / PNG 只读取原列表使用的 PB 缩略档，饱和或解码失败也回到同一档。
  const collection = new URL(_request.url).searchParams.get("collection") ?? "posts";
  if (collection !== "posts" && collection !== "owned_models" && collection !== "virtual_collectibles") {
    return new Response(null, { status: 404 });
  }
  const key = "/api/files/" + collection + "/" + id + "/" + file + (/\.webp$/i.test(file) ? "" : "?thumb=640x0");
  const fallback = () => Response.redirect(new URL(key,
    process.env.NEXT_PUBLIC_POCKETBASE_URL ?? "http://127.0.0.1:8090"), 302);

  // 同一封面只解码一次。处理饱和时沿用原列表地址，不让排队挤占 Web 内存。
  let job = pending.get(key);
  if (!job) {
    if (pending.size >= 16) return fallback();
    job = scheduled(key).catch(() => null).finally(() => pending.delete(key));
    pending.set(key, job);
  }
  const result = await job;
  if (!result) return fallback();
  const { bytes: body, mime } = result;
  // 保留匿名可见性校验。命中后用内容摘要协商，弱引用随缓存一起回收。
  let etag = validators.get(body);
  if (!etag) {
    etag = '"' + createHash("sha256").update(body).digest("base64url") + '"';
    validators.set(body, etag);
  }
  const matches = _request.headers.get("if-none-match")?.split(",")
    .some(tag => tag.trim().replace(/^W\//, "") === etag || tag.trim() === "*");
  if (matches) return new Response(null, { status: 304, headers: { ETag: etag, "Cache-Control": collection === "posts" ? "private, max-age=60" : "private, no-store" } });
  return new Response(body, { headers: {
    ETag: etag,
    "Content-Type": mime, "Cache-Control": collection === "posts" ? "private, max-age=60" : "private, no-store",
    "X-Content-Type-Options": "nosniff",
  } });
}
