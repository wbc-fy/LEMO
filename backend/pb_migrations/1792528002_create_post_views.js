/// <reference path="../pb_data/types.d.ts" />
/**
 * 批次5⑥：匿名浏览计数前置——新建 post_views 去重集合（同人同帖同日只计一次）。
 *
 * 背景：批次4 的 view 路由挂 $apis.requireAuth()（挡匿名刷量），未登录浏览完全不
 *   计数。本批放开匿名，但防刷不能退化为"每请求 +1"（刷新即涨、脚本可刷爆）。
 *
 * 为什么用集合行而不是内存/缓存去重（探索实证）：
 *   - JSVM handler 是隔离作用域，顶层变量跨请求不可靠（LESSONS §八.8）；
 *   - JSVM 无 $app.cache / store 全局绑定（types.d.ts 全局绑定全集查证）；
 *   - 集合行 + UNIQUE(postId,viewerKey,day) = 服务端权威去重，并发双请求由
 *     唯一索引兜底（第二个 insert 冲突 → 不加计数），且重启不丢当日去重状态。
 *
 * viewerKey 语义：登录用户 = 用户 id（跨设备同日合并）；匿名 = "ip:" + e.realIP()
 *   （NAT 共享出口的同日合并——演示级可接受，正式产品应叠加指纹/会话维度）。
 * day = "YYYY-MM-DD"（UTC 日）。跨日再访重新计数（views 语义 ≈ 日活浏览数累计）。
 * 行体积控制：counters.pb.js 的 cronAdd 每日清理 2 天前的行（去重只需当日+昨日）。
 *
 * ⚠️ 建表范式：构造器 fields 只认普通对象，字段类实例会被静默丢弃（首版踩坑，
 *   LESSONS §八.11；范式=1792441600 follows）。
 * 规则：全 null（仅超管/钩子直写）——浏览明细含 IP 派生键，不对任何普通用户开放读。
 * down：删除集合（历史去重记录丢弃，views 计数本身在 posts 行不受影响）。
 */

migrate((app) => {
  try {
    app.findCollectionByNameOrId("post_views");
    return; // 已存在：幂等跳过
  } catch (e) { /* 不存在 → 创建 */ }

  const postViews = new Collection({
    type: "base",
    name: "post_views",
    listRule: null, // 仅超管（含 IP 派生键，不对外）
    viewRule: null,
    createRule: null, // 仅钩子 e.app.save 直写（豁免 API 规则）
    updateRule: null,
    deleteRule: null,
    fields: [
      { name: "postId", type: "text", required: true }, // 帖子 legacyId
      { name: "viewerKey", type: "text", required: true }, // 用户 id 或 "ip:<addr>"
      { name: "day", type: "text", required: true }, // YYYY-MM-DD（UTC）
    ],
    indexes: [
      "CREATE UNIQUE INDEX `idx_post_views_unique` ON `post_views` (`postId`,`viewerKey`,`day`)",
    ],
  });
  postViews.fields.add(new AutodateField({ name: "created", onCreate: true, onUpdate: false }));
  postViews.fields.add(new AutodateField({ name: "updated", onCreate: true, onUpdate: true }));
  app.save(postViews);
}, (app) => {
  try {
    app.delete(app.findCollectionByNameOrId("post_views"));
  } catch (e) { /* 不存在则跳过 */ }
});
