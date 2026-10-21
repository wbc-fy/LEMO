/// <reference path="../pb_data/types.d.ts" />
/**
 * ============================================================
 * 乐模 LEMO —— 私信数据路由（批次12④：read / hide / admin 上下文）
 * ============================================================
 * 为什么走 routerAdd 而不是集合规则：private_messages updateRule/deleteRule = null
 *   （仅超管，迁移 1792960000）——read 置位与双方独立隐藏是**受限写**，必须由
 *   服务端按 e.auth 角色结构性保证只动自己的行；管理员处置 = 双端软删留审计痕。
 *
 * 三条路由（全仓无 /api/lemo/messages/* 与 /api/lemo/admin/* 前缀，零撞单；
 *   形状全对齐 counters.pb.js 先例：e.requestInfo().body 取参、终端 return e.json
 *   无需 e.next()（铁律④只约束 record 钩子链）、整体 try/catch 500 回详情）：
 *
 * ① POST /api/lemo/messages/read {peerId} → {ok, marked:N}
 *    把「我收到、来自对端、未读」的行全部置 read=true。filter 写死
 *    recipientId={:me}——**结构性保证只动"我是接收方"的行**（我发出的行 read
 *    恒 false，回执不展示教义）。每行 e.app.save 触发 update realtime 广播 =
 *    红点递减数据源（特性非副作用；订阅方 filter 只含不可变字段，宽订阅窄判断）。
 *    单批 500 上限防广播风暴（超出部分下次进聊天页再清）。
 *
 * ② POST /api/lemo/messages/hide {messageId} → {ok}
 *    按 e.auth 角色置对应 deletedFor 位：发送方 → deletedForSender、接收方 →
 *    deletedForRecipient；**isAdmin/超管 → 双位置 true**（= 举报处置双端软删，
 *    留审计痕，超管可在 /_/ 后台还原位）。非当事人 404 不泄露存在性。
 *    不触碰 read（隐藏≠已读，语义分离）。save 触发 update 广播 → 两端
 *    ChatPane/会话列表按各自位移除。
 *
 * ③ GET /api/lemo/admin/message-context?messageId= → {ok, target, context, users, report}
 *    管理员查看被举报私信的会话上下文。三重闸门：
 *    - 准入：e.auth.isSuperuser() || getBool("isAdmin")（实时读 DB，撤权即时）；
 *    - **审计闸门：必须存在关联 reports 行（targetKind="message" && targetId=本条）
 *      否则 404——暴露面举报驱动，操作员不能凭权任意窥私**（与 posts 巡查的
 *      差别是隐私语义：私信默认任何人不可读，含管理员）；
 *    - 最小字段暴露：消息只回 id/senderId/recipientId/text/created/read，
 *      users 只补 id/handle/name，report 只回处置所需字段。
 *    窗口 = 目标所在会话（双向）按 created 升序取 ≤1000 行后截取目标 ±5 条；
 *    超窗会话（>1000 行）降级只回目标本身（closed beta 规模可接受，注释留痕）。
 *
 * 鉴权风格：handler 内 e.auth 软判定 + 中文 {ok,error}——**不用 $apis.requireAuth**
 *   （仓内零先例、其英文拒绝体破坏全仓 {ok,error} 中文契约；列为后续硬化候选）。
 *
 * JSVM API 依据 backend/pb_data/types.d.ts（红线5，别凭记忆写）：
 *   routerAdd L67（method+path+handler）；RouterEvent.auth 可选 L9597（无有效
 *   token 不载）；e.requestInfo() → RequestInfo{query/headers/body 字典} L9634-9641；
 *   app.findRecordsByFilter(collection, filter, sort, limit, offset, ...params)
 *   L6786（⚠️ 是 **App 方法**非 $apis；P-M1 探针实证签名）；
 *   app.findFirstRecordByFilter L6801（counters 先例）；app.findRecordById L6725；
 *   Record.getString/getBool/set；e.json(status, data)（counters 先例）。
 * 探针实证回填（2026-10-21 本地，P-M3/M4/M5 全绿）：
 *   P-M1：e.app.findRecordsByFilter(coll, filter, sort, limit, offset, params)
 *     签名可用——read 路由 marked=2 精确、只动 recipientId=本人 的行；
 *   P-M1b：e.requestInfo().query.messageId 直接取 GET 参数可用（无需降级 POST）；
 *   ⚠️ 新坑：PB 核心给 BadRequestError message **自动补尾点**（moderation 的
 *     「对方拒收你的私信」响应实为「对方拒收你的私信.」）——前端匹配服务端
 *     文案一律 includes 不用 ===（LESSONS 已记）。
 * 铁律提醒：改本文件必须重启 serve 才生效（铁律①）。
 */

/* ---------- ① 未读置位 ---------- */
routerAdd("POST", "/api/lemo/messages/read", (e) => {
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
        return e.json(500, { ok: false, error: String(err2) });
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
    return e.json(500, { ok: false, error: String(err) });
  }
});

/* ---------- ② 单方隐藏 / 管理员双端软删 ---------- */
routerAdd("POST", "/api/lemo/messages/hide", (e) => {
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
    return e.json(500, { ok: false, error: String(err) });
  }
});

/* ---------- ③ 管理员举报上下文（审计闸门） ---------- */
routerAdd("GET", "/api/lemo/admin/message-context", (e) => {
  try {
    if (!e.auth || !e.auth.id) return e.json(401, { ok: false, error: "请先登录" });
    let privileged = false;
    try { privileged = !!e.auth.isSuperuser(); } catch (err) { privileged = false; }
    if (!privileged) {
      try { privileged = !!e.auth.getBool("isAdmin"); } catch (err) { privileged = false; }
    }
    if (!privileged) return e.json(403, { ok: false, error: "仅管理员可查看" });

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
        "targetKind={:kind} && targetId={:tid}",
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

    // 会话窗口：双向 pair 按 created 升序 ≤1000 行，JS 定位目标截取 ±5；
    // 超窗/定位失败降级只回目标（诚实展示，closed beta 规模注释留痕）
    const senderId = target.getString("senderId") || "";
    const recipientId = target.getString("recipientId") || "";
    let context = [];
    try {
      const rows = e.app.findRecordsByFilter(
        "private_messages",
        "(senderId={:a} && recipientId={:b}) || (senderId={:b} && recipientId={:a})",
        "created",
        1000,
        0,
        { a: senderId, b: recipientId }
      );
      let idx = -1;
      for (let i = 0; i < rows.length; i++) {
        if (rows[i] && String(rows[i].id) === messageId) { idx = i; break; }
      }
      if (idx >= 0) {
        const from = Math.max(0, idx - 5);
        const to = Math.min(rows.length, idx + 6);
        for (let i = from; i < to; i++) {
          if (rows[i]) context.push(minMsg(rows[i]));
        }
      }
    } catch (err) {
      console.log("[messages] message-context 窗口查询异常，降级只回目标: " + err);
    }
    if (!context.length) context = [minMsg(target)];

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
    return e.json(500, { ok: false, error: String(err) });
  }
});
