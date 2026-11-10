/// <reference path="../pb_data/types.d.ts" />
/**
 * M1 审查收口：mod_parts 四条规则补 `@request.auth.id != ''` 前置（幂等）
 *
 * 为什么必须补——本仓已立规且踩过一次的坑（LESSONS §八:462、迁移 1792441603 实证）：
 *   规则里单写 `authorId = @request.auth.id`，对**匿名请求**不是 403，而是把
 *   @request.auth.id 解析成空串当普通过滤条件继续拼 SQL → 存量 authorId="" 的行
 *   对所有人可见、可改、可删。notifications 当年就是这么漏的（历史演示数据 ownerId=""）。
 *   要表达"必须先登录"，显式前置不可省。
 *
 * 1793770001 当初写的四条规则都漏了这个前置。
 *
 * ⚠ 诚实标注可达性：**当前打不穿**。mod_parts.authorId 是 required:true
 *   （1793600000:68），PB 对空值一律 "cannot be blank" 拒收（种子评论那次实证），
 *   而全仓没有任何迁移/脚本直造 mod_parts 行 ⇒ 库里不可能有 authorId="" 的行。
 *   所以本条是**纪律收口**，不是补一个活漏洞：它保证 (a) 与 LESSONS 记录的规则书写
 *   纪律一致，(b) 哪天有人把 required 摘掉、或运营用 SQL 灌了一批无主行时，
 *   这四条规则不会当场变成越权面。
 *
 * 前置只加在"本人"那一支，**不动** `status = "published"` 那一支——游客必须仍能
 * 列出/查看已发布行（把前置写在整个 listRule 最前面 = 游客整表 403，M0 目录当场死）。
 *
 * 幂等：逐条比对，只在串不同时赋值再 save（1793770002 同款写法）。
 * ⚠ 与 scripts/verify-m1.mjs 的规则串断言**两处同步**（那边写死了字面量）。
 * down：还原成 1793770001 的四条串。
 */

const OWN = "@request.auth.id != '' && (authorId = @request.auth.id || @request.auth.isAdmin = true)";
const READ =
  'status = "published" || (@request.auth.id != \'\' && authorId = @request.auth.id) || @request.auth.isAdmin = true';
const PREV_OWN = "authorId = @request.auth.id || @request.auth.isAdmin = true";
const PREV_READ = 'status = "published" || authorId = @request.auth.id || @request.auth.isAdmin = true';

migrate((app) => {
  let collection;
  try {
    collection = app.findCollectionByNameOrId("mod_parts");
  } catch (e) {
    return; // 集合不存在（本条只在 1793600000 之后应用）
  }
  let changed = false;
  if (collection.updateRule !== OWN) { collection.updateRule = OWN; changed = true; }
  if (collection.deleteRule !== OWN) { collection.deleteRule = OWN; changed = true; }
  if (collection.listRule !== READ) { collection.listRule = READ; changed = true; }
  if (collection.viewRule !== READ) { collection.viewRule = READ; changed = true; }
  if (changed) app.save(collection);
}, (app) => {
  let collection;
  try {
    collection = app.findCollectionByNameOrId("mod_parts");
  } catch (e) {
    return;
  }
  collection.updateRule = PREV_OWN;
  collection.deleteRule = PREV_OWN;
  collection.listRule = PREV_READ;
  collection.viewRule = PREV_READ;
  app.save(collection);
});
