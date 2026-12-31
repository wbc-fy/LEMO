// 只在对账或重算时加载。留存版本比较和崩溃恢复条件，不能覆盖并发写入。
const { MEDIA, STALE_RESERVE_MS, stamp, stringList, makeCtx, listingOf, fileSizeOf, fetchRowsPaged } =
  require(__hooks + "/_mediaInventory.js");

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


module.exports = { reconcile, recalc };
