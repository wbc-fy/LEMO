/// <reference path="../pb_data/types.d.ts" />

// 浏览器只能读取此处定义的任务摘要。私有对象键和原始错误仅供加工与服务端诊断。
routerAdd("GET", "/api/lemo/job-status", (e) => {
  const auth = e.auth;
  if (!auth) return e.json(401, { ok: false, error: "请先登录" });
  const superuser = auth.isSuperuser();
  if (!superuser && auth.collection().name !== "users") {
    return e.json(403, { ok: false, error: "需要站内用户身份" });
  }

  const query = e.requestInfo().query || {};
  const history = query.mode === "history";
  const part = String(query.partId || "").trim();
  const filters = [];
  const params = {};
  if (history || (!superuser && !auth.getBool("isAdmin"))) {
    filters.push("ownerId = {:owner}");
    params.owner = auth.id;
  }
  if (part) {
    filters.push("partId = {:part}");
    params.part = part;
  }

  let rows;
  try {
    rows = e.app.findRecordsByFilter("upload_jobs", filters.join(" && "), "-created,-id", history ? 500 : 100, 0, params);
  } catch (err) {
    console.log("[job-status] 读取失败: " + err);
    return e.json(500, { ok: false, error: "任务列表读不到" });
  }

  const items = [];
  const seen = new Set();
  for (const row of rows) {
    const partId = row.getString("partId");
    if (!partId) continue;
    const status = row.getString("status");
    if (history) {
      items.push({ partId, status, originalBytes: row.getInt("originalBytes") });
      continue;
    }
    if (seen.has(partId)) continue;
    seen.add(partId);
    let failKind = "";
    if (status === "failed") {
      const err = row.getString("error").replace(/\bkey=\S+/gi, "");
      if (/\b404\b|NoSuchKey/i.test(err)) failKind = "missing_object";
      else if (/EntityTooLarge|size|超限/i.test(err)) failKind = "oversize";
      else if (/\b(?:429|5\d\d)\b|timeout|ETIMEDOUT|ECONN|socket/i.test(err)) failKind = "transient";
      else if (/gltf|glb|draco|mesh|parse|JSON|accessor/i.test(err)) failKind = "bad_file";
      else failKind = "internal";
    }
    items.push({
      id: row.id,
      partId,
      status,
      stage: row.getString("stage"),
      attempts: row.getInt("attempts"),
      updated: row.getString("updated"),
      failKind,
    });
  }
  return e.json(200, { ok: true, items });
});
