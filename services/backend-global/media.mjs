// 仅匿名读本站已发布的效果图。磁盘先记账再发布，崩溃或撤回后先删对象再清边缘缓存。
import { createHash } from "node:crypto";
import { readdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { AwsClient } from "aws4fetch";
import sharp from "sharp";

const pb = "http://pocketbase:8090/api";
const records = pb + "/collections/mod_parts/records";
const idPattern = /^[a-zA-Z0-9]{15}$/;
const publicBase = "https://media.lemo67.net";
const allowed = (r) => r?.status === "published" && idPattern.test(r.id) && r.license === "original" &&
  ["print", "remix"].includes(r.usageGrant) && r.rightsPaused === false && r.rightsReview === "" &&
  Number.isSafeInteger(r.rev) && Array.isArray(r.effectPhotos);
const keyOf = hash => "/mod-thumbs/" + hash + ".webp";
const request = async (url, init) => {
  const res = await fetch(url, { ...init, redirect: "error", signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw Error("HTTP " + res.status);
  return res;
};

export function mediaStore(env) {
  const { R2_ENDPOINT: endpoint, R2_MEDIA_BUCKET: bucket, R2_MEDIA_AK: accessKeyId,
    R2_MEDIA_SK: secretAccessKey, CF_ZONE_ID: zone, CF_PURGE_TOKEN: token } = env;
  if (!/^https:\/\/[a-f0-9]{32}\.r2\.cloudflarestorage\.com$/.test(endpoint) ||
      bucket !== "lemo-intl-media" || env.R2_MEDIA_PUBLIC_URL !== publicBase ||
      !/^[a-f0-9]{32}$/.test(accessKeyId) || !/^[a-f0-9]{64}$/.test(secretAccessKey) ||
      !/^[a-f0-9]{32}$/.test(zone) || !/^[\w-]{35,120}$/.test(token)) throw Error("公开媒体配置不完整");
  const signer = new AwsClient({ accessKeyId, secretAccessKey, region: "auto", service: "s3", retries: 0 });
  return async (hash, body) => {
    if (!/^[a-f0-9]{64}$/.test(hash)) throw Error("无效缩略图编号");
    const key = keyOf(hash);
    const signed = await signer.sign(endpoint + "/" + bucket + key, body ?
      { method: "PUT", headers: { "Content-Type": "image/webp" }, body } : { method: "DELETE" });
    await request(signed);
    if (body) return;
    const res = await request("https://api.cloudflare.com/client/v4/zones/" + zone + "/purge_cache", {
      method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      // Cloudflare 会按 Origin 区分缓存，同一文件的裸请求和两个准入来源都要清。
      body: JSON.stringify({ files: [{ url: publicBase + key },
        ...["https://lemo67.net", "https://www.lemo67.net"].map(Origin => ({
          url: publicBase + key, headers: { Origin },
        }))] }),
    });
    if ((await res.json()).success !== true) throw Error("缓存清理未完成");
  };
}

export async function thumbnail(bytes) {
  return sharp(bytes, { limitInputPixels: 24000000, pages: 1 }).rotate()
    .resize(640, 640, { fit: "inside", withoutEnlargement: true }).webp({ quality: 78 }).toBuffer();
}

export async function reconcile(dir, store, id, read, image) {
  if (!idPattern.test(id)) throw Error("无效改件编号");
  const path = dir + "/" + id + ".json";
  const index = JSON.parse(await readFile(path, "utf8").catch(e => {
    if (e.code === "ENOENT") return "{}";
    throw e;
  }));
  async function save() {
    if (!Object.keys(index).length) return unlink(path);
    await writeFile(path + ".tmp", JSON.stringify(index));
    await rename(path + ".tmp", path);
  }
  const row = await read(id);
  const files = allowed(row) && row.id === id ? row.effectPhotos.filter(f => /^[\w.-]+\.(png|jpe?g|webp|gif)$/i.test(f)) : [];
  const current = async file => {
    const next = await read(id);
    return allowed(next) && next.id === id && next.rev === row.rev && next.effectPhotos.includes(file);
  };
  for (const [file, entry] of Object.entries(index)) {
    if (entry.ready && entry.rev === row?.rev && files.includes(file)) continue;
    entry.ready = false;
    await save();
    await store(entry.hash);
    delete index[file];
    await save();
  }
  for (const file of files) {
    if (index[file]) continue;
    const data = await thumbnail(await image(id, file));
    if (!await current(file)) return;
    const hash = createHash("sha256").update(JSON.stringify([id, file, row.rev])).update(data).digest("hex");
    index[file] = { hash, rev: row.rev, ready: false };
    await save();
    await store(hash, data);
    if (!await current(file)) {
      await store(hash);
      delete index[file];
      await save();
      return;
    }
    index[file].ready = true;
    await save();
  }
}

async function scan(store) {
  const dir = "/media-state";
  const known = new Set((await readdir(dir)).filter(f => f.endsWith(".json")).map(f => f.slice(0, -5)));
  const read = async id => {
    const res = await fetch(records + "/" + id, { redirect: "error", signal: AbortSignal.timeout(8000) });
    if (res.status === 404 || res.status === 403) return null;
    if (!res.ok) throw Error("读取失败");
    return res.json();
  };
  const image = async (id, file) => {
    const res = await request(pb + "/files/mod_parts/" + id + "/" + file + "?thumb=640x0");
    const size = Number(res.headers.get("content-length"));
    if (!(size > 0 && size <= 12 * 1024 * 1024)) throw Error("图片过大或长度未知");
    return Buffer.from(await res.arrayBuffer());
  };
  const sync = id => reconcile(dir, store, id, read, image).catch(() => console.error("缩略图同步失败，将重试"));
  for (const id of known) await sync(id);
  for (let page = 1; ; page++) {
    const filter = encodeURIComponent('status="published" && license="original"');
    const res = await request(records + "?fields=id&sort=id&perPage=100&page=" + page + "&filter=" + filter);
    const { items, totalPages } = await res.json();
    for (const { id } of items) if (!known.has(id)) await sync(id);
    if (page >= totalPages) return;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const store = mediaStore(process.env);
  do {
    await scan(store).catch(() => console.error("本站缩略图扫描失败，将重试"));
    await delay(60000);
  } while (true);
}
