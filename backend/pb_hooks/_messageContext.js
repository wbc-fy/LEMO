// messages.pb.js 负责注册。请求状态只在调用期间持有。
function admin(e) {
  try {
    if (!e.auth || !e.auth.id) return e.json(401, { ok: false, error: "请先登录" });
    let privileged = false;
    try { privileged = !!e.auth.isSuperuser(); } catch (err) { privileged = false; }
    if (!privileged) {
      try { privileged = !!e.auth.getBool("isAdmin"); } catch (err) { privileged = false; }
    }
    if (!privileged || e.auth.getBool("isBanned")) return e.json(403, { ok: false, error: "仅管理员可查看" });

    let messageId = "";
    try {
      const info = e.requestInfo();
      // RequestInfo.query 为字典（types.d.ts L9635，P-M1b 探针实证形状）
      if (info && info.query && info.query.messageId) messageId = String(info.query.messageId);
    } catch (err) { /* query 形状不可用 → 按缺参 400（降级预案：改 POST+body） */ }
    if (!messageId) return e.json(400, { ok: false, error: "缺少 messageId" });

    // 审计闸门：必须存在关联举报行（否则 404——暴露面举报驱动，不凭权窥私）
    let report = null;
    try {
      report = e.app.findFirstRecordByFilter(
        "reports",
        "targetKind={:kind} && targetId={:tid} && status='pending'",
        { kind: "message", tid: messageId }
      );
    } catch (err) { report = null; } // 查无行 = 无举报（404），异常同样拒看（隐私保守）
    if (!report) return e.json(404, { ok: false, error: "无关联举报，拒绝查看" });

    let target = null;
    try {
      target = e.app.findRecordById("private_messages", messageId);
    } catch (err) { target = null; }
    if (!target) return e.json(404, { ok: false, error: "消息不存在" });

    // 最小字段形状（刻意不用 publicExport——那会带出全部列）
    const minMsg = (r) => ({
      id: String(r.id),
      senderId: r.getString("senderId") || "",
      recipientId: r.getString("recipientId") || "",
      text: r.getString("text") || "",
      read: !!r.getBool("read"),
      created: r.get("created"), // DateTime 原样交 e.json 序列化（RFC3339）
    });

    const senderId=target.getString("senderId"), recipientId=target.getString("recipientId");
    if(report.getString("reporterId")!==recipientId||report.getString("status")!=="pending")
      return e.json(404,{ok:false,error:"没有待核查的收件人举报"})
    require(__hooks+"/_patrol.js").log(e.app,e.auth.id,"messageReview","reports/"+report.id,"核查被举报单条消息",{})
    e.response?.header().set("Cache-Control","private, no-store")
    const context=[minMsg(target)]

    // 对话双方最小资料（id/handle/name；查无/异常 → null 前端回落 id 展示）
    const minUser = (id) => {
      try {
        const u = e.app.findRecordById("users", id);
        return { id: id, handle: u.getString("handle") || "", name: u.getString("name") || "" };
      } catch (err) { return null; }
    };

    return e.json(200, {
      ok: true,
      target: minMsg(target),
      context: context,
      users: { sender: minUser(senderId), recipient: minUser(recipientId) },
      report: {
        id: String(report.id),
        reason: report.getString("reason") || "",
        detail: report.getString("detail") || "",
        reporterId: report.getString("reporterId") || "",
        status: report.getString("status") || "",
        created: report.get("created"),
      },
    });
  } catch (err) {
    console.log("[messages] message-context 路由异常: " + err);
    /* R-23：内部错误只进服务端日志，响应体给固定中文文案。 */
    return e.json(500, { ok: false, error: "操作失败，请稍后重试" });
  }
}

module.exports = { admin };
