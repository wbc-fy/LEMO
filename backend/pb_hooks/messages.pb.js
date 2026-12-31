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
 *    管理员只查看收件人举报且尚未结案的单条私信。三重闸门：
 *    - 准入：e.auth.isSuperuser() || getBool("isAdmin")（实时读 DB，撤权即时）；
 *    - **审计闸门：必须存在关联 reports 行（targetKind="message" && targetId=本条）
 *      否则 404——暴露面举报驱动，操作员不能凭权任意窥私**（与 posts 巡查的
 *      差别是隐私语义：私信默认任何人不可读，含管理员）；
 *    - 最小字段暴露：消息只回 id/senderId/recipientId/text/created/read，
 *      users 只补 id/handle/name，report 只回处置所需字段。
 *    context 只兼容返回目标本身，不读取会话其他消息。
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
  return require(__hooks + "/_messages.js").read(e);
});

/* ---------- ② 单方隐藏 / 管理员双端软删 ---------- */
routerAdd("POST", "/api/lemo/messages/hide", (e) => {
  return require(__hooks + "/_messages.js").hide(e);
});

/* ---------- ③ 管理员举报上下文（审计闸门） ---------- */
routerAdd("GET", "/api/lemo/admin/message-context", (e) => {
  return require(__hooks + "/_messageContext.js").admin(e);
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
  return require(__hooks + "/_messages.js").send(e);
});
