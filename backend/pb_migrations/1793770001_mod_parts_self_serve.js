/// <reference path="../pb_data/types.d.ts" />
/**
 * M1-b 改件自助通道开闸（docs/planning/PLAN.md §2 决策 1 / §5 M1）——把 mod_parts 从
 * 「运营手工灌数」改成「设计师自己写」。
 *
 * 三件事：
 *   1. status 枚举加 **draft**（草稿）。为什么不是复用 hidden：hidden 的语义是
 *      运营下架（1793600000 建表注释），和「设计师还没写完」是两回事，混在一列上
 *      PLAN §6 的「上传→发布转化率」就读不出来。存量行不动，未标档只进「全部」。
 *   2. 写规则从 null（仅超管）放宽到**登录本人**：createRule = 任意登录用户——
 *      这是王睿 2026-10-31 定死的决策 1「设计师不设上传门槛，所有用户都能上传模型文件」，
 *      official 只是信任徽章（决策 5 的人工认证），**不能拿来当上传闸门**。
 *      update/delete 限本人 + isAdmin 兜运营处置。
 *   3. 读规则加本人分支：draft 行只对自己和管理员可见，游客恒看不到。
 *
 * ⚠ authorId 是 text 字段、客户端可自带 → 「任意登录用户可 create」这句话在没有
 *   服务端盖身份时等于「任意登录用户可冒名投稿」。因此本迁移必须与
 *   pb_hooks/modparts.pb.js 同批发版（create 强制盖成 @request.auth.id、
 *   update 回滚改走的 authorId）。规则只决定「谁能写」，身份真实性由钩子决定。
 *
 * 幂等写法照 1793686400：select 的 values 与 indexes 都是活视图代理，
 * 改法一律「读成普通数组 → 整体赋回 → app.save(collection)」（push 静默不生效，LESSONS §四）。
 */

migrate((app) => {
  let collection;
  try {
    collection = app.findCollectionByNameOrId("mod_parts");
  } catch (e) {
    return; // 集合不存在（本条只在 1793600000 之后应用）
  }

  /* 1) status 枚举加 draft */
  const statusField = collection.fields.getByName("status");
  if (statusField) {
    const vals = [];
    for (let i = 0; i < statusField.values.length; i++) vals.push(String(statusField.values[i]));
    if (vals.indexOf("draft") === -1) {
      vals.unshift("draft");
      statusField.values = vals;
    }
  }

  /* 2) 写规则 + 3) 读规则 */
  collection.createRule = "@request.auth.id != ''";
  collection.updateRule = "authorId = @request.auth.id || @request.auth.isAdmin = true";
  collection.deleteRule = "authorId = @request.auth.id || @request.auth.isAdmin = true";
  collection.listRule = 'status = "published" || authorId = @request.auth.id || @request.auth.isAdmin = true';
  collection.viewRule = 'status = "published" || authorId = @request.auth.id || @request.auth.isAdmin = true';

  app.save(collection);
}, (app) => {
  let collection;
  try {
    collection = app.findCollectionByNameOrId("mod_parts");
  } catch (e) {
    return;
  }
  /* 回到 1793600000 建表时的口径：读公开 + 写仅超管 */
  const statusField = collection.fields.getByName("status");
  if (statusField) {
    const vals = [];
    for (let i = 0; i < statusField.values.length; i++) {
      const v = String(statusField.values[i]);
      if (v !== "draft") vals.push(v);
    }
    statusField.values = vals;
  }
  collection.createRule = null;
  collection.updateRule = null;
  collection.deleteRule = null;
  collection.listRule = '(status = "published") || (@request.auth.isAdmin = true)';
  collection.viewRule = '(status = "published") || (@request.auth.isAdmin = true)';
  app.save(collection);
});
