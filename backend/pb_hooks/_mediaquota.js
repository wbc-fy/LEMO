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
const { caps, countRows, stamp, collectionNameOf, ruleOf, stringList, uploadsOf, makeCtx, fileSizeOf, usageOfOwner, usage } =
  require(__hooks + "/_mediaInventory.js");

function reconcile(limitPerCollection) {
  return require(__hooks + "/_mediaAudit.js").reconcile(limitPerCollection);
}

function recalc() {
  return require(__hooks + "/_mediaAudit.js").recalc();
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

module.exports = { caps, usage, reconcile, commit, commitDelete, recalc };
