/// <reference path="../pb_data/types.d.ts" />
/**
 * 批次12①：新集合 private_messages（用户私信，纯服务端实体）。
 *
 * 每行一条私信：senderId → recipientId（均为 users 行主键 id）。
 * 无 legacyId 列——"每行 legacyId"约定的第三处豁免（follows/reports 之后）：
 *   私信无离线/mock 对应物（前端零 mock 首例，隐私语义实体不做假数据），
 *   不存在客户端稳定 ID 需求；PB 行 id 即唯一真相源。
 * 无作者快照列（authorName 等）——对端唯一、会话卡 ≤ 数十张，前端 in-filter
 *   批查 users + mapUserRow 实时取名（overlayAuthors 同款教义），快照只会漂移。
 *
 * 字段语义：
 *   - text：max 500 服务端唯一防线（对齐 QuickReplyBar maxLength；私信写入即
 *     终态**不可编辑**，无 update 通道，前后端两处同步纪律）；
 *   - read：只服务接收方未读计数（红点），**不向对方展示已读回执**（微信语义取舍）；
 *   - deletedForSender/deletedForRecipient：双方独立隐藏位（用户拍板 Q2）——
 *     用户侧"删除"=软删置位，物理删除仅超管 /_/ 后台；隐藏≠已读（语义分离）。
 *
 * 规则（⚠️ guest 空串守卫与含 || 必括号两纪律内嵌；1792528005/1792614401 先例）：
 *   - list/view = 登录 && 本人是发送方或接收方——全仓首例"两字段 or 同一
 *     auth.id"新形状。**P-M0 探针已实证（2026-10-21，本地正式集合）**：
 *     发送方/接收方 list+view 均 200；无关第三方 list 200-空、view 拒绝；
 *     匿名 list 200-空（有真实行在场仍零泄露，listRule 拒绝=200-空 §八.26）、
 *     filter 定向查同样 200-空——新形状规则解析正确且无越权面；
 *   - create = 登录 && senderId 必须等于本人 id（伪造收件人发信规则层即拒）；
 *   - update = null（仅超管）：read/隐藏位全走 messages.pb.js routerAdd 数据路由
 *     （updateRule=null 时客户端 PATCH 在规则层就被拒，到不了钩子）；
 *   - delete = null（仅超管）：用户侧软删 = hide 路由置位；管理员处置 = hide
 *     路由双端置位（举报驱动，留审计痕）；
 *   - **刻意不加 ADMIN 分支**（与 posts updateRule 相反）：隐私优先——管理员
 *     唯一读通道 = /api/lemo/admin/message-context（messages.pb.js，被"必须
 *     存在关联举报行"审计闸门约束），不能凭权任意窥私。
 *
 * 索引四枚：双向会话窗（pair_a/pair_b 带 created 供 -created 排序）、收件箱
 *   未读计数（inbox）、全局时间流（created，会话列表聚合分页）。**不设 UNIQUE**
 *   （重复发送合法，与 follows/reports 语义不同）。
 * autodate：最小建表范式不自动补 created/updated（LESSONS §八.1），显式加，
 *   否则 sort=-created 400；构造器 fields 只认普通对象（§八.11），AutodateField
 *   构造后显式 .add()（§八.11 批次9 实证）。
 * REQUIRED_COLLECTIONS（setup.mjs）保持 14 项不动——闸门文案「✓ 14 个业务集合
 *   齐备」钦定，本集合不入清单（reports/sensitive_words 之后同款处理）。
 * down：删除整个集合（私信历史丢弃——隐私数据删除需在 down 留痕，本行即留痕）。
 */
migrate((app) => {
  try {
    app.findCollectionByNameOrId("private_messages");
    return; // 已存在：幂等跳过
  } catch (e) { /* 不存在 → 创建 */ }

  const collection = new Collection({
    type: "base",
    name: "private_messages",
    listRule: "@request.auth.id != '' && (senderId = @request.auth.id || recipientId = @request.auth.id)",
    viewRule: "@request.auth.id != '' && (senderId = @request.auth.id || recipientId = @request.auth.id)",
    createRule: "@request.auth.id != '' && senderId = @request.auth.id",
    updateRule: null, // 仅超管（read/hide 走 routerAdd 数据路由）
    deleteRule: null, // 仅超管（用户侧软删 = deletedFor 置位）
    fields: [
      { name: "senderId", type: "text", required: true },
      { name: "recipientId", type: "text", required: true },
      { name: "text", type: "text", required: true, max: 500 },
      { name: "read", type: "bool" },
      { name: "deletedForSender", type: "bool" },
      { name: "deletedForRecipient", type: "bool" },
    ],
    indexes: [
      "CREATE INDEX `idx_pm_pair_a` ON `private_messages` (`senderId`,`recipientId`,`created`)",
      "CREATE INDEX `idx_pm_pair_b` ON `private_messages` (`recipientId`,`senderId`,`created`)",
      "CREATE INDEX `idx_pm_inbox` ON `private_messages` (`recipientId`,`read`)",
      "CREATE INDEX `idx_pm_created` ON `private_messages` (`created`)",
    ],
  });
  collection.fields.add(new AutodateField({ name: "created", onCreate: true, onUpdate: false }));
  collection.fields.add(new AutodateField({ name: "updated", onCreate: true, onUpdate: true }));
  return app.save(collection);
}, (app) => {
  try {
    const collection = app.findCollectionByNameOrId("private_messages");
    return app.delete(collection);
  } catch (e) { /* 已不存在 */ }
});
