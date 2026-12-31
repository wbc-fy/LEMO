// messages.pb.js 负责注册。请求状态只在调用期间持有。
function read(e) {
  require(__hooks + "/_edition.js").guardMessages();
  try {
    if (!e.auth || !e.auth.id) return e.json(401, { ok: false, error: "请先登录" });
    const me = String(e.auth.id);
    let peerId = "";
    try {
      const info = e.requestInfo();
      if (info && info.body && info.body.peerId) peerId = String(info.body.peerId);
    } catch (err) { /* 解析失败按缺参处理（counters 同款） */ }
    if (!peerId) return e.json(400, { ok: false, error: "缺少 peerId" });

    // 定位未读行：findRecordsByFilter（types.d.ts L6786 App 方法）；异常降级
    // findAllRecords 全表 + JS 过滤（counters cron 实证路径，演示规模兜底）
    const filter = "recipientId={:me} && senderId={:peer} && read=false";
    const params = { me: me, peer: peerId };
    let rows = [];
    try {
      rows = e.app.findRecordsByFilter("private_messages", filter, "", 500, 0, params);
    } catch (err) {
      console.log("[messages] findRecordsByFilter 异常，降级全表过滤: " + err);
      try {
        const all = e.app.findAllRecords("private_messages");
        for (let i = 0; i < all.length && rows.length < 500; i++) {
          const r = all[i];
          if (!r) continue;
          if (r.getString("recipientId") === me && r.getString("senderId") === peerId && !r.getBool("read")) {
            rows.push(r);
          }
        }
      } catch (err2) {
        /* R-23：内部错误只进服务端日志，响应体给固定中文文案。 */
        return e.json(500, { ok: false, error: "操作失败，请稍后重试" });
      }
    }
    let marked = 0;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (!r) continue;
      try {
        r.set("read", true);
        e.app.save(r); // 每次 save 触发 update 广播 = 红点递减数据源
        marked++;
      } catch (err) { /* 单行失败跳过（并发已删等），不中断整批 */ }
    }
    return e.json(200, { ok: true, marked: marked });
  } catch (err) {
    console.log("[messages] read 路由异常: " + err);
    /* R-23：内部错误只进服务端日志，响应体给固定中文文案。 */
    return e.json(500, { ok: false, error: "操作失败，请稍后重试" });
  }
}

function hide(e) {
  try {
    if (!e.auth || !e.auth.id) return e.json(401, { ok: false, error: "请先登录" });
    const me = String(e.auth.id);
    let messageId = "";
    try {
      const info = e.requestInfo();
      if (info && info.body && info.body.messageId) messageId = String(info.body.messageId);
    } catch (err) { /* 缺参 */ }
    if (!messageId) return e.json(400, { ok: false, error: "缺少 messageId" });

    let rec = null;
    try {
      rec = e.app.findRecordById("private_messages", messageId);
    } catch (err) { rec = null; }
    if (!rec) return e.json(404, { ok: false, error: "消息不存在" });

    // 角色判定：超管/isAdmin（实时读 DB，撤权即时生效）→ 双端软删（举报处置）
    let privileged = false;
    try { privileged = !!e.auth.isSuperuser(); } catch (err) { privileged = false; }
    if (!privileged) {
      try { privileged = !!e.auth.getBool("isAdmin"); } catch (err) { /* 无该字段视为普通用户 */ }
    }
    const senderId = rec.getString("senderId") || "";
    const recipientId = rec.getString("recipientId") || "";

    if (privileged && !e.auth.getBool("isBanned")) {
      let report = null;
      try {
        report = e.app.findFirstRecordByFilter("reports",
          "targetKind='message' && targetId={:id} && reporterId={:peer} && status='pending'",
          { id: messageId, peer: recipientId });
      } catch (_) { /* 没有待核查举报时保持普通单方隐藏语义 */ }
      privileged = !!report;
    } else privileged = false;
    if (privileged) {
      rec.set("deletedForSender", true);
      rec.set("deletedForRecipient", true);
    } else if (me === senderId) {
      rec.set("deletedForSender", true);
    } else if (me === recipientId) {
      rec.set("deletedForRecipient", true);
    } else {
      // 非当事人：404 不泄露存在性（与"消息不存在"同文案，反枚举）
      return e.json(404, { ok: false, error: "消息不存在" });
    }
    e.app.save(rec); // update 广播：两端订阅方按各自 deletedFor 位移除气泡/卡片
    return e.json(200, { ok: true });
  } catch (err) {
    console.log("[messages] hide 路由异常: " + err);
    /* R-23：内部错误只进服务端日志，响应体给固定中文文案。 */
    return e.json(500, { ok: false, error: "操作失败，请稍后重试" });
  }
}

function send(e) {
  require(__hooks + "/_edition.js").guardMessages();
  if (e.auth) {
    require(__hooks + "/_phoneGate.js").check(e.auth);
    require(__hooks + "/_patrol.js").guard(e.app, "reaction");
  }
  try {
    const auth = e.auth;
    if (!auth) return e.json(401, { ok: false, error: "需要登录" });
    const body = e.requestInfo().body || {};
    const me = auth.id;
    const recipientId = String(body.recipientId || "");
    const text = String(body.text || "").trim();
    const clientToken = String(body.clientToken || "");
    if (!recipientId) return e.json(400, { ok: false, error: "缺少接收方，请刷新页面后重试" });
    if (!text) return e.json(400, { ok: false, error: "消息内容不能为空" });
    if (recipientId === me) return e.json(400, { ok: false, error: "不能给自己发私信" });
    // 封禁（moderation 职责四镜像）：authRule 只拦登录/refresh，PB JWT 无状态，
    // 被封账号的旧 token 走 app.save 直写不经过 Record Request 钩子 → 必须在这里自校。
    // 与 moderation 同口径：isAdmin 豁免；bannedUntil UTC 定长字符串字典序到期自动放行。
    // ⚠️ 判定自身异常**失败即拒**（与 moderation 的可用性优先不同）：这里是发送权限边界，
    //    "读不到身份就照发"等于闸门不存在（二次审查 2026-12-05）。
    try {
      let isAdmin = false;
      try { isAdmin = !!auth.getBool("isAdmin"); } catch (err) { isAdmin = false; }
      if (!isAdmin && auth.getBool("isBanned")) {
        const until = auth.getString("bannedUntil") || "";
        const nowPB = new Date().toISOString().slice(0, 19).replace("T", " ");
        if (!until || until >= nowPB) return e.json(400, { ok: false, error: "账号已被封禁" });
      }
    } catch (err) {
      console.log("[messages] send 封禁判定异常，拒绝: " + err);
      return e.json(503, { ok: false, error: "暂时无法校验发送权限，请稍后重试" });
    }
    // 拉黑双向（moderation 职责三镜像）。
    // 用 findRecordsByFilter 而不是 findFirstRecordByFilter：前者查无返回空数组（正常），
    // 只有真异常才 throw——这样"未拉黑"与"数据库读失败"能区分开，不必靠异常文案猜。
    try {
    if(require(__hooks+"/_youth.js").blocked(e.app,recipientId))return e.json(403,{ok:false,error:"对方拒收你的私信"});
      const rows = e.app.findRecordsByFilter(
        "user_blocks",
        "(blockerId={:a} && blockedId={:b}) || (blockerId={:b} && blockedId={:a})",
        "",
        1,
        0,
        { a: me, b: recipientId }
      );
      const blk = rows && rows.length ? rows[0] : null;
      if (blk) {
        const msg = (blk.getString("blockerId") || "") === me
          ? "你已将对方加入黑名单，移除后才能发送"
          : "对方拒收你的私信";
        return e.json(400, { ok: false, error: msg });
      }
    } catch (err) {
      console.log("[messages] send 拉黑查询异常，拒绝: " + err);
      return e.json(503, { ok: false, error: "暂时无法校验发送权限，请稍后重试" });
    }
    // 敏感词（moderation create 拦截镜像，同上：路由绕过 Request 钩子）：
    // 词表异常时阻止写入。
    try {
      let superuser = false;
      try { superuser = !!auth.isSuperuser(); } catch (err) { superuser = false; }
      if (!superuser) {
        const hitWord = require(__hooks + "/_wordFilter.js").match(e.app, text);
        if (hitWord) return e.json(400, { ok:false, error:"内容包含违规词「" + hitWord + "」，请修改后重试" });
      }
    } catch (err) {
      return e.json(503, { ok:false, error:"暂时无法审核，请稍后重试" });
    }
    const col = e.app.findCollectionByNameOrId("private_messages");
    if (clientToken) {
      try {
        const dup = e.app.findFirstRecordByFilter("private_messages", "senderId={:s} && clientToken={:t}", { s: me, t: clientToken });
        if (dup) return e.json(200, { ok: true, deduped: true, message: dup.publicExport() });
      } catch (err) { /* 查无 = 首发送 */ }
    }
    const rec = new Record(col, { senderId: me, recipientId: recipientId, text: text, clientToken: clientToken });
    try {
      require(__hooks+"/_dm.js").enforce(e,rec)
    }catch(err){
      if(err?.status===429)return e.json(429,{ok:false,error:err.message})
      return e.json(503,{ok:false,error:"暂时无法校验发送频率"})
    }
    try {
      e.app.save(rec);
    } catch (err) {
      // 并发双插撞部分唯一索引：重查回原行（幂等收敛，toggleFollow 先例）
      if (clientToken) {
        try {
          const dup = e.app.findFirstRecordByFilter("private_messages", "senderId={:s} && clientToken={:t}", { s: me, t: clientToken });
          if (dup) return e.json(200, { ok: true, deduped: true, message: dup.publicExport() });
        } catch (err2) { /* 落下面统一报错 */ }
      }
      console.log("[messages] send 建行失败: " + err);
      return e.json(500, { ok: false, error: "发送失败，请稍后重试" });
    }
    return e.json(200, { ok: true, deduped: false, message: rec.publicExport() });
  } catch (err) {
    console.log("[messages] send 路由异常: " + err);
    return e.json(500, { ok: false, error: "发送失败，请稍后重试" });
  }
}

module.exports = { read, hide, send };
