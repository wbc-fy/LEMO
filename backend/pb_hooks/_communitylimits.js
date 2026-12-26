// 只在计数桶存入与账号相关的摘要，不记录原文。短回复不进入重复检测。
function duplicate(e, collection) {
  const rec = e.record;
  const isPost = collection === "posts";
  const text = isPost ? rec.getString("title") + " " + rec.getString("excerpt") : rec.getString("text");
  const normalized = text.replace(/[\s\u200b-\u200f\ufeff]+/g, "").toLowerCase();
  if (normalized.length < 12) return [];
  const digest = $security.sha256(e.auth.id + ":" + collection + ":" + normalized);
  return [{
    bucket: "repeat:" + digest, windowSeconds: 600, limitEnv: "LEMO_LIMIT_REPEAT_PER_10MIN",
    fallback: 3, message: "相同内容发送过多，请勿重复发布",
  }];
}
function noteBlock(e) {
  try {
    require(__hooks + "/_ratecounters.js").record(e, [{
      bucket: "risk:blocked", windowSeconds: 3600, thresholdEnv: "LEMO_RISK_ALERT_PER_HOUR", fallbackThreshold: 100,
    }]);
  } catch (_) { console.log("[risk] 拦截统计失败"); }
}
module.exports = { duplicate, noteBlock };
