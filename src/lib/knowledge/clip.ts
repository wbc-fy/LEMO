import "server-only";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { featureWords } from "./kit-chinese";

const revision = "36e679e65c2a2fead755ae21162091293ad37834";

export function decodeVector(value: unknown) {
  if (typeof value !== "string" || !/^[A-Za-z0-9+/]{683}=$/.test(value)) return;
  const bytes = new Int8Array(Buffer.from(value, "base64"));
  const norm = Math.sqrt(bytes.reduce((sum, x) => sum + x * x, 0));
  if (norm && bytes.length === 512) return { bytes, norm };
}
export type Vector = NonNullable<ReturnType<typeof decodeVector>>;

export function similarity(a: Vector, b: Vector) {
  let dot = 0;
  for (let i = 0; i < a.bytes.length; i++) dot += a.bytes[i] * b.bytes[i];
  return dot / (a.norm * b.norm);
}

export function clipPort() {
  const port = Number(process.env.LEMO_CLIP_PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return;
  return port;
}

async function encode(input: { text: string } | { image: string; discover: true }, signal: AbortSignal) {
  const port = clipPort();
  if (!port) return;
  try {
    const res = await fetch("http://127.0.0.1:" + port + "/encode", {
      method: "POST",
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.any([signal, AbortSignal.timeout("image" in input ? 4500 : 1500)]),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    if (!res.ok) return;
    const data = await res.json();
    if (data.model !== revision) return;
    const vector = decodeVector(data.vector);
    if (!vector) return;
    const words: string[] = Array.isArray(data.words)
      ? data.words.slice(0, 24).filter((s: unknown) => typeof s === "string" && s.length <= 64) : [];
    return { vector, subject: decodeVector(data.subject), words };
  } catch {
    signal.throwIfAborted();
  }
}

export function imageVector(jpeg: Buffer, signal: AbortSignal) {
  return encode({ image: jpeg.toString("base64"), discover: true }, signal);
}

let cache: { version: string; vectors: Map<string, Vector> } | undefined;
async function bank() {
  const path = join(
    process.env.LEMO_SYNC_DIR || ".model-sync",
    "public-covers",
    "clip-zh.json",
  );
  const info = await stat(path);
  if (info.size > 2_000_000) return;
  const version = [path, info.ino, info.size, info.mtimeMs].join("|");
  if (cache?.version === version) return cache.vectors;
  const data = JSON.parse(await readFile(path, "utf8"));
  if (data.model !== revision) return;
  const vectors = new Map<string, Vector>();
  for (const [term, raw] of Object.entries(data.vectors)) {
    const v = decodeVector(raw);
    if (v) vectors.set(term, v);
  }
  cache = { version, vectors };
  return vectors;
}

export async function textVector(traits: string[][], signal: AbortSignal) {
  signal.throwIfAborted();
  if (!traits.length) return;
  // 仅编码正向外观词，不发送账号、聊天历史或排除项。
  const text = traits.map(g => g.find(t => /\p{Script=Han}/u.test(t)) ?? g[0]).filter(Boolean).join("，");
  const live = text ? await encode({ text }, signal) : undefined;
  if (live) return live.vector;
  const vectors = await bank().catch(() => undefined);
  if (!vectors) return;
  const terms = new Set<Vector>();
  for (const group of traits) {
    for (const t of group.flatMap(featureWords)) {
      const vec = vectors.get(t);
      if (vec) {
        terms.add(vec);
        break;
      }
    }
  }
  if (!terms.size) return;
  const mean = new Float32Array(512);
  for (const v of terms)
    for (let i = 0; i < mean.length; i++) mean[i] += v.bytes[i] / v.norm;
  const scale = 127 / Math.max(...mean.map(Math.abs));
  if (!Number.isFinite(scale)) return;
  const bytes = Int8Array.from(mean, (x) => Math.round(x * scale));
  return decodeVector(Buffer.from(bytes).toString("base64"));
}

let pictureCache: { version: string; vectors: Map<string, Vector> } | undefined;
// 向量只参与相似检索，不充当规格或视觉标签证据。按已审核的内容摘要读取。
export async function pictureStamp() {
  try {
    const path = join(
      process.env.LEMO_SYNC_DIR || ".model-sync",
      "public-covers",
      "clip-images.json",
    );
    const info = await stat(path);
    if (info.size <= 96_000_000)
      return [path, info.ino, info.size, info.mtimeMs].join("|");
  } catch {
    /* 没有部署图库向量时仍使用已核验的特征 */
  }
  return "";
}
let loading:
  | { version: string; task: Promise<Map<string, Vector> | undefined> }
  | undefined;
export async function pictureBank(stamp?: string) {
  const version = stamp ?? (await pictureStamp());
  if (!version) return;
  if (pictureCache?.version === version) return pictureCache.vectors;
  if (loading?.version === version) return loading.task;
  const task = loadPictures(version);
  loading = { version, task };
  try {
    return await task;
  } finally {
    if (loading?.task === task) loading = undefined;
  }
}
async function loadPictures(version: string) {
  const path = join(
    process.env.LEMO_SYNC_DIR || ".model-sync",
    "public-covers",
    "clip-images.json",
  );
  try {
    // 读完后再次核对版本，避免文件在加载期间换批。
    const data = JSON.parse(await readFile(path, "utf8"));
    if (data.model !== revision) return;
    const vectors = new Map<string, Vector>();
    for (const [file, raw] of Object.entries(data.vectors)) {
      const v = decodeVector(raw);
      if (v) vectors.set(file, v);
    }
    if ((await pictureStamp()) !== version) return;
    pictureCache = { version, vectors };
    return vectors;
  } catch {
    return;
  }
}
