// 媒体归属规则、磁盘读取和实时用量，写入与离线对账共用。
const MEDIA = [
  { collection: "posts", owner: "authorId", fields: ["photo"] },
  { collection: "owned_albums", owner: "ownerId", fields: ["photo"] },
  { collection: "owned_models", owner: "ownerId", fields: ["photo"] },
  { collection: "virtual_collectibles", owner: "ownerId", fields: ["photo"] },
  { collection: "mod_parts", owner: "authorId", fields: ["effectPhotos"] },
  { collection: "users", owner: "id", fields: ["avatar", "cover","pending_avatar","pending_cover"] },
];

/** 崩溃残留预留的清理阈值（毫秒）。 */
const STALE_RESERVE_MS = 10 * 60 * 1000;
/** 分页防御上限，避免死循环。 */
const MAX_PAGE_OFFSET = 200000;

/* ---------- 基础小工具 ---------- */

function numberEnv(key, fallback) {
  const raw = Number($os.getenv(key) || "");
  return Number.isSafeInteger(raw) && raw > 0 ? raw : fallback;
}

function caps() {
  return {
    bytes: numberEnv("LEMO_MEDIA_MAX_BYTES", 2147483648), // 2 GiB
    files: numberEnv("LEMO_MEDIA_MAX_FILES", Number.MAX_SAFE_INTEGER),
    /* R-11：无图片内容的业务行数总量配额。按 ownerId/authorId 统计 posts、
       owned_models、virtual_collectibles、mod_parts 的行数；附件列由 media_usage
       账本另外限制。环境变量可单独覆盖，0/非法值回落默认 2000。 */
    rows: numberEnv("LEMO_MEDIA_MAX_ROWS", 2000),
  };
}

/** 业务行数配额的集合与归属列（与 MEDIA 的 owner 对齐，避免第二套口径）。 */
const ROW_QUOTAS = MEDIA
  /* users 是身份表不是内容行：每个账号恒有 1 行，计入会让配额基线整体偏移 1。
     媒体字节/文件数仍按 users 的头像/封面计入账本。 */
  .filter((rule) => rule.collection !== "users" && rule.collection !== "owned_albums")
  .map((rule) => ({ collection: rule.collection, owner: rule.owner }));

/** 当前 owner 在四张业务表里的总行数；分页读取，禁止一次性全量截断。 */
function countRows(app, ownerId) {
  if (!ownerId || !app) return 0;
  let total = 0;
  for (const rule of ROW_QUOTAS) {
    let offset = 0;
    for (;;) {
      const rows = app.findRecordsByFilter(
        rule.collection,
        rule.owner + " = {:owner}",
        "",
        pageSize(),
        offset,
        { owner: ownerId }
      );
      total += rows.length;
      if (rows.length < pageSize()) break;
      offset += pageSize();
      if (offset > MAX_PAGE_OFFSET) break;
    }
  }
  return total;
}

/** 每页取回行数。测试可调到 5 验证跨页累加（生产默认 200）。 */
function pageSize() {
  return numberEnv("LEMO_MEDIA_PAGE_SIZE", 200);
}

/** PB 定长 UTC 时间串（与 SQLite strftime('%Y-%m-%d %H:%M:%fZ','now') 同形）。 */
function stamp(ms) {
  return new Date(ms).toISOString().replace("T", " ");
}

function collectionNameOf(record) {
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

function ruleOf(name) {
  for (const rule of MEDIA) {
    if (rule.collection === name) return rule;
  }
  return null;
}

/** 记录文件字段值 → 文件名数组。⚠️ PB 落库后 file 字段是**字符串数组**（getString 恒空）。 */
function stringList(value) {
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

/**
 * 请求体里的上传文件对象（PB 解析 multipart 后是 `filesystem.File`：reader/name/size）。
 * 只有带 size 或 name 的对象才算上传；返回精确字节数 + 无法确知大小的个数。
 */
function uploadsOf(value) {
  const out = { count: 0, bytes: 0, unknown: 0 };
  if (!value) return out;
  const list = Array.isArray(value) ? value : [value];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const looksFile = typeof item.size !== "undefined" || typeof item.reader !== "undefined" ||
      typeof item.name === "string";
    if (!looksFile) continue;
    out.count += 1;
    const size = Number(item.size);
    if (Number.isSafeInteger(size) && size >= 0) out.bytes += size;
    else out.unknown += 1;
  }
  return out;
}

/* ---------- 存储路径 / 目录列举（不依赖错误文本的「不存在」判定） ---------- */

/**
 * 记录目录（相对 storage 根，形如 `<collectionId>/<recordId>`）。
 * PB 实测：`record.baseFilesPath()` 是相对路径；create 期 recordId 为空串。
 */
function storageDirOf(record) {
  let base = "";
  try {
    base = String(record.baseFilesPath() || "");
  } catch (err) {
    base = "";
  }
  base = base.replace(/\\/g, "/").replace(/\/+$/, "");
  if (base && base.indexOf("/") !== -1) return base;
  let colId = "";
  try {
    colId = String($app.findCollectionByNameOrId(collectionNameOf(record)).id || "");
  } catch (err) {
    colId = "";
  }
  if (!colId || !record.id) return base;
  return colId + "/" + String(record.id);
}

function makeCtx() {
  return { listings: {} };
}

function parentOf(relDir) {
  if (!relDir) return null;
  const idx = relDir.lastIndexOf("/");
  return idx === -1 ? "" : relDir.substring(0, idx);
}

/**
 * 列出 storage 内某目录（缓存在 ctx 上）。
 * 返回目录项数组；目录不存在返回 null；**读失败但父目录里确实有它 = 磁盘异常（上抛）**。
 * 这样「不存在 vs 异常」不依赖 Windows/Go 本地化的错误文本。
 */
function listingOf(ctx, relDir) {
  const key = relDir || "";
  if (Object.prototype.hasOwnProperty.call(ctx.listings, key)) return ctx.listings[key];
  const abs = $app.dataDir() + "/storage" + (key ? "/" + key : "");
  let result = null;
  try {
    const entries = $os.readDir(abs) || [];
    result = [];
    for (const entry of entries) {
      result.push({
        name: String(entry.name()),
        isDir: typeof entry.isDir === "function" ? !!entry.isDir() : false,
      });
    }
  } catch (err) {
    const parent = parentOf(key);
    if (parent === null) throw err; // storage 根都读不了 = 磁盘异常，失败关闭
    const parentList = listingOf(ctx, parent);
    if (parentList === null) {
      result = null; // 上层目录就不存在
    } else {
      const seg = key.substring(key.lastIndexOf("/") + 1);
      let present = false;
      for (const item of parentList) {
        if (item.name === seg) {
          present = true;
          break;
        }
      }
      if (present) throw err; // 目录项在父目录里但读不了 = 权限/IO 异常
      result = null;
    }
  }
  ctx.listings[key] = result;
  return result;
}

/** 单文件真实字节数：不存在 = 0；存在但 stat 失败 = 上抛（磁盘异常，fail closed）。 */
function fileSizeOf(ctx, record, name) {
  const relDir = storageDirOf(record);
  const relKey = relDir ? relDir + "/" + name : name;
  const abs = $app.dataDir() + "/storage/" + relKey;
  try {
    const info = $os.stat(abs);
    if (typeof info.isDir === "function" && info.isDir()) {
      throw new Error("媒体路径指向目录: " + relKey);
    }
    const raw = typeof info.size === "function" ? info.size() : info.size;
    const size = Number(raw);
    if (!Number.isSafeInteger(size) || size < 0) throw new Error("无法读取文件大小: " + relKey);
    return size;
  } catch (err) {
    const entries = listingOf(ctx, relDir);
    if (entries === null) return 0; // 记录目录都不存在 = 文件不存在
    let found = false;
    for (const item of entries) {
      if (!item.isDir && item.name === name) {
        found = true;
        break;
      }
    }
    if (!found) return 0; // 目录里没有这个文件 = 已不存在（删除即释放）
    throw err; // 文件在但 stat 失败 = 磁盘/权限异常
  }
}

/* ---------- 分页查询 ---------- */

/**
 * 按 `LEMO_MEDIA_PAGE_SIZE` 逐页取，直到取回行数 < 页大小；**禁止一次性 limit=2000 截断**。
 * maxRows > 0 时最多取 maxRows 行（对账的 limitPerCollection）。
 */
function fetchRowsPaged(collection, filter, params, maxRows) {
  const limit = pageSize();
  const out = [];
  let offset = 0;
  for (;;) {
    const page = $app.findRecordsByFilter(collection, filter || "", "", limit, offset, params || {});
    if (!page || page.length === 0) break;
    for (const row of page) {
      if (row) out.push(row);
    }
    offset += page.length;
    if (page.length < limit) break;
    if (maxRows > 0 && out.length >= maxRows) break;
    if (offset > MAX_PAGE_OFFSET) throw new Error("媒体用量分页超出上限: " + collection);
  }
  if (maxRows > 0 && out.length > maxRows) out.length = maxRows;
  return out;
}

/* ---------- 用量统计（真实磁盘） ---------- */

function usageOfOwner(ctx, ownerId) {
  let bytes = 0;
  let files = 0;
  for (const rule of MEDIA) {
    const filter = rule.owner === "id" ? "id = {:u}" : rule.owner + " = {:u}";
    const rows = fetchRowsPaged(rule.collection, filter, { u: ownerId }, 0);
    for (const record of rows) {
      for (const field of rule.fields) {
        for (const name of stringList(record.get(field))) {
          files += 1;
          bytes += fileSizeOf(ctx, record, name);
        }
      }
    }
  }
  return { bytes: bytes, files: files };
}

/** 某用户当前媒体用量（磁盘真实值）。统计异常上抛（调用方转 503）。 */
function usage(ownerId) {
  return usageOfOwner(makeCtx(), ownerId);
}


module.exports = { MEDIA, STALE_RESERVE_MS, caps, countRows, stamp, collectionNameOf, ruleOf, stringList, uploadsOf, makeCtx, listingOf, fileSizeOf, fetchRowsPaged, usageOfOwner, usage };
