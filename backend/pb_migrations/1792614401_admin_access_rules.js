/// <reference path="../pb_data/types.d.ts" />
/**
 * 批次7②：为 /admin 中文运营后台放宽集合规则——给管理员（isAdmin=true 的站内账号）
 *   开读/写通道，超管凭据不进浏览器。ADMIN 规则片段 = `@request.auth.isAdmin = true`。
 *
 * 跨字段规则依据：types.d.ts:13046-13063 RecordFieldResolver 文档支持 `@request.auth.<字段>`
 *   （含 `.someRelation.name` 穿透）；仓内此前只用过 `.id`。guest（未登录）时 @request.auth.*
 *   解析为空/假 → `= true` 天然为假、拒绝，无需额外空串守卫（reports 原语义分支保留其守卫）。
 *   **跨字段语法必须隔离探针实测**（guest/普通/admin/超管 × 各操作），失效回退 = routerAdd
 *   自定义管理路由（counters.pb.js 范式）+ $app 特权直读写，前端签名不变。
 *
 * && 优先级高于 || → 含 || 的规则必须加括号保持原语义（如 reports/comments 的本人分支）。
 * sensitive_words 放宽不影响 moderation.pb.js（钩子经 $app 直读，豁免 API 规则）。
 * users manageRule（types.d.ts:8728）：授予 admin 直改 verified/email/password 的管理能力
 *   ——用户管理面板置 verified 依赖它（探针 P8 实证）；admin 可改任意用户字段=已接受风险
 *   （用户明确要「指认其他管理员」，admin 是操作员可信代理；未来多操作员需收权见 OPERATIONS）。
 *
 * 范式照 1792343522：findCollectionByNameOrId → 赋值 → app.save，每集合独立 try/catch。
 * down 逐条还原原文（出处见各行注释）；create/delete 语义未动的集合不写。
 */

const ADMIN = "@request.auth.isAdmin = true";

migrate((app) => {
  // reports：管理员可读全量举报 + 改处置状态；create（本人举报）/delete（审计不可删）不动
  try {
    const c = app.findCollectionByNameOrId("reports");
    c.listRule = "(@request.auth.id != '' && reporterId = @request.auth.id) || " + ADMIN;
    c.viewRule = "(@request.auth.id != '' && reporterId = @request.auth.id) || " + ADMIN;
    c.updateRule = ADMIN;
    app.save(c);
  } catch (e) { console.log("[admin-rules] reports 放宽失败: " + e); }

  // sensitive_words：原五条全 null（仅超管）→ 全部放开给管理员（钩子仍 $app 直读不受影响）
  try {
    const c = app.findCollectionByNameOrId("sensitive_words");
    c.listRule = ADMIN; c.viewRule = ADMIN; c.createRule = ADMIN; c.updateRule = ADMIN; c.deleteRule = ADMIN;
    app.save(c);
  } catch (e) { console.log("[admin-rules] sensitive_words 放宽失败: " + e); }

  // users：管理员可改任意用户（置 verified/official/isAdmin/封禁字段）；list/view/create/delete 不动
  try {
    const c = app.findCollectionByNameOrId("users");
    c.updateRule = "id = @request.auth.id || " + ADMIN;
    c.manageRule = ADMIN;
    app.save(c);
  } catch (e) { console.log("[admin-rules] users 放宽失败: " + e); }

  // posts：管理员可删任意帖（内容巡查/举报处置）；update 不动（无编辑需求，最小授权）
  try {
    const c = app.findCollectionByNameOrId("posts");
    c.deleteRule = "authorId = @request.auth.id || " + ADMIN;
    app.save(c);
  } catch (e) { console.log("[admin-rules] posts delete 放宽失败: " + e); }

  // comments：管理员可删任意评论；down 还原 1792528003 收紧后原文（含空串前缀守卫）
  try {
    const c = app.findCollectionByNameOrId("comments");
    c.deleteRule = "(@request.auth.id != '' && authorId = @request.auth.id) || " + ADMIN;
    app.save(c);
  } catch (e) { console.log("[admin-rules] comments delete 放宽失败: " + e); }
}, (app) => {
  // down：精确还原各集合原规则（出处逐条标注）
  try {
    const c = app.findCollectionByNameOrId("reports");
    c.listRule = "@request.auth.id != '' && reporterId = @request.auth.id"; // 1792528005 L46
    c.viewRule = "@request.auth.id != '' && reporterId = @request.auth.id"; // 1792528005 L47
    c.updateRule = null;                                                     // 1792528005 L49
    app.save(c);
  } catch (e) { /* 集合不存在 */ }

  try {
    const c = app.findCollectionByNameOrId("sensitive_words");
    c.listRule = null; c.viewRule = null; c.createRule = null; c.updateRule = null; c.deleteRule = null; // 1792528006 L32-36
    app.save(c);
  } catch (e) { /* 集合不存在 */ }

  try {
    const c = app.findCollectionByNameOrId("users");
    c.updateRule = "id = @request.auth.id"; // 1792343522 L60
    c.manageRule = null;                     // 原无 manageRule
    app.save(c);
  } catch (e) { /* 集合不存在 */ }

  try {
    const c = app.findCollectionByNameOrId("posts");
    c.deleteRule = "authorId = @request.auth.id"; // 1792343522 L49
    app.save(c);
  } catch (e) { /* 集合不存在 */ }

  try {
    const c = app.findCollectionByNameOrId("comments");
    c.deleteRule = "@request.auth.id != '' && authorId = @request.auth.id"; // 1792528003 L385
    app.save(c);
  } catch (e) { /* 集合不存在 */ }
});
