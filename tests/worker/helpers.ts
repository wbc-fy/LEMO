/**
 * tests/worker 共用夹具（文件名不是 *.test.ts，不会被 vitest 收集）
 *
 * 只做两件事：
 *   ① 造「结构合法、只读解析器运动」的 GLB（头部 + JSON chunk + 可选 BIN chunk）；
 *   ② 造真实格式的图片头（PNG IHDR / JPEG SOF），供纹理解码上界测试。
 *
 * 刻意不依赖 gltf-transform：复杂度闸门的全部测试都发生在解码之前，
 * 用 3 行手写字节就能把 Gate 打红/打绿，不必拖进 4MB 真件。
 */
export const MB = 1024 * 1024;

export interface GlbImage {
  /** 图片解码后的像素宽高（inspectGlb 从 PNG/JPEG 头读，不真正解码） */
  width: number;
  height: number;
  /** 覆盖默认的 PNG 字节（负向测试造坏图用） */
  bytes?: Uint8Array;
  mimeType?: string;
}

export interface GlbOptions {
  meshes?: number;
  primitivesPerMesh?: number;
  trianglesPerPrimitive?: number;
  /** glTF primitive.mode：4=TRIANGLES（缺省）、5=TRIANGLE_STRIP…… */
  mode?: number;
  /** json.nodes 数量（场景节点数上限测试用） */
  nodes?: number;
  /** 内嵌图片（bufferView 指向 BIN chunk） */
  images?: GlbImage[];
  /** 把图片改成外链 uri（负向测试：单文件 GLB 不支持） */
  externalImageUri?: boolean;
  /** 覆盖 images[0].bufferView（越界负向测试用） */
  imageBufferViewOverride?: number;
}

/** 造一个只有 IHDR 的 PNG 头（33 字节）：inspectGlb 只读宽高，不校验 CRC */
export function pngBytes(width: number, height: number): Uint8Array {
  const out = new Uint8Array(33);
  out.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0); // \x89PNG\r\n\x1a\n
  const dv = new DataView(out.buffer);
  dv.setUint32(8, 13); // IHDR chunk length
  out.set([0x49, 0x48, 0x44, 0x52], 12); // "IHDR"
  dv.setUint32(16, width);
  dv.setUint32(20, height);
  out.set([8, 6, 0, 0, 0], 24); // bitDepth=8 / colorType=6(RGBA) / 三个 0
  return out;
}

/** 造 JPEG 头（SOF0）：只到尺寸字段，供尺寸解析 */
export function jpegBytes(width: number, height: number): Uint8Array {
  // FFD8 + SOI；FFE0 APP0(len=16) 填 14 字节；FFC0 SOF0(len=17) + precision + height + width + 3 分量
  const out = new Uint8Array([
    0xff, 0xd8,
    0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00,
    0xff, 0xc0, 0x00, 0x11, 0x08, 0, 0, 0, 0, 0x03, 0x01, 0x11, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01,
  ]);
  // SOF0 段：marker(2) + length(2) + precision(1) + height(2) + width(2) + …，
  // 解析器按「length 高字节位置 +3」取 height，因此尺寸落在 25..28。
  out[25] = (height >> 8) & 0xff;
  out[26] = height & 0xff;
  out[27] = (width >> 8) & 0xff;
  out[28] = width & 0xff;
  return out;
}

/**
 * 造结构合法的最小 GLB（无 BIN chunk 时与旧夹具一致；有 images 时追加 BIN chunk）。
 * 三角面口径由 trianglesPerPrimitive 决定：每 primitive 的 indices/POSITION count = 面数 × 3。
 */
export function makeGlb(opts: GlbOptions = {}): Uint8Array {
  const {
    meshes = 1,
    primitivesPerMesh = 1,
    trianglesPerPrimitive = 1,
    mode = 4,
    nodes = 0,
    images = [],
    externalImageUri = false,
    imageBufferViewOverride,
  } = opts;

  const binParts: Uint8Array[] = [];
  let binLen = 0;
  const imageViews: Array<{ buffer: number; byteOffset: number; byteLength: number }> = [];
  const jsonImages: Array<Record<string, unknown>> = [];
  for (const img of images) {
    const data = img.bytes ?? pngBytes(img.width, img.height);
    if (externalImageUri) {
      jsonImages.push({ uri: "https://cdn.example.com/tex.png", mimeType: img.mimeType ?? "image/png" });
      continue;
    }
    const bufferView = 2 + imageViews.length; // 0/1 固定给 POSITION/indices 复用
    imageViews.push({ buffer: 0, byteOffset: binLen, byteLength: data.length });
    binParts.push(data);
    binLen += data.length;
    jsonImages.push({ bufferView, mimeType: img.mimeType ?? "image/png" });
  }
  if (imageBufferViewOverride !== undefined && jsonImages.length) {
    jsonImages[0].bufferView = imageBufferViewOverride; // 越界负向测试
  }

  const json: Record<string, unknown> = {
    asset: { version: "2.0" },
    scene: 0,
    scenes: [{ nodes: [] }],
    nodes: Array.from({ length: nodes }, () => ({})),
    meshes: Array.from({ length: meshes }, () => ({
      primitives: Array.from({ length: primitivesPerMesh }, () => ({
        attributes: { POSITION: 0 },
        indices: 1,
        mode,
      })),
    })),
    accessors: [
      { bufferView: 0, componentType: 5126, count: trianglesPerPrimitive * 3, type: "VEC3" },
      { bufferView: 1, componentType: 5125, count: trianglesPerPrimitive * 3, type: "SCALAR" },
    ],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: trianglesPerPrimitive * 36 },
      { buffer: 0, byteOffset: 0, byteLength: trianglesPerPrimitive * 12 },
      ...imageViews,
    ],
    buffers: [{ byteLength: Math.max(binLen, trianglesPerPrimitive * 36) }],
  };
  if (jsonImages.length) json.images = jsonImages;

  const enc = new TextEncoder().encode(JSON.stringify(json));
  const jsonPadded = new Uint8Array(Math.ceil(enc.length / 4) * 4).fill(0x20);
  jsonPadded.set(enc);

  let binPadded = new Uint8Array(0);
  if (binLen > 0) {
    binPadded = new Uint8Array(Math.ceil(binLen / 4) * 4); // 补 0
    let off = 0;
    for (const part of binParts) {
      binPadded.set(part, off);
      off += part.length;
    }
  }

  const total = 12 + 8 + jsonPadded.length + (binLen > 0 ? 8 + binPadded.length : 0);
  const out = new Uint8Array(total);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true); // "glTF"
  dv.setUint32(4, 2, true);
  dv.setUint32(8, total, true);
  dv.setUint32(12, jsonPadded.length, true);
  dv.setUint32(16, 0x4e4f534a, true); // "JSON"
  out.set(jsonPadded, 20);
  if (binLen > 0) {
    dv.setUint32(20 + jsonPadded.length, binPadded.length, true);
    dv.setUint32(24 + jsonPadded.length, 0x004e4942, true); // "BIN\0"
    out.set(binPadded, 28 + jsonPadded.length);
  }
  return out;
}

export interface StubJob {
  id: string;
  partId?: string;
  ownerId?: string;
  inputKey?: string;
  leaseToken?: string;
  attempts?: number;
  [key: string]: unknown;
}

export function job(id: string, over: Record<string, unknown> = {}): StubJob {
  return {
    id,
    partId: "part_" + id,
    ownerId: "owner_" + id,
    inputKey: `mod-parts/owner_${id}/${id}.glb`,
    attempts: 0,
    ...over,
  };
}

/** 记录调用顺序的 pb 桩：子进程测试要断言「exit 之后才 claim」 */
export function stubPb(queue: StubJob[]) {
  const calls: Array<{ fn: string; id?: string; patch?: unknown }> = [];
  const pending = queue.slice();
  return {
    calls,
    workerId: "w-test",
    leaseMs: 60000,
    maxAttempts: 3,
    async reclaimStale() {
      return { reclaimed: 0, failed: 0 };
    },
    async claimNext() {
      const next = pending.length ? pending.shift()! : null;
      calls.push({ fn: "claimNext", id: next?.id });
      return next;
    },
    async heartbeat() {
      return true;
    },
    async setStage(id: string, stage: string) {
      calls.push({ fn: "setStage", id, patch: stage });
    },
    async assertLease() {
      return true;
    },
    async succeed(id: string, patch: unknown) {
      calls.push({ fn: "succeed", id, patch });
      return true;
    },
    async fail(id: string, message: string) {
      calls.push({ fn: "fail", id, patch: message });
      return { retry: false, lost: false };
    },
    async expiredReservations() {
      return [];
    },
    async listStaleJobs() {
      return [];
    },
    async assetReferenced() {
      return true;
    },
    async markStage() {},
    async setPieces() {},
  };
}
