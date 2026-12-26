/**
 * R-11 复审：用户媒体总容量 / 文件数配额 + 账本（预留·结算·释放·恢复）+ 孤儿对账。
 *
 * 本文件不由 PB 自动加载（只加载 `*.pb.js`），仅作为 CommonJS 模块被 require。
 *
 * ## 为什么改成「账本 + 原子预留」
 * 旧实现每次上传都全量扫盘统计（O(记录数) 次 stat），且「先读用量再放行」在并发下会
 * 双放行。现在：
 *   - `media_usage` 集合是权威账本（ownerId 唯一索引，bytes/files/reservedBytes/reservedFiles）；
 *   - 配额判定 = **一条原子 UPSERT**：只有 `bytes + reservedBytes + 本次新增 <= 上限`
 *     时才会真的加预留（SQLite 单写者语义 + 条件 WHERE + rowsAffected 判定），
 *     不存在 JS 层「先读再写」的丢更新窗口；
 *   - 记录落库后按**磁盘真实文件大小**结算（多文件截断、换图替换都以真实落盘为准）。
 *
 * ## 四条路径
 *   ① 预留（begin/reserve）：媒体 create/update 在放行前调用；超额 429，账本读失败 503。
 *   ② 结算（settle）：`e.next()` 成功后，按落库记录的真实文件名逐个 stat 求增量，
 *      写回 bytes/files 并释放本次预留。结算失败只记日志（主写入已成功，不能反悔），
 *      等待 cron 重算纠偏。
 *   ③ 释放（release）：`e.next()` 抛错（被后续校验/核心写入拒绝）时释放本次预留，
 *      绝不把失败请求的额度永久占掉。
 *   ④ 恢复（recalc cron）：每 10 分钟按磁盘真实文件全量重算 bytes/files，
 *      并清理 updated 早于 10 分钟、仍残留 reserved* 的崩溃预留（清前记日志）。
 *
 * ## 最坏超额上限
 *   - 并发：预留条件保证 `bytes + reserved* + 本次新增 <= 上限`，在账本准确时**不允许**
 *     超出配额；单个请求的最大新增量 = 一次请求的上传总量（受 maxSize/maxSelect 约束）。
 *   - 换图替换按「净增量」预留，乐观但账本每次结算都按真实文件回写；
 *   - 崩溃/结算失败：账本最多**少记**该请求的实际落盘量，直到 cron 重算纠偏（≤10 分钟）——
 *     即最坏窗口内该用户可多用「一次崩溃请求的落盘量」，不会把所有用户额度清零。
 *   - 删除走 DeleteRequest 钩子按真实大小冲减；`e.app.delete()` 直删（cron/运维脚本）
 *     绕开钩子 → 由 cron 重算兜住。
 *
 * 口径：文件不存在（stat 报不存在 / 目录里没有该文件）= 0 字节，正常；
 *   其它磁盘/权限/IO 异常一律上抛，由调用方转 503 —— 失败关闭，不把故障当 0。
 */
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

/** 全量按 owner 聚合（cron 重算用）。 */
function scanByOwner(ctx) {
  const byOwner = {};
  for (const rule of MEDIA) {
    const rows = fetchRowsPaged(rule.collection, "", {}, 0);
    for (const record of rows) {
      let owner = "";
      try {
        owner = String(record.getString(rule.owner) || "");
      } catch (err) {
        owner = "";
      }
      if (!owner) continue; // 无主行不记入任何人账本（对账仍会扫到）
      for (const field of rule.fields) {
        for (const name of stringList(record.get(field))) {
          if (!byOwner[owner]) byOwner[owner] = { bytes: 0, files: 0 };
          byOwner[owner].files += 1;
          byOwner[owner].bytes += fileSizeOf(ctx, record, name);
        }
      }
    }
  }
  return byOwner;
}

/* ---------- 对账（只读） ---------- */

function pushSample(result, key) {
  if (result.samples.length < 20) result.samples.push(key);
}

/**
 * 「查无该记录」判定（**只认可确定的形状**，其余一律不当成不存在）。
 * 真 PB 0.40.5 实测：`findRecordById` 查无 → `GoError: sql: no rows in result set`
 * （err 无 status，name="GoError"）；ApiError/NotFoundError 的 404 也按不存在处理。
 * 任何其它异常（权限/IO/数据库损坏）= 无法区分 → 调用方 fail-safe（宁可不报）。
 */
function isMissingRecordError(err) {
  if (!err) return false;
  let status = 0;
  try {
    status = Number(err.status || 0);
  } catch (e) {
    status = 0;
  }
  if (status === 404) return true;
  const text = String(err);
  return text.indexOf("no rows in result set") !== -1 ||
    text.indexOf("Record not found") !== -1;
}

/**
 * 真实确认某记录 id 在数据库里是否存在：
 *   { exists: true }                     = 记录存在（正常但本次没被扫到，绝不是孤儿）；
 *   { confirmed: true, exists: false }   = **确实查不到**（可判孤儿）；
 *   { confirmed: false }                 = 查询异常且无法区分「不存在 / 数据库异常」→ 不得判孤儿。
 */
function recordExistence(collection, id) {
  try {
    $app.findRecordById(collection, id);
    return { exists: true, confirmed: true };
  } catch (err) {
    if (isMissingRecordError(err)) return { exists: false, confirmed: true };
    return { exists: false, confirmed: false, error: String(err) };
  }
}

/**
 * 孤儿对账（只读，绝不删文件）：
 *   - missingFiles：字段引用、磁盘没有 —— **真实存在性检查**（旧版拿引用列表自比较，恒 0）；
 *   - orphanFiles：磁盘有、字段没引用 —— 含失败的半截上传、记录已删但目录残留、`thumbs_*` 之外
 *     的杂项文件；`.attrs` 与缩略图目录是 PB 派生文件，不计入。
 *   - orphanRecordDirs：扫描 `known` 之外、经 `findRecordById` **确认记录不存在**的目录数；
 *   - unconfirmedDirs：扫描 `known` 之外、查库异常且无法判定存在性的目录数（Fail-safe：不报孤儿）。
 *
 * ⚠️ `known` 只用于「已扫到的记录已在逐记录比对里处理过」的快速跳过，**不用于孤儿判决**：
 * 集合记录数超过 scanLimit 时，未扫到的正常记录目录必须逐目录查库确认，否则会被整目录误报。
 */
function reconcile(limitPerCollection) {
  const max = Number.isSafeInteger(limitPerCollection) && limitPerCollection > 0
    ? limitPerCollection
    : 1000;
  const ctx = makeCtx();
  const result = {
    scanned: 0,
    orphanFiles: 0,
    missingFiles: 0,
    orphanRecordDirs: 0,
    unconfirmedDirs: 0,
    scanLimit: max,
    samples: [],
  };
  for (const rule of MEDIA) {
    let colId = "";
    try {
      colId = String($app.findCollectionByNameOrId(rule.collection).id || "");
    } catch (err) {
      continue; // 集合不存在（裁剪部署）→ 跳过
    }
    const rows = fetchRowsPaged(rule.collection, "", {}, max);
    const known = {};
    for (const record of rows) {
      result.scanned += 1;
      known[record.id] = true;
      const referenced = [];
      for (const field of rule.fields) {
        for (const name of stringList(record.get(field))) {
          if (referenced.indexOf(name) === -1) referenced.push(name);
        }
      }
      const entries = listingOf(ctx, colId + "/" + record.id) || [];
      const onDisk = [];
      for (const item of entries) {
        if (item.isDir) continue;
        if (item.name.slice(-6) === ".attrs") continue;
        onDisk.push(item.name);
      }
      for (const name of referenced) {
        if (onDisk.indexOf(name) === -1) {
          result.missingFiles += 1;
          pushSample(result, "MISSING " + rule.collection + "/" + record.id + "/" + name);
        }
      }
      for (const name of onDisk) {
        if (referenced.indexOf(name) === -1) {
          result.orphanFiles += 1;
          pushSample(result, rule.collection + "/" + record.id + "/" + name);
        }
      }
    }
    /* storage 里存在、但本次没被扫到的记录目录（scanLimit 截断 / 记录已删）：
       判决孤儿前必须真实确认数据库里没有该记录。 */
    const colEntries = listingOf(ctx, colId) || [];
    for (const item of colEntries) {
      if (!item.isDir || known[item.name]) continue;
      const existence = recordExistence(rule.collection, item.name);
      if (!existence.confirmed) {
        /* 查不清就不报：宁可不报孤儿，也不误报正常记录的目录 */
        result.unconfirmedDirs += 1;
        pushSample(result, "UNCONFIRMED " + rule.collection + "/" + item.name);
        continue;
      }
      if (existence.exists) continue; // 正常记录只是没被扫到 → 不是孤儿
      result.orphanRecordDirs += 1;
      const stray = listingOf(ctx, colId + "/" + item.name) || [];
      let counted = 0;
      for (const file of stray) {
        if (file.isDir) continue;
        if (file.name.slice(-6) === ".attrs") continue;
        result.orphanFiles += 1;
        counted += 1;
        pushSample(result, rule.collection + "/" + item.name + "/" + file.name);
      }
      /* 空目录/只剩派生文件的孤儿目录也要在样例里留下可定位的 id */
      if (counted === 0) pushSample(result, rule.collection + "/" + item.name);
    }
  }
  return result;
}

/* ---------- 账本：预留 / 结算 / 释放 ---------- */

function ownerBefore(e, rule) {
  let owner = "";
  try {
    owner = String(e.record.getString(rule.owner) || "");
  } catch (err) {
    owner = "";
  }
  if (!owner) {
    try {
      owner = e.auth && e.auth.id ? String(e.auth.id) : "";
    } catch (err) {
      owner = "";
    }
  }
  return owner;
}

function ownerAfter(e, rule, fallback) {
  let owner = "";
  try {
    owner = String(e.record.getString(rule.owner) || "");
  } catch (err) {
    owner = "";
  }
  if (!owner) {
    try {
      owner = String(e.record.id || "");
    } catch (err) {
      owner = "";
    }
  }
  return owner || fallback || "";
}

function isSuperuser(e) {
  try {
    return !!(e.auth && e.auth.isSuperuser());
  } catch (err) {
    return false; // 判不出身份 → 按普通用户走配额（失败关闭）
  }
}

/** 行存在性（唯一索引读）；异常按「不存在」处理，随后的原子写入会再次暴露故障。 */
function ledgerRow(ownerId) {
  try {
    return $app.findFirstRecordByFilter("media_usage", "ownerId = {:o}", { o: ownerId });
  } catch (err) {
    return null;
  }
}

/**
 * 原子预留：**一条 INSERT ... SELECT ... ON CONFLICT DO UPDATE ... WHERE**。
 * rowsAffected=1 = 预留成功；0 = 会超额（或 insert 分支条件不满足）。
 */
function reserve(ownerId, addBytes, addFiles) {
  const cap = caps();
  if (!ledgerRow(ownerId)) {
    /* 首次出现该 owner：先用磁盘真实用量播种基线（INSERT OR IGNORE 幂等，不覆盖别人写的行）。
       这一步只在「该 owner 还没有账本行」时发生，之后每次判定都走下面那条原子语句。 */
    const base = usageOfOwner(makeCtx(), ownerId);
    $app.db()
      .newQuery(
        "INSERT OR IGNORE INTO `media_usage` " +
        "(`id`, `ownerId`, `bytes`, `files`, `reservedBytes`, `reservedFiles`, `version`, `created`, `updated`) " +
        "VALUES (substr(lower(hex(randomblob(8))), 1, 15), {:o}, {:b}, {:f}, 0, 0, 0, {:now}, {:now})"
      )
      .bind({ o: ownerId, b: base.bytes, f: base.files, now: stamp(Date.now()) })
      .execute();
  }
  const res = $app.db()
    .newQuery(
      "INSERT INTO `media_usage` " +
      "(`id`, `ownerId`, `bytes`, `files`, `reservedBytes`, `reservedFiles`, `version`, `created`, `updated`) " +
      "SELECT substr(lower(hex(randomblob(8))), 1, 15), {:o}, 0, 0, {:rb}, {:rf}, 0, {:now}, {:now} " +
      // 与直传共用总量，直传草稿和未清理对象同样占用额度。与预留放在同一条写语句。
      "WHERE {:rb} + (SELECT COALESCE(SUM(bytes),0) FROM cabinet_objects WHERE owner={:o} AND target!='purged') <= {:capb} " +
      "AND {:rf} + (SELECT COUNT(*) FROM cabinet_objects WHERE owner={:o} AND target!='purged') <= {:capf} " +
      "ON CONFLICT(`ownerId`) DO UPDATE SET " +
      "`reservedBytes` = COALESCE(`media_usage`.`reservedBytes`, 0) + {:rb}, " +
      "`reservedFiles` = COALESCE(`media_usage`.`reservedFiles`, 0) + {:rf}, " +
      "`version` = COALESCE(`media_usage`.`version`, 0) + 1, " +
      "`updated` = {:now} " +
      "WHERE COALESCE(`media_usage`.`bytes`, 0) + COALESCE(`media_usage`.`reservedBytes`, 0) + {:rb} + (SELECT COALESCE(SUM(bytes),0) FROM cabinet_objects WHERE owner={:o} AND target!='purged') <= {:capb} " +
      "AND COALESCE(`media_usage`.`files`, 0) + COALESCE(`media_usage`.`reservedFiles`, 0) + {:rf} + (SELECT COUNT(*) FROM cabinet_objects WHERE owner={:o} AND target!='purged') <= {:capf}"
    )
    .bind({
      o: ownerId,
      rb: addBytes,
      rf: addFiles,
      capb: cap.bytes,
      capf: cap.files,
      now: stamp(Date.now()),
    })
    .execute();
  if (res.rowsAffected() === 1) {
    return { accepted: true, ownerId: ownerId, bytes: addBytes, files: addFiles, reason: "" };
  }
  let reason = "files";
  const row = ledgerRow(ownerId);
  if (row) {
    let usedBytes = 0;
    let usedFiles = 0;
    let resBytes = 0;
    let resFiles = 0;
    try {
      usedBytes = row.getInt("bytes") || 0;
      usedFiles = row.getInt("files") || 0;
      resBytes = row.getInt("reservedBytes") || 0;
      resFiles = row.getInt("reservedFiles") || 0;
    } catch (err) {
      usedBytes = 0;
    }
    if (usedBytes + resBytes + addBytes > cap.bytes) reason = "bytes";
    else if (usedFiles + resFiles + addFiles > cap.files) reason = "files";
  }
  return { accepted: false, ownerId: ownerId, bytes: addBytes, files: addFiles, reason: reason };
}

function release(handle) {
  if (!handle) return;
  $app.db()
    .newQuery(
      "UPDATE `media_usage` SET " +
      "`reservedBytes` = MAX(0, COALESCE(`reservedBytes`, 0) - {:rb}), " +
      "`reservedFiles` = MAX(0, COALESCE(`reservedFiles`, 0) - {:rf}), " +
      "`version` = COALESCE(`version`, 0) + 1, " +
      "`updated` = {:now} WHERE `ownerId` = {:o}"
    )
    .bind({ o: handle.ownerId, rb: handle.bytes, rf: handle.files, now: stamp(Date.now()) })
    .execute();
}

/**
 * 结算：按落库后的**真实文件**求增量写回账本，并释放本次预留。
 * `deltaBytes/deltaFiles` 已由调用方按磁盘真实大小算好。
 * 版本号与字节/文件数在同一条 SQL 内自增（禁止读-改-写两次）。
 */
function settle(ownerId, deltaBytes, deltaFiles, handle) {
  const rb = handle ? handle.bytes : 0;
  const rf = handle ? handle.files : 0;
  $app.db()
    .newQuery(
      "INSERT INTO `media_usage` " +
      "(`id`, `ownerId`, `bytes`, `files`, `reservedBytes`, `reservedFiles`, `version`, `created`, `updated`) " +
      "SELECT substr(lower(hex(randomblob(8))), 1, 15), {:o}, MAX(0, {:db}), MAX(0, {:df}), 0, 0, 0, {:now}, {:now} " +
      "ON CONFLICT(`ownerId`) DO UPDATE SET " +
      "`bytes` = COALESCE(`media_usage`.`bytes`, 0) + {:db}, " +
      "`files` = COALESCE(`media_usage`.`files`, 0) + {:df}, " +
      "`reservedBytes` = MAX(0, COALESCE(`media_usage`.`reservedBytes`, 0) - {:rb}), " +
      "`reservedFiles` = MAX(0, COALESCE(`media_usage`.`reservedFiles`, 0) - {:rf}), " +
      "`version` = COALESCE(`media_usage`.`version`, 0) + 1, " +
      "`updated` = {:now}"
    )
    .bind({
      o: ownerId,
      db: deltaBytes,
      df: deltaFiles,
      rb: rb,
      rf: rf,
      now: stamp(Date.now()),
    })
    .execute();
}

/* ---------- 请求规划（请求体 + 原记录 → 预留量/结算量） ---------- */

function requestInfoOf(e) {
  try {
    return e.requestInfo() || {};
  } catch (err) {
    return {};
  }
}

/** 请求头里的 Content-Length（PB 实测：RecordRequestEvent 没有 e.request，
    只能从 requestInfo().headers 读，键为小写下划线 `content_length`）。 */
function contentLengthOf(e) {
  try {
    const headers = requestInfoOf(e).headers || {};
    const raw = Number(headers["content_length"] || headers["Content-Length"] || 0);
    if (Number.isSafeInteger(raw) && raw > 0) return raw;
  } catch (err) {
    /* ignore */
  }
  return 0;
}

/**
 * 构造本次请求的媒体变更计划（**放行前**执行）：
 *   addBytes/addFiles：保守的净增量上界（用于原子预留）；
 *   oldNames/oldBytes：受影响字段的原文件（结算时冲减）；
 *   affected：本次请求真正上传/清空过的字段；
 *   unknownBytes：带了新文件却拿不到任何大小信息（无文件对象 size、也无 Content-Length）。
 */
function buildPlan(e, mode, rule) {
  const record = e.record;
  const info = requestInfoOf(e);
  const body = info.body || {};
  let original = null;
  if (mode === "update") {
    try {
      original = record.original();
    } catch (err) {
      original = null;
    }
  }
  const plan = {
    affected: {},
    oldNames: {},
    oldBytes: {},
    /* 请求阶段可用的新文件字节（File.size）；为 0 时由 Content-Length 兜底 */
    newBytes: 0,
    newFiles: 0,
    unknownFiles: 0,
  };
  for (const field of rule.fields) {
    const staging=rule.collection==="users"&&record.getString("reviewKey")&&typeof record.getUnsavedFiles==="function"
    const uploads = uploadsOf(staging?record.getUnsavedFiles(field):rule.collection === "owned_albums" ? record.getUploadedFiles(field) : body[field]);
    const markedDelete = Object.prototype.hasOwnProperty.call(body, field + "-");
    const cleared = Object.prototype.hasOwnProperty.call(body, field) &&
      (body[field] === null || body[field] === "");
    const albumRemoval = rule.collection === "owned_albums" && original && Array.isArray(body.photoOrder) &&
      body.photoOrder.length < original.getStringSlice(field).length;
    const touched = uploads.count > 0 || markedDelete || cleared || albumRemoval;
    /* 原值**无论字段是否被本次请求触碰都要读**：未触碰字段的库内文件名是"合法旧值"，
       不能算成"无法确知大小的新文件"（否则任何 JSON PATCH 都会被误判 503）。 */
    let oldNames = [];
    if (mode === "update" && original) {
      try {
        oldNames = stringList(original.get(field));
      } catch (err) {
        oldNames = [];
      }
    }
    plan.oldNames[field] = oldNames;
    if (touched) {
      plan.affected[field] = true;
      plan.newBytes += uploads.bytes;
      plan.newFiles += uploads.count;
      plan.unknownFiles += uploads.unknown;
    }
  }
  /* 带了新文件却没有任何大小来源（文件对象没有 size、也没有 Content-Length）：
     这类请求一律拒绝（fail closed），绝不当 0 字节放行。 */
  if (mode !== "delete") {
    const cl = contentLengthOf(e);
    plan.contentLength = cl;
    if ((plan.unknownFiles > 0 || (plan.newFiles > 0 && plan.newBytes === 0)) && cl === 0) {
      plan.absoluteUnknown = true;
    }
    if (plan.newFiles === 0 && plan.unknownFiles === 0) {
      /* 记录里出现原值没有的文件名字符串（伪造/直塞文件名）→ 无法确知大小 */
      let suspicious = 0;
      for (const field of rule.fields) {
        let nowNames = [];
        try {
          nowNames = stringList(record.get(field));
        } catch (err) {
          nowNames = [];
        }
        const before = plan.oldNames[field] || [];
        for (const name of nowNames) {
          if (before.indexOf(name) === -1) suspicious += 1;
        }
      }
      if (suspicious > 0) plan.suspiciousFiles = suspicious;
    }
  }
  return plan;
}

/** 结算增量：落库后按真实文件名 stat（真实大小，天然覆盖 maxSelect 截断/换图）。 */
function settleDelta(e, mode, rule, plan, ctx) {
  const record = e.record;
  let deltaBytes = 0;
  let deltaFiles = 0;
  for (const field of rule.fields) {
    if (mode === "create" || plan.affected[field]) {
      let namesNow = [];
      try {
        namesNow = stringList(record.get(field));
      } catch (err) {
        namesNow = [];
      }
      for (const name of namesNow) {
        deltaBytes += fileSizeOf(ctx, record, name);
      }
      deltaFiles += namesNow.length;
      if (mode === "update") {
        deltaFiles -= (plan.oldNames[field] || []).length;
        deltaBytes -= plan.oldBytes[field] || 0;
      }
    }
  }
  return { bytes: deltaBytes, files: deltaFiles };
}

/* ---------- 调用点入口 ---------- */

function quotaError(status, message) {
  return new ApiError(status, message);
}

/**
 * 媒体 create/update 的 Request 钩子入口：**预留 → e.next() → 结算**（失败则释放预留）。
 * 调用位置在既有 handler 的最后一次 e.next() 处（放行前置校验都已跑完，失败不会漏预留）。
 */
function commit(e, mode, write = () => e.next()) {
  const record = e && e.record ? e.record : null;
  const cname = e && e.collection && e.collection.name
    ? String(e.collection.name)
    : collectionNameOf(record);
  const rule = ruleOf(cname);
  if (!rule || !record) {
    write();
    return;
  }

  let plan;
  try {
    plan = buildPlan(e, mode, rule);
  } catch (err) {
    console.log("[mediaquota] 请求规划失败，拒绝: " + err);
    throw quotaError(503, "暂时无法校验媒体配额，请稍后重试");
  }

  const cap = caps();
  /* R-11: no-media business row quota. Count all four owner-scoped collections
     for create; pure-text posts and empty cabinet rows also consume rows.
     Attachment bytes/files remain bounded by the media_usage ledger. */
  if (mode === "create" && !isSuperuser(e) && rule.collection !== "users") {
    const rowOwner = ownerBefore(e, rule);
    if (rowOwner) {
      let rowCount;
      try {
        rowCount = countRows(e.app || $app, rowOwner);
      } catch (err) {
        console.log("[mediaquota] row quota count failed, reject: " + err);
        throw quotaError(503, "暂时无法校验业务行数配额，请稍后重试");
      }
      if (rowCount >= cap.rows) {
        throw quotaError(429, "内容条目已达上限（" + cap.rows + " 条），请先删除旧内容");
      }
    }
  }

  if (plan.newFiles > 0 && !isSuperuser(e) && e.auth && ["owned_albums", "owned_models", "virtual_collectibles"].includes(cname)) {
    require(__hooks + "/_cabinetUploadLimit.js")(e, e.auth.id);
  }

  const hasWork = mode === "create"
    ? (plan.newFiles > 0 || plan.unknownFiles > 0 || !!plan.suspiciousFiles)
    : Object.keys(plan.affected).length > 0 || !!plan.suspiciousFiles;
  if (!hasWork && mode !== "delete") {
    write(); // 纯文本编辑：不碰账本、不查盘
    return;
  }

  /* 未知大小：带新文件却没有任何大小来源 → 失败关闭（宁可拒绝也不放行）。 */
  if (plan.suspiciousFiles || plan.absoluteUnknown) {
    console.log("[mediaquota] 无法确知上传文件大小，拒绝（fail closed）");
    throw quotaError(503, "暂时无法确知上传文件大小，请稍后重试");
  }

  let addBytes = plan.newBytes;
  let addFiles = plan.newFiles;
  if (plan.unknownFiles > 0) {
    /* 部分文件对象缺 size：拿 Content-Length 作上界（multipart 总长，保守偏多）。 */
    addBytes = Math.max(addBytes, plan.contentLength || 0);
  }
  if (mode === "update") {
    /* 换图替换吃掉了旧文件：按净增量预留（否则满额用户的正常换图会被误拒）。 */
    let creditBytes = 0;
    let creditFiles = 0;
    try {
      const ctx = makeCtx();
      for (const field of Object.keys(plan.affected)) {
        let fieldBytes = 0;
        for (const name of plan.oldNames[field] || []) {
          fieldBytes += fileSizeOf(ctx, record, name); // 旧文件真实大小（仅用于预留抵扣）
        }
        plan.oldBytes[field] = fieldBytes;
        creditBytes += fieldBytes;
        creditFiles += (plan.oldNames[field] || []).length;
      }
    } catch (err) {
      console.log("[mediaquota] 旧文件统计失败，拒绝: " + err);
      throw quotaError(503, "暂时无法校验媒体配额，请稍后重试");
    }
    // 图集只追加，旧图没有释放空间；仍保留 oldBytes 供落库后结算增量。
    if (cname !== "owned_albums") {
      addBytes = Math.max(0, addBytes - creditBytes);
      addFiles = Math.max(0, addFiles - creditFiles);
    }
  }

  /* 预留：只有普通用户才做（超管/运营代建不拦，但照常结算入账）。 */
  let handle = null;
  const superuser = isSuperuser(e);
  const ownerBeforeId = ownerBefore(e, rule);
  if (!superuser && ownerBeforeId && (addBytes > 0 || addFiles > 0)) {
    let outcome;
    try {
      outcome = reserve(ownerBeforeId, addBytes, addFiles);
    } catch (err) {
      console.log("[mediaquota] 预留失败，拒绝: " + err);
      throw quotaError(503, "暂时无法校验媒体配额，请稍后重试");
    }
    if (!outcome.accepted) {
      if (outcome.reason === "bytes") {
        throw quotaError(
          429,
          "媒体空间已满（上限 " + Math.round(cap.bytes / 1024 / 1024) + "MB），请先删除旧内容"
        );
      }
      throw quotaError(429, "媒体文件数已达上限（" + cap.files + " 个），请先删除旧内容");
    }
    handle = outcome;
  }

  try {
    write();
  } catch (err) {
    try {
      release(handle);
    } catch (releaseErr) {
      console.log("[mediaquota] 预留释放失败（等待 cron 清理）: " + releaseErr);
    }
    throw err;
  }

  /* 落库成功：按真实文件结算。结算失败不能让用户看到失败（记录已写入）→ 只记日志。 */
  try {
    const ctx = makeCtx();
    const delta = settleDelta(e, mode, rule, plan, ctx);
    const ownerFinal = ownerAfter(e, rule, handle ? handle.ownerId : "");
    if (ownerFinal && (delta.bytes !== 0 || delta.files !== 0)) {
      settle(ownerFinal, delta.bytes, delta.files, handle);
    } else {
      release(handle);
    }
  } catch (err) {
    console.log("[mediaquota] 结算失败（等待 cron 重算纠偏）: " + err);
    try {
      release(handle);
    } catch (releaseErr) {
      console.log("[mediaquota] 结算失败后的预留释放也失败: " + releaseErr);
    }
  }
}
/** 媒体记录删除：放行前按真实大小记账，删除成功后冲减账本（额度立即回收）。 */
function commitDelete(e) {
  const record = e && e.record ? e.record : null;
  const cname = e && e.collection && e.collection.name
    ? String(e.collection.name)
    : collectionNameOf(record);
  const rule = ruleOf(cname);
  if (!rule || !record) {
    e.next();
    return;
  }
  let deltaBytes = 0;
  let deltaFiles = 0;
  try {
    const ctx = makeCtx();
    for (const field of rule.fields) {
      const names = stringList(record.get(field));
      for (const name of names) {
        deltaBytes -= fileSizeOf(ctx, record, name); // 删除前文件还在 → 拿真实大小
      }
      deltaFiles -= names.length;
    }
  } catch (err) {
    console.log("[mediaquota] 删除前统计失败，拒绝: " + err);
    throw quotaError(503, "暂时无法校验媒体配额，请稍后重试");
  }
  try {
    e.next();
  } catch (err) {
    throw err; // 没删成 → 不动账本
  }
  try {
    const owner = ownerAfter(e, rule, "");
    if (owner && (deltaBytes !== 0 || deltaFiles !== 0)) {
      settle(owner, deltaBytes, deltaFiles, null);
    }
  } catch (err) {
    console.log("[mediaquota] 删除结算失败（等待 cron 重算纠偏）: " + err);
  }
}

/* ---------- 崩溃恢复：cron 全量重算 ---------- */

/** 诊断注入：扫描完成后、写回前的延迟（默认 0；只用于测试与排障，最多 30s）。 */
function scanDelayMs() {
  const raw = Number($os.getenv("LEMO_MEDIA_RECALC_SCAN_DELAY_MS") || "");
  if (!Number.isSafeInteger(raw) || raw <= 0) return 0;
  return Math.min(raw, 30000);
}

/**
 * 扫描前读出所有账本行的 ownerId → version 快照（CAS 基线）。
 * 读失败返回 null：**本轮整体放弃写回**（宁可少纠偏一轮，也不能在没有基线时覆盖账本）。
 */
function readLedgerVersions() {
  const versions = {};
  let rows = [];
  try {
    rows = $app.findAllRecords("media_usage") || [];
  } catch (err) {
    console.log("[mediaquota] 账本版本快照读取失败，本轮放弃写回（不覆盖任何行）: " + err);
    return null;
  }
  for (const row of rows) {
    if (!row) continue;
    let owner = "";
    try {
      owner = String(row.getString("ownerId") || "");
    } catch (err) {
      owner = "";
    }
    if (!owner) continue;
    let version = 0;
    try {
      version = Number(row.getInt("version")) || 0;
    } catch (err) {
      version = 0;
    }
    versions[owner] = version;
  }
  return versions;
}

/**
 * 每 10 分钟：
 *   ① 按磁盘真实文件重算每个 owner 的 bytes/files（扫描异常只记日志，不改账本）；
 *   ② 清理 updated 早于 10 分钟仍残留 reserved* 的崩溃预留；
 *   ③ 清理已不存在用户的残留账本行。
 *
 * ## 乐观并发控制（P12 复审，缺陷②）
 * 全量扫描可能耗时可观，扫描期间用户随时可能 reserve/settle/release/delete 结算：
 *   - 扫描**前**先记下每个账本行的 ownerId → version 快照；
 *   - 写回用 `UPDATE ... WHERE ownerId = {:o} AND COALESCE(version,0) = {:v}` 做 CAS，
 *     `rowsAffected=0` = 扫描期间该 owner 被并发改过 → **跳过写入**（skippedOwners++，
 *     下一轮 cron 再算），绝不用旧快照覆盖；
 *   - 扫描到但扫描前账本无行的 owner 用 `INSERT OR IGNORE`（并发已建行则不动）；
 *   - 账本有行但扫描没看到的 owner 同样走版本 CAS 写 0；写成功且用户确已不存在才删行。
 * 边界：CAS 跳过的那一轮，该 owner 的 bytes/files 保持并发写入后的值（可能含少量漂移），
 * 最坏影响是「该 owner 本轮不纠偏」，最长 10 分钟后下一轮收敛；绝不产生账本倒退。
 */
function recalc() {
  /* 扫描前快照：读不到就整轮放弃（见 readLedgerVersions 注释） */
  const versions = readLedgerVersions();
  if (versions === null) {
    return { owners: 0, staleCleared: 0, skippedOwners: 0, aborted: true };
  }

  const ctx = makeCtx();
  const byOwner = scanByOwner(ctx);

  /* 仅测试/排障：把「扫描完成 → 写回」之间的竞态窗口放大到可确定复现 */
  const delayMs = scanDelayMs();
  if (delayMs > 0) {
    console.log("[mediaquota] 账本重算诊断延迟 " + delayMs + "ms（LEMO_MEDIA_RECALC_SCAN_DELAY_MS，仅测试/排障用）");
    sleep(delayMs);
  }

  const now = stamp(Date.now());
  const cutoff = stamp(Date.now() - STALE_RESERVE_MS);
  const owners = Object.keys(byOwner);
  const seen = {};

  let staleCleared = 0;
  try {
    const stale = arrayOf(new DynamicModel({ ownerId: "" }));
    $app.db()
      .newQuery(
        "SELECT `ownerId` FROM `media_usage` WHERE " +
        "(COALESCE(`reservedBytes`, 0) > 0 OR COALESCE(`reservedFiles`, 0) > 0) AND `updated` < {:cut}"
      )
      .bind({ cut: cutoff })
      .all(stale);
    staleCleared = stale.length;
    for (let i = 0; i < stale.length; i += 1) {
      console.log("[mediaquota] 清理崩溃残留预留: owner=" + String(stale[i].ownerId || "") +
        "（updated 早于 " + cutoff + "）");
    }
  } catch (err) {
    console.log("[mediaquota] 预留残留盘点失败: " + err);
    staleCleared = 0;
  }

  let skippedOwners = 0;
  for (const owner of owners) {
    seen[owner] = true;
    const base = Object.prototype.hasOwnProperty.call(versions, owner) ? versions[owner] : null;
    const outcome = writeOwnerUsage(owner, byOwner[owner], cutoff, now, base);
    if (outcome.skipped) {
      skippedOwners += 1;
      console.log("[mediaquota] 账本重算跳过（扫描期间被并发修改）: owner=" + owner +
        " 快照version=" + (base === null ? "无行" : base));
    }
  }

  /* 账本有行但扫描没看到：同样走版本 CAS 写 0；用户确已不存在才删账本行 */
  for (const owner of Object.keys(versions)) {
    if (seen[owner]) continue;
    seen[owner] = true;
    const base = versions[owner];
    const outcome = writeOwnerUsage(owner, { bytes: 0, files: 0 }, cutoff, now, base);
    if (outcome.skipped) {
      skippedOwners += 1;
      console.log("[mediaquota] 账本重算跳过（扫描期间被并发修改）: owner=" + owner + " 快照version=" + base);
      continue;
    }
    let userExists = true;
    try {
      $app.findRecordById("users", owner);
    } catch (err) {
      /* 判不清就不删（fail-safe）；只有「确实查无此人」才清理账本行 */
      userExists = !isMissingRecordError(err);
    }
    if (!userExists) {
      $app.db()
        .newQuery("DELETE FROM `media_usage` WHERE `ownerId` = {:o} AND COALESCE(`version`, 0) = {:v}")
        .bind({ o: owner, v: outcome.version })
        .execute();
    }
  }
  return { owners: Object.keys(seen).length, staleCleared: staleCleared, skippedOwners: skippedOwners };
}

/**
 * 按扫描快照写回 owner 用量（乐观 CAS）。
 *   baseVersion 为数字：扫描前该账本行的 version；UPDATE 带 `AND COALESCE(version,0) = {:v}`，
 *     `rowsAffected=0` = 扫描期间被并发改过 → 返回 { skipped:true }，绝不覆盖；
 *   baseVersion 为 null：扫描前账本无该行 → `INSERT OR IGNORE`（并发已建行则不动）。
 * 清理崩溃残留预留（updated < cutoff 时清 reserved*）与写回在同一条 UPDATE 内，且清理动作
 * 同样 bump version（CAS 语义不被清理绕过）。
 */
function writeOwnerUsage(owner, computed, cutoff, now, baseVersion) {
  if (baseVersion === null || typeof baseVersion === "undefined") {
    $app.db()
      .newQuery(
        "INSERT OR IGNORE INTO `media_usage` " +
        "(`id`, `ownerId`, `bytes`, `files`, `reservedBytes`, `reservedFiles`, `version`, `created`, `updated`) " +
        "VALUES (substr(lower(hex(randomblob(8))), 1, 15), {:o}, {:b}, {:f}, 0, 0, 0, {:now}, {:now})"
      )
      .bind({ o: owner, b: computed.bytes, f: computed.files, now: now })
      .execute();
    return { skipped: false, version: 0 };
  }
  const v = Number(baseVersion) || 0;
  const res = $app.db()
    .newQuery(
      "UPDATE `media_usage` SET `bytes` = {:b}, `files` = {:f}, " +
      "`reservedBytes` = CASE WHEN `updated` < {:cut} THEN 0 ELSE COALESCE(`reservedBytes`, 0) END, " +
      "`reservedFiles` = CASE WHEN `updated` < {:cut} THEN 0 ELSE COALESCE(`reservedFiles`, 0) END, " +
      "`version` = COALESCE(`version`, 0) + 1, " +
      "`updated` = {:now} " +
      "WHERE `ownerId` = {:o} AND COALESCE(`version`, 0) = {:v}"
    )
    .bind({ o: owner, b: computed.bytes, f: computed.files, cut: cutoff, now: now, v: v })
    .execute();
  if (res.rowsAffected() === 0) {
    return { skipped: true, version: v };
  }
  return { skipped: false, version: v + 1 };
}

module.exports = { caps, usage, reconcile, commit, commitDelete, recalc };
