import { photoBase, photoSigningKey, signPhoto } from "@/lib/photoCdn";
import { z } from "zod";
import { photoRegion, photoUploadForm, photoObjectUrl } from "@/lib/photoOssV4";

const id = z.string().regex(/^[a-zA-Z0-9]{28}$/);
const bytes = (max: number) => z.number().int().min(100).max(max);
const requestSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("reserve"),
    items: z
      .array(z.tuple([bytes(180000), bytes(700000), bytes(2200000)]))
      .min(1)
      .max(9),
  }),
  z.object({ action: z.literal("delete"), id }),
  z.object({
    action: z.enum(["confirm", "hd"]),
    items: z.array(id).max(9),
    collection: z.enum(["owned_models", "virtual_collectibles"]),
    recordId: z.string().regex(/^[a-zA-Z0-9]{15}$/),
    keep: z.array(z.string().max(255)).max(9).default([]),
    remove: z.array(z.string().max(255)).max(9).default([]),
    base: z.string().max(40).optional(),
  }),
]);
type Draft = { id: string; sizes: number[] };
const edges = [480, 1440, 2560];

// Canvas JPEG 的帧头应出现在文件开头。只拉取前 4KB 校验类型、像素上限和实际对象总长。
function validFrame(data: Buffer, edge: number) {
  if (data.readUInt16BE(0) !== 0xffd8) return false;
  for (let i = 2; i + 9 < data.length && data[i] === 255; ) {
    const len = data.readUInt16BE(i + 2);
    if (len < 2) return false;
    if ([192, 194].includes(data[i + 1])) {
      const h = data.readUInt16BE(i + 5),
        w = data.readUInt16BE(i + 7);
      return len >= 8 && h > 0 && w > 0 && Math.max(w, h) <= edge;
    }
    i += len + 2;
  }
  return false;
}

// 多人同时确认时限制进程内到存储端的连接数，避免瞬间打开数千个套接字。
let slots = 64;
const waiting: Array<() => void> = [];
const backgroundChecks: Array<() => void> = [];
async function verify(work: () => Promise<void>, hd: boolean) {
  if (slots > 0) slots--;
  else await new Promise<void>((resolve) => (hd ? backgroundChecks : waiting).push(resolve));
  try {
    await work();
  } finally {
    const next = waiting.shift() ?? backgroundChecks.shift();
    if (next) next();
    else slots++;
  }
}

// 页面只保存稳定地址，每次重新请求都检查可读性并签发新链接。禁止缓存跳转。
export async function GET(req: Request) {
  const headers = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };
  const fail = (status: number) => new Response(null, { status, headers });
  const params = new URL(req.url).searchParams;
  const object = params.get("id");
  const edge = params.get("edge");
  if (!object || !id.safeParse(object).success || !edge || !edges.map(String).includes(edge)) return fail(400);
  const { LEMO_PB_SERVER_URL: pb, PHOTO_INTERNAL_KEY: secret } = process.env;
  try {
    const base = photoBase(), key = photoSigningKey();
    if (!pb || !secret || !base || !key) return fail(503);
    const res = await fetch(pb + "/api/lemo/cabinet/read/" + object, {
      headers: { "X-Photo-Key": secret, Authorization: req.headers.get("authorization") || "" }, cache: "no-store", redirect: "error",
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return fail(res.status === 404 ? 404 : 502);
    const data = await res.json();
    if (typeof data?.hd !== "boolean") return fail(502);
    const size = edge === "2560" && !data.hd ? "1440" : edge;
    const url = new URL(base + "/" + object + "/" + size + ".jpg");
    // 上面的 PB 读取已核验当前身份和照片绑定。游客分享公开藏品也需要避免画布跨站跳转。
    if (params.get("preview") === "1") {
      return Response.json({ url: signPhoto(url, key) }, { headers });
    }
    return new Response(null, { status: 307, headers: { ...headers, Location: signPhoto(url, key) } });
  } catch {
    return fail(502);
  }
}

export async function POST(req: Request) {
  const {
    PHOTO_INTERNAL_KEY: secret,
    PHOTO_BUCKET: bucket,
    PHOTO_ENDPOINT: endpoint,
    PHOTO_AK: ak,
    PHOTO_SK: sk,
    LEMO_PB_SERVER_URL: pb,
    PHOTO_PREFIX: prefix,
  } = process.env;
  if (!secret || !bucket || !endpoint || !ak || !sk || !pb || !prefix || !/^[a-z0-9-]+$/.test(prefix))
    return new Response(null, { status: 503 });
  const region = photoRegion(endpoint);
  if (!region) return new Response(null, { status: 503 });
  const creds = { bucket, endpoint, ak, sk, region };
  const key = (id: string, i: number) => prefix + "/" + id + "/" + edges[i] + ".jpg";
  const parsed = requestSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return new Response(null, { status: 400 });
  const body = parsed.data;
  const auth = req.headers.get("authorization");
  try {
    if (body.action === "delete") {
      if (req.headers.get("x-photo-key") !== secret) return new Response(null, { status: 403 });
      await Promise.all(
        edges.map(async (_, i) => {
          const res = await fetch(photoObjectUrl(creds, key(body.id, i), "DELETE"), {
            method: "DELETE",
            signal: AbortSignal.timeout(8000),
          });
          if (!res.ok) throw Error();
        }),
      );
      return new Response(null, { status: 204 });
    }
    if (!auth) return new Response(null, { status: 401 });
    async function call(action: string) {
      const res = await fetch(pb + "/api/lemo/cabinet/photos", {
        method: "POST",
        headers: { Authorization: auth!, "Content-Type": "application/json", "X-Photo-Key": secret! },
        body: JSON.stringify({ ...body, action }),
        signal: AbortSignal.timeout(10000),
        cache: "no-store",
      });
      if (!res.ok) throw new Response(null, { status: res.status });
      return res.json();
    }
    if (body.action === "reserve") {
      if (!photoBase() || !photoSigningKey()) return new Response(null, { status: 503 });
      const drafts: Draft[] = await call("reserve");
      return Response.json(
        drafts.map((d) => ({
          id: d.id,
          tickets: d.sizes.slice(0, 2).map((n, i) => photoUploadForm(creds, key(d.id, i), n)),
        })),
      );
    }
    if (new Set(body.items).size !== body.items.length || body.items.length + body.keep.length > 9)
      return new Response(null, { status: 400 });
    const drafts: Draft[] = await call("inspect");
    await Promise.all(
      drafts.flatMap((d) =>
        (body.action === "hd" ? [2] : [1, 0]).map((i) =>
          verify(async () => {
            const res = await fetch(photoObjectUrl(creds, key(d.id, i), "GET"), {
              headers: { Range: "bytes=0-4095" },
              cache: "no-store",
              signal: AbortSignal.timeout(8000),
            });
            const n = Number(res.headers.get("content-range")?.split("/")[1]);
            if (!Number.isInteger(n) || n < 100 || (i === 2 ? n > d.sizes[i] : n !== d.sizes[i]))
              throw new Response(null, { status: 422 });
            if (
              res.status !== 206 ||
              res.headers.get("content-type") !== "image/jpeg" ||
              res.headers.get("content-range") !== "bytes 0-" + Math.min(n - 1, 4095) + "/" + n ||
              !validFrame(Buffer.from(await res.arrayBuffer()), edges[i])
            )
              throw new Response(null, { status: 422 });
          }, body.action === "hd"),
        ),
      ),
    );
    const row = await call(body.action);
    if (body.action === "hd") return Response.json(row);
    const hdTickets = drafts.map((d) => photoUploadForm(creds, key(d.id, 2), d.sizes[2], 100));
    // 已由 PB 在同一事务内核对归属和绑定。只为本批成功绑定的新图签发。
    const base = photoBase(), signingKey = photoSigningKey();
    const bound = new Set<string>(row.cloudPhotos?.split(",").map((item: string) => item.slice(0, 28)));
    const displays = base && signingKey && body.items.every(item => bound.has(item))
      ? body.items.map(item => signPhoto(new URL(base + "/" + item + "/1440.jpg"), signingKey))
      : undefined;
    return Response.json({ row, hdTickets, displays }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (err) {
    return err instanceof Response ? err : new Response(null, { status: 502 });
  }
}
