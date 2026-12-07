/// <reference path="../pb_data/types.d.ts" />
/**
 * R-12：举报频控（账号 10/日、目标 20/日）。
 *
 * reports 此前没有任何 Create Request 钩子（全仓 grep 实证），本文件独占
 * (onRecordCreateRequest, reports)。举报被滥用会淹没管理队列并放大审计表；
 * 这里在写入前按 created 索引计数，超限 429；查询异常失败即拒。
 *
 * 铁律：handler 自包含内联；拒绝分支 throw 不 next；放行恒 e.next()。
 */
onRecordCreateRequest((e) => {
  if (!e.auth || e.auth.isSuperuser()) {
    e.next();
    return;
  }
  const rec = e.record;
  if (!rec) throw new ApiError(503, "暂时无法校验举报次数，请稍后重试");
  const lim = (key, fallback) => {
    const raw = Number($os.getenv(key) || "");
    return Number.isSafeInteger(raw) && raw > 0 ? raw : fallback;
  };
  const perDay = lim("LEMO_LIMIT_REPORT_PER_DAY", 10);
  const targetPerDay = lim("LEMO_LIMIT_REPORT_TARGET_PER_DAY", 20);
  const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().replace("T", " ");
  try {
    const mine = e.app.findRecordsByFilter(
      "reports", "reporterId={:u} && created>={:t}", "", perDay + 1, 0,
      { u: e.auth.id, t: dayAgo }
    );
    if (mine.length >= perDay) throw new ApiError(429, "今天举报次数已达上限，请明天再试");
    const targetId = rec.getString("targetId") || rec.getString("postId");
    if (targetId) {
      const target = e.app.findRecordsByFilter(
        "reports", "targetId={:t} && created>={:s}", "", targetPerDay + 1, 0,
        { t: targetId, s: dayAgo }
      );
      if (target.length >= targetPerDay) throw new ApiError(429, "该内容今天的举报次数已达上限");
    }
  } catch (err) {
    if (err && err.status === 429) throw err;
    console.log("[limits] 举报频控查询异常，拒绝: " + err);
    throw new ApiError(503, "暂时无法校验举报次数，请稍后重试");
  }
  e.next();
}, "reports");
