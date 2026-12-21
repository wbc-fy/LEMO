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
    /* R-23：内部错误只进服务端日志，响应体给固定中文文案。 */
    return e.json(500, { ok: false, error: "操作失败，请稍后重试" });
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
    /* R-23：内部错误只进服务端日志，响应体给固定中文文案。 */
    return e.json(500, { ok: false, error: "操作失败，请稍后重试" });
  }
});

/* ============================================================
 * B5（ROADMAP 批 3）：可重发私信的发送路由——客户端请求标识 + 服务端去重。
 * 为什么走路由而不是集合 create：去重要"同 token 重发返回原行"，create 钩子
 *   做不到替换响应行；路由先查 (senderId, clientToken) 命中即回原行（deduped=true），
 *   未命中才 app.save 建行。部分唯一索引兜底并发双插（撞索引=对手先建，重查回原行）。
 * 拉黑双向 / 封禁 / 敏感词三校镜像 moderation（app.save 不经过 Request 钩子，路由自校；
 *   V3.1.1 补齐后两者：旧 token 直写洞的封禁兜底 + 私信敏感词，原先只有拉黑一项）；
 *   文案与 moderation 逐字一致（前端按服务端文案匹配，§messages 头注）。
 * 旧客户端不带 clientToken 直 create 仍放行（向后兼容），只是无去重保护。
 * ============================================================ */
routerAdd("POST", "/api/lemo/messages/send", (e) => {
  if (e.auth) require(__hooks + "/_phoneGate.js").check(e.auth);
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
    // 词表全读、toLowerCase 子串包含、超管豁免、检查自身异常放行+日志。
    try {
      let superuser = false;
      try { superuser = !!auth.isSuperuser(); } catch (err) { superuser = false; }
      if (!superuser) {
        const lower = text.toLowerCase();
        const words = e.app.findAllRecords("sensitive_words");
        for (let i = 0; i < words.length; i++) {
          const w = words[i];
          if (!w) continue;
          const word = (w.getString("word") || "").trim().toLowerCase();
          if (word && lower.indexOf(word) !== -1) {
            return e.json(400, { ok: false, error: "内容包含违规词「" + (w.getString("word") || word) + "」，请修改后重试" });
          }
        }
      }
    } catch (err) {
      console.log("[messages] send 敏感词检查异常，放行: " + err);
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
});
