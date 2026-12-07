/**
 * Worker 单件加工硬上限（R-16，2026-12-07）
 *
 * 为什么单独成模块：加工主循环（index.mjs）负责队列与租约，这里只回答两个问题——
 *   ① 这件模型**值不值得解码**（字节数 / 三角面数 / 网格数）；
 *   ② 一件任务最多能占多久（硬超时工具）。
 * 放在一起是为了让"闸门"能被离线负向测试直接打（tests/worker/task-hardening.test.ts），
 * 不必拖进 gltf-transform 与真件。
 *
 * 三条上限的意义（默认值来自实测，不是拍的）：
 *   - LEMO_WORKER_MAX_GLB_BYTES：与 src/lib/config.ts 的 modGlbConfig.maxBytes 同值 32MB。
 *     worker 常驻 68MB、工作集 ≈ 10.7× 输入，32MB → ~410MB，给容器 mem_limit 512MB 留余量。
 *   - LEMO_WORKER_MAX_TRIANGLES：32MB 只约束**压缩后**体积；draco 可以把几千万三角面塞进
 *     5MB，解码后是 OOM / 硬超时。3,000,000 面 ≈ 实测大件（10.5 万面）的 28 倍，
 *     正常设计件够用，异常件在**解码前**拒绝。
 *   - LEMO_WORKER_MAX_MESHES：网格数不直接吃内存，但每个 mesh 都要过 weld/dedup/prune，
 *     天文数字的网格同样能把一件任务拖成分钟级。20,000 是 sanity cap，不是业务配额。
 *
 * 解析纪律：只读 GLB 头部 + JSON chunk（O(1) 额外内存），**不解码 BIN、不实例化 Draco**。
 * 任何读不懂的输入（magic 不符、声明长度对不上、accessor 越界）一律 fail closed：
 * 拒绝加工并写明确错误，绝不把未知件交给解码器赌它不 OOM。
 *
 * 硬超时的边界（必须诚实写下来）：Promise.race 只能打断"事件循环还能转"的挂起
 * （半开 TCP、wasm 死等、第三方 API 不返回）。**纯同步死循环打断不了**——那种件靠
 * 三条复杂度上限在解码前拦住，进程被 mem_limit 杀掉属于最后一道容器护栏。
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

const GLB_MAGIC = 0x46546c67; // "glTF"（小端 u32）
const CHUNK_JSON = 0x4e4f534a; // "JSON"（小端 u32）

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
 * 从环境变量解析三条复杂度上限 + 单件硬超时（index.mjs 的 mainLoop/boot 共用）。
 * @param {Record<string, string | undefined>} [env]
 */
export function resolveWorkerLimits(env = process.env) {
  return {
    taskTimeoutMs: readPositiveInt(env.LEMO_WORKER_TASK_TIMEOUT_MS, DEFAULT_TASK_TIMEOUT_MS, "LEMO_WORKER_TASK_TIMEOUT_MS"),
    maxGlbBytes: readPositiveInt(env.LEMO_WORKER_MAX_GLB_BYTES, DEFAULT_MAX_GLB_BYTES, "LEMO_WORKER_MAX_GLB_BYTES"),
    maxTriangles: readPositiveInt(env.LEMO_WORKER_MAX_TRIANGLES, DEFAULT_MAX_TRIANGLES, "LEMO_WORKER_MAX_TRIANGLES"),
    maxMeshes: readPositiveInt(env.LEMO_WORKER_MAX_MESHES, DEFAULT_MAX_MESHES, "LEMO_WORKER_MAX_MESHES"),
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

/**
 * 只读解析 GLB 并统计复杂度。返回值：
 *   { inBytes, triangles, meshes, primitives, nodes }
 * 三角面口径：TRIANGLES（mode=4，缺省即 4）按 count/3；TRIANGLE_STRIP（5）/
 *   TRIANGLE_FAN（6）按 count 计**保守上界**（不按精确公式少算，防止用条带绕过面数闸门）；
 *   POINTS/LINES（0–3）不产生三角面，跳过。有 indices 用 indices.count，否则用 POSITION.count。
 */
export function inspectGlb(input) {
  let bytes = input;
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
      const mode = prim.mode === undefined ? 4 : prim.mode;
      // POINTS(0)/LINES(1)/LINE_LOOP(2)/LINE_STRIP(3) 不产生三角面
      if (mode === 0 || mode === 1 || mode === 2 || mode === 3) continue;
      let count;
      if (prim.indices !== undefined && prim.indices !== null) {
        count = accessorCount(accessors, prim.indices, `meshes[${mi}].primitives[${pi}].indices`);
      } else {
        const position = prim.attributes && typeof prim.attributes === "object" ? prim.attributes.POSITION : undefined;
        count = accessorCount(accessors, position, `meshes[${mi}].primitives[${pi}].POSITION`);
      }
      // 条带/扇形按 count 保守上界计，防止"每 3 个索引算一面"的精确公式被用来绕过闸门
      triangles += mode === 4 ? Math.floor(count / 3) : count;
    }
  }

  return {
    inBytes: bytes.byteLength,
    triangles,
    meshes: meshes.length,
    primitives,
    nodes: nodes.length,
  };
}

/** 三条上限逐条断言（超了立刻抛，错误文案要能直接进 upload_jobs.error 给运营看）。 */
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
  return stats;
}

/**
 * 单件硬超时：`promise` 超过 `ms` 未落定 → 抛 TaskTimeoutError。
 *
 * `onTimeout` 给调用方打"已超时"标记（超时后原 Promise 可能还在跑，写产物前必须复查）。
 * 关键细节：给原 Promise 挂一个空 catch，避免它**超时之后才 reject** 时变成
 * unhandledRejection 把整个 worker 进程带走（罚的就是我们想救的那条队列）。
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
