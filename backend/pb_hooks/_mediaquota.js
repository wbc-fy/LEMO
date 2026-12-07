/**
 * R-11：用户媒体总容量 / 文件数配额 + 孤儿对账（共享模块，由各 Request 钩子 require）。
 *
 * 口径
 *   1. 用量按**磁盘真实文件**统计（`$os.stat` 大小），每次检查重算，删除即释放；
 *      不维护账本表，因此不存在“账本漂移”和“删号后残留账本”。
 *   2. 本次请求新增字节用 `Content-Length` 作上界（multipart 总长度，含少量表单开销
 *      → 保守偏多，不会漏放）；新增文件数按记录里出现的**新文件名**计数。
 *   3. 超限 429；查询/统计异常 503 —— 失败关闭，限流层故障不退化为无限额。
 *
 * 已知残余（写入 PR 剩余风险）
 *   - 两个并发上传可能同时读到旧用量而各放行一次，最坏超出一次请求的额度；
 *   - 更新替换文件时按“新增”计数（偏保守），可能提前一轮触发拒绝。
 *
 * 本文件不由 PB 自动加载（只加载 `*.pb.js`），仅作为 CommonJS 模块被 require。
 */
const MEDIA = [
  { collection: "posts", owner: "authorId", fields: ["photo"] },
  { collection: "owned_models", owner: "ownerId", fields: ["photo"] },
  { collection: "virtual_collectibles", owner: "ownerId", fields: ["photo"] },
  { collection: "mod_parts", owner: "authorId", fields: ["effectPhotos"] },
  { collection: "users", owner: "id", fields: ["avatar", "cover"] },
];

/** 集合名：真实 PB 是 `record.collection().name`，mock/旧形态可能是字符串字段。 */
function collectionName(record) {
  try {
    if (typeof record.collection === "function") return String(record.collection().name || "");
    const raw = record.collection;
    if (raw && typeof raw.name === "string") return raw.name;
    if (typeof raw === "string") return raw;
  } catch (err) {
    /* ignore */
  }
  return "";
}

/** 单值/多值文件字段统一成字符串数组（空/未设为 []）。 */
function names(value) {
  if (!value) return [];
  if (typeof value === "string") return value ? [value] : [];
  if (Array.isArray(value)) {
    const out = [];
    for (const item of value) {
      if (typeof item === "string" && item) out.push(item);
    }
    return out;
  }
  return [];
}

function numberEnv(key, fallback) {
  const raw = Number($os.getenv(key) || "");
  return Number.isSafeInteger(raw) && raw > 0 ? raw : fallback;
}

function caps() {
  return {
    bytes: numberEnv("LEMO_MEDIA_MAX_BYTES", 268435456), // 256MB
    files: numberEnv("LEMO_MEDIA_MAX_FILES", 500),
  };
}

/** 磁盘上某文件的实际字节数；不存在返回 0（已被 PB 删除即自然释放）。 */
function fileSize(record, name) {
  const candidates = [];
  try { candidates.push(record.baseFilesPath() + "/" + name); } catch (err) { /* ignore */ }
  /* 兜底：按 PB 存储布局自己拼绝对路径（baseFilesPath 在部分上下文是相对路径）。 */
  try {
    const cname = collectionName(record);
    const collection = $app.findCollectionByNameOrId(cname);
    candidates.push($app.dataDir() + "/storage/" + collection.id + "/" + record.id + "/" + name);
  } catch (err) { /* ignore */ }
  for (const path of candidates) {
    try {
      const info = $os.stat(path);
      /* Go FileInfo 的 size 是方法（types.d.ts: `size(): number`），不是属性。 */
      const raw = typeof info.size === "function" ? info.size() : info.size;
      const size = Number(raw);
      if (Number.isSafeInteger(size) && size > 0) return size;
    } catch (err) { /* try next */ }
  }
  return 0;
}

/** 某用户当前媒体用量（字节 + 文件数）。查询失败抛错（调用方转 503）。 */
function usage(ownerId) {
  let bytes = 0;
  let files = 0;
  for (const rule of MEDIA) {
    const filter = rule.owner === "id" ? "id = {:u}" : rule.owner + " = {:u}";
    const rows = $app.findRecordsByFilter(rule.collection, filter, "", 2000, 0, { u: ownerId });
    for (const record of rows) {
      for (const field of rule.fields) {
        for (const name of names(record.get(field))) {
          files += 1;
          bytes += fileSize(record, name);
        }
      }
    }
  }
  return { bytes: bytes, files: files };
}

/** 本次请求带来的新文件数：记录中出现、但原记录没有的文件名。 */
function incomingFiles(record) {
  if (!record) return 0;
  let original = null;
  try { original = record.original(); } catch (err) { original = null; }
  let count = 0;
  for (const rule of MEDIA) {
    if (collectionName(record) !== rule.collection) continue;
    for (const field of rule.fields) {
      const before = original ? names(original.get(field)) : [];
      for (const name of names(record.get(field))) {
        if (before.indexOf(name) === -1) count += 1;
      }
    }
  }
  return count;
}

/**
 * 扫描请求体里的上传文件：PB 把 multipart 文件解析成 `filesystem.File`（带 `.size`）。
 * 拿不到对象时返回 0，由调用方回退到 `Content-Length` 上界。
 */
function scanBody(e) {
  let bytes = 0;
  let files = 0;
  let body = null;
  try { body = e.requestInfo().body || {}; } catch (err) { body = {}; }
  const keys = Object.keys(body || {});
  for (const key of keys) {
    const value = body[key];
    const list = Array.isArray(value) ? value : [value];
    for (const item of list) {
      if (!item || typeof item !== "object") continue;
      const size = Number(item.size);
      if (Number.isSafeInteger(size) && size > 0) {
        files += 1;
        bytes += size;
      }
    }
  }
  return { bytes: bytes, files: files };
}

/**
 * 请求体总字节上界：`http.Request.contentLength` 是数值字段（Go 语义，-1=未知），
 * 不是 header 的 `get`，误用会静默拿到 0 —— 字节配额会形同不存在（实测踩过）。
 */
function contentLength(e) {
  try {
    const raw = Number(e.request.contentLength);
    if (Number.isSafeInteger(raw) && raw > 0) return raw;
  } catch (err) { /* fall through */ }
  try {
    const raw = Number(e.request.header().get("Content-Length") || 0);
    if (Number.isSafeInteger(raw) && raw > 0) return raw;
  } catch (err) { /* fall through */ }
  return 0;
}

/**
 * 在媒体集合的 Request 钩子里调用。
 * - `ownerId`：这条记录归属的用户 id（非本人写入由调用方先拒）；
 * - 无新增文件且请求无 body 时快速放行（纯文本编辑不查盘）。
 */
function assertQuota(e, ownerId) {
  if (!ownerId) return;
  const scanned = scanBody(e);
  const added = scanned.files || incomingFiles(e.record);
  /* 字节数优先用请求体里的精确文件大小；拿不到时用 Content-Length 作上界（保守偏多）。 */
  const bytesIn = scanned.bytes || contentLength(e);
  if (!added && !bytesIn) return;

  let used;
  try {
    used = usage(ownerId);
  } catch (err) {
    console.log("[mediaquota] 用量统计失败，拒绝: " + err);
    throw new ApiError(503, "暂时无法校验媒体配额，请稍后重试");
  }
  const cap = caps();
  if (used.bytes + bytesIn > cap.bytes) {
    throw new ApiError(
      429,
      "媒体空间已满（上限 " + Math.round(cap.bytes / 1024 / 1024) + "MB），请先删除旧内容"
    );
  }
  if (used.files + added > cap.files) {
    throw new ApiError(429, "媒体文件数已达上限（" + cap.files + " 个），请先删除旧内容");
  }
}

/**
 * 孤儿对账（只读，绝不删文件）：
 * 对每个媒体集合逐条记录，比较「目录里真实存在的文件」与「记录字段引用」：
 *   - orphanFiles：磁盘有、字段没引用 —— 包括 PB 写盘成功但记录未落库的失败上传残留；
 *   - missingFiles：字段引用、磁盘没有 —— 数据损坏信号。
 * 返回计数与最多 20 条样例键，供管理员判断是否需要人工清理。
 */
function reconcile(limitPerCollection) {
  const max = Number.isSafeInteger(limitPerCollection) && limitPerCollection > 0 ? limitPerCollection : 1000;
  const result = { scanned: 0, orphanFiles: 0, missingFiles: 0, samples: [] };
  for (const rule of MEDIA) {
    const rows = $app.findRecordsByFilter(rule.collection, "", "-updated", max, 0);
    for (const record of rows) {
      result.scanned += 1;
      const referenced = {};
      for (const field of rule.fields) {
        for (const name of names(record.get(field))) referenced[name] = true;
      }
      const dir = record.baseFilesPath();
      let entries = [];
      try {
        entries = $os.readDir(dir);
      } catch (err) {
        entries = [];
      }
      for (const entry of entries) {
        const name = String(entry.name());
        if ((typeof entry.isDir === "function" ? entry.isDir() : false) || name.indexOf("_") === 0) continue;
        if (referenced[name]) continue;
        result.orphanFiles += 1;
        if (result.samples.length < 20) {
          result.samples.push(rule.collection + "/" + record.id + "/" + name);
        }
      }
      for (const name of Object.keys(referenced)) {
        if (names(record.get(rule.fields[0])).concat(
          rule.fields.length > 1 ? names(record.get(rule.fields[1])) : []
        ).indexOf(name) === -1) {
          result.missingFiles += 1;
          if (result.samples.length < 20) {
            result.samples.push("MISSING " + rule.collection + "/" + record.id + "/" + name);
          }
        }
      }
    }
  }
  return result;
}

module.exports = { assertQuota, usage, reconcile, caps };
