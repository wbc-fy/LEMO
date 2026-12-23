/// <reference path="../pb_data/types.d.ts" />
/**
 * R-12 复审：举报频控（账号 10/日；目标级改为「按举报人去重 + 只观测不拦截」）。
 *
 * 旧实现的两个洞（本批复审）：
 *   ① 目标级 24h 第 21 条 → 429：热门内容多人举报很常见，这会把**第 21 个新举报人**
 *      的正常举报挡掉（不是防滥用，是误伤）；
 *   ② 计数数 reports 业务记录：管理员处置/清理举报行后计数归零，可绕过。
 *
 * 新口径：
 *   - 计数只落 rate_counters（独立原子表，单条 UPSERT，删记录不归零）；
 *   - **同人同目标重复举报**：reports 已有 UNIQUE(reporterId,targetKind,targetId)
 *     （迁移 1796100000），重复提交由核心返回 400/幂等。这里先查一次，命中就直接
 *     e.next() 交给唯一索引，**不计入任何额度**（否则双击/重试会白吃掉当天额度）。
 *   - 账号级 10/日：硬上限，超额 429（保留）；
 *   - 目标级：只统计**不同举报人**的首次举报（重复者已在上面排除），且**不再 429**——
 *     降级为运营观测信号：命中 LEMO_LIMIT_REPORT_TARGET_PER_DAY（默认 20）时记一条
 *     日志，供运营优先处置热门目标；不影响新举报人提交。
 *
 * 铁律：handler 自包含内联；拒绝分支 throw 不 next；放行恒 e.next()；
 * 计数/SQL 异常 fail-closed 503。超管豁免保持。
 */
onRecordCreateRequest((e) => {
  if (!e.auth || e.auth.isSuperuser()) {
    e.next();
    return;
  }
  const rec = e.record;
  if (!rec) throw new ApiError(503, "暂时无法校验举报次数，请稍后重试");
  const rates = require(__hooks + "/_ratecounters.js");
  const reporterId = e.auth.id;
  rec.set("status", "pending");
  for (const key of ["handlerId", "resolvedAt", "resultNote"]) rec.set(key, "");
  const targetKind = rec.getString("targetKind") || "";
  const targetId = rec.getString("targetId") || rec.getString("postId");
  if(targetKind==="message"){
    const target=e.app.findRecordsByFilter("private_messages","id={:id} && recipientId={:me}","",1,0,{id:targetId,me:reporterId})
    if(!target.length)throw new BadRequestError("只能举报本人收到的私信")
    rec.set("targetId",targetId)
  }
  /* 重复举报标记：命中后只放行给唯一索引（400/幂等），不计任何额度。
     ⚠️ e.next() 必须留在 try 之外——下游唯一索引冲突是"正常拒绝"，
     若在 try 里调用会被本层 catch 误包装成 503（实测踩过）。 */
  let duplicate = false;
  try {
    /* ① 同人同目标已举报过：不消耗额度，交给唯一索引返回 400/幂等。 */
    if (targetId) {
      let existing = null;
      try {
        existing = e.app.findFirstRecordByFilter(
          "reports",
          "reporterId={:u} && targetKind={:k} && targetId={:t}",
          { u: reporterId, k: targetKind, t: targetId }
        );
      } catch (err) {
        existing = null; // 查无行（常态）= 首次举报；真异常随后由计数 SQL 暴露为 503
      }
      duplicate = !!existing;
    }
    if (!duplicate) {
      /* ② 账号级 10/日：硬上限（独立原子计数表，删举报记录不能重置）。 */
      rates.enforce(e, [{
        bucket: "report:user:" + reporterId,
        windowSeconds: 24 * 60 * 60,
        limitEnv: "LEMO_LIMIT_REPORT_PER_DAY",
        fallback: 10,
        message: "今天举报次数已达上限，请明天再试",
      }]);
      /* ③ 目标级：不同举报人的首次举报计数（只观测，不拦截）。 */
      if (targetId) {
        rates.record(e, [{
          bucket: "report:target:" + targetId,
          windowSeconds: 24 * 60 * 60,
          thresholdEnv: "LEMO_LIMIT_REPORT_TARGET_PER_DAY",
          fallbackThreshold: 20,
        }]);
      }
    }
  } catch (err) {
    if (err && err.status === 429) throw err;
    console.log("[limits] 举报频控检查异常，拒绝: " + err);
    throw new ApiError(503, "暂时无法校验举报次数，请稍后重试");
  }
  e.next();
}, "reports");
