/**
 * Worker 单件加工硬上限（R-16，2026-12-07；R-16 跟进 2026-12-07 晚）
 *
 * 为什么单独成模块：加工主循环（index.mjs）负责队列与租约，这里只回答两个问题——
 *   ① 这件模型**值不值得解码**（字节数 / 三角面 / 网格 / 顶点 / 图元 / 节点 /
 *      accessor 元素 / 内嵌纹理解码上界 / STL 面数估算）；
 *   ② 一件任务最多能占多久（硬超时工具）。
 * 放在一起是为了让"闸门"能被离线负向测试直接打（tests/worker/*.test.ts），
 * 不必拖进 gltf-transform 与真件。
 *
 * 三条基础上限的意义（默认值来自实测，不是拍的）：
 *   - LEMO_WORKER_MAX_GLB_BYTES：与 src/lib/config.ts 的 modGlbConfig.maxBytes 同值 32MB。
 *     worker 常驻 68MB、工作集 ≈ 10.7× 输入，32MB → ~410MB，给容器 mem_limit 512MB 留余量。
 *   - LEMO_WORKER_MAX_TRIANGLES：32MB 只约束**压缩后**体积；draco 可以把几千万三角面塞进
 *     5MB，解码后是 OOM / 硬超时。3,000,000 面 ≈ 实测大件（10.5 万面）的 28 倍，
 *     正常设计件够用，异常件在**解码前**拒绝。
 *   - LEMO_WORKER_MAX_MESHES：网格数不直接吃内存，但每个 mesh 都要过 weld/dedup/prune，
 *     天文数字的网格同样能把一件任务拖成分钟级。20,000 是 sanity cap，不是业务配额。
 *
 * R-16 跟进新增五类边界（默认值同样按"实测大件的数十倍"取，只拦异常件）：
 *   - 顶点数 LEMO_WORKER_MAX_VERTICES：POSITION accessor 去重后求和。实测大件 15.6 万，
 *     默认 600 万（≈38×）；网格少但每网格塞满顶点时仍会逐顶点过 weld。
 *   - 图元数 LEMO_WORKER_MAX_PRIMITIVES：每个 primitive 都要过整条加工链，实测 262，默认 5 万。
 *   - 节点数 LEMO_WORKER_MAX_NODES：场景节点要遍历/重采样，实测 234，默认 10 万。
 *   - accessor 元素总量 LEMO_WORKER_MAX_ACCESSOR_ELEMENTS：防 morph/skin 用大量小 accessor
 *     绕过面数闸门；实测 62.6 万，默认 6,000 万。
 *   - 纹理解码 LEMO_WORKER_MAX_TEXTURE_BYTES / _TEXTURE_SIDE：v1 加工链不解纹理像素，
 *     但播放端/将来加纹理步骤要按 RGBA 展开算内存。默认总 512MB（≈两张 8K RGBA）、
 *     单图边长 8192。尺寸从 PNG IHDR / JPEG SOF / WebP 头读，**不解码像素**；
 *     认不出格式时按压缩字节 ×64 保守膨胀估算（边长不参与单图闸门），并计入 unknown 计数。
 *   - STL LEMO_WORKER_MAX_STL_TRIANGLES：STL 不加工（skipped），但播放端直接吃三角面，
 *     按二进制 STL「84 + 50×面数」估算；默认 70 万 ≈ 默认 32MB 字节上限能装下的最大面数，
 *     默认配置下不改变既有行为，只在调大字节上限后生效（ASCII STL 估算偏保守）。
 *
 * 解析纪律：只读 GLB 头部 + JSON chunk + 图片文件头（O(1) 额外内存），**不解码 BIN、
 * 不实例化 Draco、不解图片像素**。任何读不懂的输入（magic 不符、声明长度对不上、
 * accessor/bufferView 越界、外链纹理）一律 fail closed：拒绝加工并写明确错误，
 * 绝不把未知件交给解码器赌它不 OOM。
 *
 * 硬超时的边界（R-16 跟进已修正）：`withTimeout` 只能打断"事件循环还能转"的挂起
 * （半开 TCP、第三方 API 不返回）。**纯同步死循环打断不了**——这种件由 index.mjs 交给
 * 独立子进程（worker/task-child.mjs），父进程到点 `kill("SIGKILL")` 并等 exit 事件；
 * 本模块的 `withTimeout` 继续负责子进程之外的网络/租约 I/O 阶段。
 */

export class TaskTimeoutError extends Error {
  constructor(message) {
    super(message);
    this.name = "TaskTimeoutError";
  }
}

/** 单件硬超时默认 10 分钟：正常件全程 <1s（实测 4.35MB/132ms draco），
 *  10 分钟足够覆盖最慢的 32MB 极端件，又不至于让一条卡死任务占租约到天亮。 */
export const DEFAULT_TASK_TIMEOUT_MS = 10 * 60 * 1000;
export const DEFAULT_MAX_GLB_BYTES = 32 * 1024 * 1024;
export const DEFAULT_MAX_TRIANGLES = 3_000_000;
export const DEFAULT_MAX_MESHES = 20_000;
export const DEFAULT_MAX_VERTICES = 6_000_000;
export const DEFAULT_MAX_PRIMITIVES = 50_000;
export const DEFAULT_MAX_NODES = 100_000;
export const DEFAULT_MAX_ACCESSOR_ELEMENTS = 60_000_000;
/** 内嵌纹理解码后总字节（RGBA 上界）：512MB ≈ 两张 8192×8192×4 */
export const DEFAULT_MAX_TEXTURE_BYTES = 512 * 1024 * 1024;
export const DEFAULT_MAX_TEXTURE_SIDE = 8192;
/** 默认 70 万 ≈ 默认 32MB 上限下二进制 STL 的最大面数（(32MB-84)/50 ≈ 67 万） */
export const DEFAULT_MAX_STL_TRIANGLES = 700_000;

/** 认不出图片格式时的保守膨胀系数（压缩字节 → 解码后字节的估算倍数） */
const TEXTURE_UNKNOWN_EXPANSION = 64;

const GLB_MAGIC = 0x46546c67; // "glTF"（小端 u32）
const CHUNK_JSON = 0x4e4f534a; // "JSON"（小端 u32）
const CHUNK_BIN = 0x004e4942; // "BIN\0"（小端 u32）

/** 环境变量读正整数：缺省用默认值；**写了但不是正整数 = 拒绝启动**（fail closed）。
 *  静默回落默认值会让一次手滑的 `LEMO_WORKER_MAX_TRIANGLES=3M` 看起来"生效了"。 */
function readPositiveInt(raw, fallback, name) {
  if (raw === undefined || raw === null || String(raw).trim() === "") return fallback;
  const n = Number(String(raw).trim());
  if (!Number.isSafeInteger(n) || n <= 0) {
    throw new Error(`环境变量 ${name} 非法（需要正整数，收到「${raw}」）——拒绝启动，避免带着错误上限跑生产`);
  }
  return n;
}

/**
 * 从环境变量解析全部复杂度上限 + 单件硬超时（index.mjs 的 mainLoop/boot 共用）。
 * @param {Record<string, string | undefined>} [env]
 */
export function resolveWorkerLimits(env = process.env) {
  return {
    taskTimeoutMs: readPositiveInt(env.LEMO_WORKER_TASK_TIMEOUT_MS, DEFAULT_TASK_TIMEOUT_MS, "LEMO_WORKER_TASK_TIMEOUT_MS"),
    maxGlbBytes: readPositiveInt(env.LEMO_WORKER_MAX_GLB_BYTES, DEFAULT_MAX_GLB_BYTES, "LEMO_WORKER_MAX_GLB_BYTES"),
    maxTriangles: readPositiveInt(env.LEMO_WORKER_MAX_TRIANGLES, DEFAULT_MAX_TRIANGLES, "LEMO_WORKER_MAX_TRIANGLES"),
    maxMeshes: readPositiveInt(env.LEMO_WORKER_MAX_MESHES, DEFAULT_MAX_MESHES, "LEMO_WORKER_MAX_MESHES"),
    maxVertices: readPositiveInt(env.LEMO_WORKER_MAX_VERTICES, DEFAULT_MAX_VERTICES, "LEMO_WORKER_MAX_VERTICES"),
    maxPrimitives: readPositiveInt(env.LEMO_WORKER_MAX_PRIMITIVES, DEFAULT_MAX_PRIMITIVES, "LEMO_WORKER_MAX_PRIMITIVES"),
    maxNodes: readPositiveInt(env.LEMO_WORKER_MAX_NODES, DEFAULT_MAX_NODES, "LEMO_WORKER_MAX_NODES"),
    maxAccessorElements: readPositiveInt(
      env.LEMO_WORKER_MAX_ACCESSOR_ELEMENTS,
      DEFAULT_MAX_ACCESSOR_ELEMENTS,
      "LEMO_WORKER_MAX_ACCESSOR_ELEMENTS"
    ),
    maxTextureBytes: readPositiveInt(env.LEMO_WORKER_MAX_TEXTURE_BYTES, DEFAULT_MAX_TEXTURE_BYTES, "LEMO_WORKER_MAX_TEXTURE_BYTES"),
    maxTextureSide: readPositiveInt(env.LEMO_WORKER_MAX_TEXTURE_SIDE, DEFAULT_MAX_TEXTURE_SIDE, "LEMO_WORKER_MAX_TEXTURE_SIDE"),
    maxStlTriangles: readPositiveInt(env.LEMO_WORKER_MAX_STL_TRIANGLES, DEFAULT_MAX_STL_TRIANGLES, "LEMO_WORKER_MAX_STL_TRIANGLES"),
  };
}

/** 读 accessor.count（索引或顶点数）。越界/类型不对 = 输入不可信 → fail closed。 */
function accessorCount(accessors, index, label) {
  if (!Number.isSafeInteger(index) || index < 0 || index >= accessors.length) {
    throw new Error(`GLB 结构非法：${label} 指向不存在的 accessor ${index}（fail closed，拒绝加工）`);
  }
  const accessor = accessors[index];
  if (!accessor || typeof accessor !== "object") {
    throw new Error(`GLB 结构非法：${label} 的 accessor 不是对象（fail closed，拒绝加工）`);
  }
  const count = accessor.count;
  if (!Number.isSafeInteger(count) || count < 0) {
    throw new Error(`GLB 结构非法：${label} 的 accessor.count 非法（fail closed，拒绝加工）`);
  }
  return count;
}

/** 在 JSON chunk 之后找 BIN chunk。只做长度越界校验，不认识其他 chunk 就跳过（规范要求忽略）。 */
function readBinChunk(bytes, view, offset) {
  let bin = null;
  let p = offset;
  while (p + 8 <= bytes.byteLength) {
    const len = view.getUint32(p, true);
    const type = view.getUint32(p + 4, true);
    if (p + 8 + len > bytes.byteLength) {
      throw new Error(`GLB chunk 长度 ${len} 越界（offset=${p}），拒绝加工（fail closed）`);
    }
    if (type === CHUNK_BIN) {
      bin = bytes.subarray(p + 8, p + 8 + len);
      break;
    }
    p += 8 + len;
  }
  return bin;
}

/** 取图片的 bufferView 字节；越界/引用非 0 号 buffer/缺 BIN 一律 fail closed。 */
function bufferViewBytes({ json, bin, index, label }) {
  const views = Array.isArray(json.bufferViews) ? json.bufferViews : [];
  if (!Number.isSafeInteger(index) || index < 0 || index >= views.length) {
    throw new Error(`GLB 结构非法：${label} 指向不存在的 bufferView ${index}（fail closed，拒绝加工）`);
  }
  const bv = views[index];
  if (!bv || typeof bv !== "object") {
    throw new Error(`GLB 结构非法：${label} 的 bufferView 不是对象（fail closed，拒绝加工）`);
  }
  const byteOffset = bv.byteOffset === undefined ? 0 : bv.byteOffset;
  const byteLength = bv.byteLength;
  if (!Number.isSafeInteger(byteOffset) || byteOffset < 0) {
    throw new Error(`GLB 结构非法：${label} 的 bufferView.byteOffset 非法（fail closed，拒绝加工）`);
  }
  if (!Number.isSafeInteger(byteLength) || byteLength <= 0) {
    throw new Error(`GLB 结构非法：${label} 的 bufferView.byteLength 非法（fail closed，拒绝加工）`);
  }
  const bufferIndex = bv.buffer === undefined ? 0 : bv.buffer;
  if (bufferIndex !== 0) {
    throw new Error(`GLB 结构非法：${label} 引用了非 0 号 buffer（GLB 只允许单 buffer），拒绝加工（fail closed）`);
  }
  if (!bin) {
    throw new Error(`GLB 缺少 BIN chunk，但 ${label} 指向 bufferView ${index}（fail closed，拒绝加工）`);
  }
  if (byteOffset + byteLength > bin.byteLength) {
    throw new Error(
      `GLB 结构非法：${label} 的 bufferView 越界（offset=${byteOffset} len=${byteLength} BIN=${bin.byteLength}），` +
        `拒绝加工（fail closed）`
    );
  }
  const buffers = Array.isArray(json.buffers) ? json.buffers : [];
  const declared = buffers[0] && typeof buffers[0] === "object" ? buffers[0].byteLength : undefined;
  if (Number.isSafeInteger(declared) && byteOffset + byteLength > declared) {
    throw new Error(
      `GLB 结构非法：${label} 的 bufferView 超出 buffer 声明长度（${byteOffset}+${byteLength} > ${declared}），` +
        `拒绝加工（fail closed）`
    );
  }
  return bin.subarray(byteOffset, byteOffset + byteLength);
}

/** 从 JPEG 段表里读 SOF 尺寸（不解码像素）。 */
function jpegSize(u) {
  if (u.length < 4 || u[0] !== 0xff || u[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < u.length) {
    while (i < u.length && u[i] !== 0xff) i += 1;
    while (i < u.length && u[i] === 0xff) i += 1;
    if (i >= u.length) return null;
    const marker = u[i];
    i += 1;
    // 无 length 字段的独立标记
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (i + 1 >= u.length) return null;
    const len = (u[i] << 8) | u[i + 1];
    if (len < 2) return null;
    // SOF0/1/2/3/5/6/7/9/10/11/13/14/15（排除 DHT C4 / JPG C8 / DAC CC）
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      if (i + 6 >= u.length) return null;
      const height = (u[i + 3] << 8) | u[i + 4];
      const width = (u[i + 5] << 8) | u[i + 6];
      return width > 0 && height > 0 ? { width, height, format: "jpeg" } : null;
    }
    i += len;
  }
  return null;
}

/** 从 WebP 容器头读尺寸（VP8X 扩展 / VP8L 无损 / VP8 有损）。 */
function webpSize(u) {
  const chunk = String.fromCharCode(u[12], u[13], u[14], u[15]);
  if (chunk === "VP8X" && u.length >= 30) {
    const width = 1 + (u[24] | (u[25] << 8) | (u[26] << 16));
    const height = 1 + (u[27] | (u[28] << 8) | (u[29] << 16));
    return width > 0 && height > 0 ? { width, height, format: "webp" } : null;
  }
  if (chunk === "VP8 " && u.length >= 30 && u[23] === 0x9d && u[24] === 0x01 && u[25] === 0x2a) {
    const width = (u[26] | (u[27] << 8)) & 0x3fff;
    const height = (u[28] | (u[29] << 8)) & 0x3fff;
    return width > 0 && height > 0 ? { width, height, format: "webp" } : null;
  }
  if (chunk === "VP8L" && u.length >= 26 && u[20] === 0x2f) {
    const width = 1 + (((u[21] & 0x3f) << 8) | u[22]);
    const height = 1 + (((u[23] & 0x0f) << 10) | (u[24] << 2) | (u[25] >> 6));
    return width > 0 && height > 0 ? { width, height, format: "webp" } : null;
  }
  return null;
}

/** 从图片文件头读像素尺寸；认不出返回 null（调用方按保守系数估算）。 */
function imageSize(u) {
  if (u.length >= 24 && u[0] === 0x89 && u[1] === 0x50 && u[2] === 0x4e && u[3] === 0x47) {
    if (u[12] !== 0x49 || u[13] !== 0x48 || u[14] !== 0x44 || u[15] !== 0x52) return null; // 不是 IHDR
    const width = ((u[16] << 24) | (u[17] << 16) | (u[18] << 8) | u[19]) >>> 0;
    const height = ((u[20] << 24) | (u[21] << 16) | (u[22] << 8) | u[23]) >>> 0;
    return width > 0 && height > 0 ? { width, height, format: "png" } : null;
  }
  if (u.length >= 4 && u[0] === 0xff && u[1] === 0xd8) return jpegSize(u);
  if (
    u.length >= 30 &&
    u[0] === 0x52 && u[1] === 0x49 && u[2] === 0x46 && u[3] === 0x46 && // RIFF
    u[8] === 0x57 && u[9] === 0x45 && u[10] === 0x42 && u[11] === 0x50 // WEBP
  ) {
    return webpSize(u);
  }
  return null;
}

/** data: URI → 字节（GLB 允许纹理走 data URI，仍属"单文件内嵌"） */
function dataUriBytes(uri) {
  const comma = uri.indexOf(",");
  if (comma < 0) return null;
  const meta = uri.slice(5, comma); // 跳过 "data:"
  const payload = uri.slice(comma + 1);
  try {
    if (/;base64/i.test(meta)) return new Uint8Array(Buffer.from(payload, "base64"));
    return new TextEncoder().encode(decodeURIComponent(payload));
  } catch {
    return null;
  }
}

/**
 * 只读解析 GLB 并统计复杂度。返回值：
 *   { inBytes, triangles, meshes, primitives, nodes, vertices, accessorElements,
 *     images, textureBytes, textureMaxSide, textureUnknownSides }
 * 三角面口径：TRIANGLES（mode=4，缺省即 4）按 count/3；TRIANGLE_STRIP（5）/
 *   TRIANGLE_FAN（6）按 count 计**保守上界**（不按精确公式少算，防止用条带绕过面数闸门）；
 *   POINTS/LINES（0–3）不产生三角面，跳过。有 indices 用 indices.count，否则用 POSITION.count。
 * 顶点口径：所有 primitive 的 POSITION accessor **去重后** count 求和。
 * 纹理口径：images 的 bufferView/data URI 文件头尺寸 → 宽×高×4 的 RGBA 上界；认不出格式 ×64。
 */
export function inspectGlb(input) {
  const bytes = input;
  if (!(bytes instanceof Uint8Array)) {
    throw new Error("输入不是字节数组，无法确认模型复杂度（fail closed，拒绝加工）");
  }
  if (bytes.byteLength < 20) {
    throw new Error(`GLB 文件过短（${bytes.byteLength} 字节），无法解析头部（fail closed，拒绝加工）`);
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) !== GLB_MAGIC) {
    throw new Error("不是合法 GLB（magic 不匹配），拒绝加工（fail closed，未交给解码器）");
  }
  const version = view.getUint32(4, true);
  if (version !== 2) {
    throw new Error(`GLB 版本 ${version} 不受支持（只接受 glTF 2.0），拒绝加工（fail closed）`);
  }
  const declared = view.getUint32(8, true);
  if (declared !== bytes.byteLength) {
    throw new Error(`GLB 声明长度 ${declared} 与实际 ${bytes.byteLength} 不一致，拒绝加工（fail closed）`);
  }
  const jsonLen = view.getUint32(12, true);
  const jsonType = view.getUint32(16, true);
  if (jsonType !== CHUNK_JSON) {
    throw new Error("GLB 首个 chunk 不是 JSON，拒绝加工（fail closed）");
  }
  if (jsonLen === 0 || 20 + jsonLen > bytes.byteLength) {
    throw new Error("GLB JSON chunk 长度非法，拒绝加工（fail closed）");
  }

  let json = null;
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(20, 20 + jsonLen));
    // 规范要求用空格补齐；对少量 NUL 补齐的导出器宽容（只去尾部，不改结构）
    json = JSON.parse(text.replace(/[\u0000\s]+$/, ""));
  } catch (err) {
    throw new Error(`GLB JSON chunk 无法解析（${String(err).slice(0, 120)}），拒绝加工（fail closed）`);
  }
  if (!json || typeof json !== "object" || Array.isArray(json)) {
    throw new Error("GLB JSON 顶层不是对象，拒绝加工（fail closed）");
  }

  const accessors = Array.isArray(json.accessors) ? json.accessors : [];
  const meshes = Array.isArray(json.meshes) ? json.meshes : [];
  const nodes = Array.isArray(json.nodes) ? json.nodes : [];
  let triangles = 0;
  let primitives = 0;
  let vertices = 0;
  /** POSITION accessor 去重，避免多个 primitive 复用一个 accessor 时重复计顶点 */
  const countedPositions = new Set();

  for (let mi = 0; mi < meshes.length; mi += 1) {
    const mesh = meshes[mi];
    if (!mesh || typeof mesh !== "object") {
      throw new Error(`GLB 结构非法：meshes[${mi}] 不是对象（fail closed，拒绝加工）`);
    }
    const prims = Array.isArray(mesh.primitives) ? mesh.primitives : [];
    for (let pi = 0; pi < prims.length; pi += 1) {
      const prim = prims[pi];
      if (!prim || typeof prim !== "object") {
        throw new Error(`GLB 结构非法：meshes[${mi}].primitives[${pi}] 不是对象（fail closed，拒绝加工）`);
      }
      primitives += 1;
      const attributes = prim.attributes && typeof prim.attributes === "object" ? prim.attributes : null;
      // ---- 顶点数：所有模式的 POSITION 都占内存，不只是三角面 ----
      const position = attributes ? attributes.POSITION : undefined;
      if (position !== undefined && position !== null && !countedPositions.has(position)) {
        countedPositions.add(position);
        vertices += accessorCount(accessors, position, `meshes[${mi}].primitives[${pi}].POSITION`);
      }
      const mode = prim.mode === undefined ? 4 : prim.mode;
      // POINTS(0)/LINES(1)/LINE_LOOP(2)/LINE_STRIP(3) 不产生三角面
      if (mode === 0 || mode === 1 || mode === 2 || mode === 3) continue;
      let count;
      if (prim.indices !== undefined && prim.indices !== null) {
        count = accessorCount(accessors, prim.indices, `meshes[${mi}].primitives[${pi}].indices`);
      } else {
        count = accessorCount(accessors, position, `meshes[${mi}].primitives[${pi}].POSITION`);
      }
      // 条带/扇形按 count 保守上界计，防止"每 3 个索引算一面"的精确公式被用来绕过闸门
      triangles += mode === 4 ? Math.floor(count / 3) : count;
    }
  }

  // accessor 元素总量：morph/skin 可以塞大量小 accessor，单看面数/顶点数拦不住
  let accessorElements = 0;
  for (let ai = 0; ai < accessors.length; ai += 1) {
    accessorElements += accessorCount(accessors, ai, `accessors[${ai}]`);
  }

  // ---- 内嵌纹理解码上界（只读图片文件头，不解像素） ----
  const images = Array.isArray(json.images) ? json.images : [];
  const bin = readBinChunk(bytes, view, 20 + jsonLen);
  let textureBytes = 0;
  let textureMaxSide = 0;
  let textureUnknownSides = 0;
  for (let ii = 0; ii < images.length; ii += 1) {
    const image = images[ii];
    if (!image || typeof image !== "object") {
      throw new Error(`GLB 结构非法：images[${ii}] 不是对象（fail closed，拒绝加工）`);
    }
    let data = null;
    if (image.bufferView !== undefined && image.bufferView !== null) {
      data = bufferViewBytes({ json, bin, index: image.bufferView, label: `images[${ii}].bufferView` });
    } else if (typeof image.uri === "string") {
      if (/^data:/i.test(image.uri)) {
        data = dataUriBytes(image.uri);
        if (!data) {
          throw new Error(`GLB 内嵌 data URI 纹理 images[${ii}] 无法解析，拒绝加工（fail closed）`);
        }
      } else {
        throw new Error(
          `GLB 纹理 images[${ii}] 使用外链 URI（单文件 GLB 不支持外链资源），拒绝加工（fail closed）`
        );
      }
    } else {
      throw new Error(`GLB 纹理 images[${ii}] 既无 bufferView 也无 uri，拒绝加工（fail closed）`);
    }
    if (!data || data.byteLength === 0) {
      throw new Error(`GLB 纹理 images[${ii}] 内容为空，拒绝加工（fail closed）`);
    }
    const dims = imageSize(data);
    if (dims) {
      const decoded = dims.width * dims.height * 4; // RGBA 展开上界
      if (!Number.isSafeInteger(decoded) || decoded <= 0) {
        throw new Error(`GLB 纹理 images[${ii}] 尺寸异常（${dims.width}×${dims.height}），拒绝加工（fail closed）`);
      }
      textureBytes += decoded;
      textureMaxSide = Math.max(textureMaxSide, dims.width, dims.height);
    } else {
      // 认不出格式：按压缩字节保守膨胀估算，边长未知（不参与单图边长闸门）
      textureUnknownSides += 1;
      textureBytes += data.byteLength * TEXTURE_UNKNOWN_EXPANSION;
    }
  }

  return {
    inBytes: bytes.byteLength,
    triangles,
    meshes: meshes.length,
    primitives,
    nodes: nodes.length,
    vertices,
    accessorElements,
    images: images.length,
    textureBytes,
    textureMaxSide,
    textureUnknownSides,
  };
}

/** 全部上限逐条断言（超了立刻抛，错误文案要能直接进 upload_jobs.error 给运营看）。
 *  比较式对 `undefined` 恒 false：离线测试只传关心的子集时，未传的闸门自动跳过。 */
export function assertWithinLimits(stats, limits) {
  if (stats.inBytes > limits.maxGlbBytes) {
    throw new Error(
      `模型字节数 ${stats.inBytes} 超上限 ${limits.maxGlbBytes}（拒绝加工：解码前拦下，不占工作集）`
    );
  }
  if (stats.meshes > limits.maxMeshes) {
    throw new Error(
      `模型网格数 ${stats.meshes} 超上限 ${limits.maxMeshes}（拒绝加工：解码前拦下，避免逐网格过加工链拖成硬超时）`
    );
  }
  if (stats.triangles > limits.maxTriangles) {
    throw new Error(
      `模型三角面数 ${stats.triangles} 超上限 ${limits.maxTriangles}（拒绝加工：解码前拦下，避免 OOM/硬超时）`
    );
  }
  if (stats.vertices > limits.maxVertices) {
    throw new Error(
      `模型顶点数 ${stats.vertices} 超上限 ${limits.maxVertices}（拒绝加工：解码前拦下，避免 weld/dedup 逐顶点过链拖成硬超时）`
    );
  }
  if (stats.primitives > limits.maxPrimitives) {
    throw new Error(
      `模型图元（primitive）数 ${stats.primitives} 超上限 ${limits.maxPrimitives}（拒绝加工：解码前拦下，避免逐图元过加工链）`
    );
  }
  if (stats.nodes > limits.maxNodes) {
    throw new Error(
      `模型节点数 ${stats.nodes} 超上限 ${limits.maxNodes}（拒绝加工：解码前拦下，避免遍历/重采样拖成硬超时）`
    );
  }
  if (stats.accessorElements > limits.maxAccessorElements) {
    throw new Error(
      `模型 accessor 元素总量 ${stats.accessorElements} 超上限 ${limits.maxAccessorElements}（拒绝加工：解码前拦下，避免 morph/skin 类小块灌爆内存）`
    );
  }
  if (stats.textureBytes > limits.maxTextureBytes) {
    throw new Error(
      `模型纹理解码后总字节 ${stats.textureBytes}（按 RGBA 展开估算）超上限 ${limits.maxTextureBytes}（拒绝加工：解码前拦下，避免纹理展开吃爆内存）`
    );
  }
  if (stats.textureMaxSide > limits.maxTextureSide) {
    throw new Error(
      `模型纹理最大边长 ${stats.textureMaxSide} 超上限 ${limits.maxTextureSide}（拒绝加工：单图纹理尺寸过大，解码前拦下）`
    );
  }
  return stats;
}

/**
 * STL 三角面数估算（二进制 STL：84 字节头 + 每面 50 字节）。
 * ASCII STL 每面约 200+ 字节，用二进制口径估算会**高估**约 4–5 倍 → 方向是保守的
 * （宁可早拒，不把巨件交给播放端）。只用于 skipped 分支的闸门，不读文件内容。
 */
export function estimateStlTriangles(size) {
  const n = Number(size);
  if (!Number.isSafeInteger(n) || n <= 84) return 0;
  return Math.floor((n - 84) / 50);
}

/**
 * 单件硬超时：`promise` 超过 `ms` 未落定 → 抛 TaskTimeoutError。
 *
 * `onTimeout` 给调用方打"已超时"标记（超时后原 Promise 可能还在跑，写产物前必须复查）。
 * 关键细节：给原 Promise 挂一个空 catch，避免它**超时之后才 reject** 时变成
 * unhandledRejection 把整个 worker 进程带走（罚的就是我们想救的那条队列）。
 *
 * ⚠ 边界：只能打断"事件循环还能转"的挂起。加工阶段由 worker/task-runner.mjs
 * 放进独立子进程 + SIGKILL，本函数只负责它之外的网络/租约阶段。
 */
export async function withTimeout(promise, ms, label = "任务", onTimeout = null) {
  const budget = Number(ms);
  if (!Number.isFinite(budget) || budget <= 0) {
    throw new Error(`硬超时配置非法（${ms}），拒绝执行：无法保证单任务有界`);
  }
  let timer = null;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      try {
        if (typeof onTimeout === "function") onTimeout();
      } finally {
        reject(new TaskTimeoutError(`${label}超时（硬超时上限 ${budget}ms，已放弃本次执行）`));
      }
    }, budget);
    if (timer && typeof timer.unref === "function") timer.unref();
  });
  // 原 Promise 输掉竞速后仍可能 reject → 先挂处理，防 unhandledRejection
  if (promise && typeof promise.catch === "function") promise.catch(() => {});
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
