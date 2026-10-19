/// <reference path="../pb_data/types.d.ts" />
/**
 * 批次4②补丁：notifications 规则补 `@request.auth.id != ''` 前置。
 *
 * 实测坑（REST 验证脚本抓到）：仅 `ownerId = @request.auth.id` 对**匿名请求**
 * 不是 403 而是把 @request.auth.id 解析成空串当普通过滤条件 → 存量无主行
 * （ownerId=""，历史演示数据）对所有人可见。规则要表达"必须先登录"时，
 * 显式 `@request.auth.id != ''` 不可省（PB 对该子句求值为假时直接 403，
 * 而不是继续拼过滤）。与批次2 业务集合 createRule 的既有写法一致。
 *
 * list/view："" 匿名 → 403；登录 → 只见 ownerId=本人 的行。
 * down：还原为 1792441601 的规则串。
 */
const RULE = "@request.auth.id != '' && ownerId = @request.auth.id";
const PREV = "ownerId = @request.auth.id";

migrate((app) => {
  let col;
  try {
    col = app.findCollectionByNameOrId("notifications");
  } catch (e) {
    return;
  }
  let changed = false;
  if (col.listRule !== RULE) { col.listRule = RULE; changed = true; }
  if (col.viewRule !== RULE) { col.viewRule = RULE; changed = true; }
  if (changed) app.save(col);
}, (app) => {
  let col;
  try {
    col = app.findCollectionByNameOrId("notifications");
  } catch (e) {
    return;
  }
  col.listRule = PREV;
  col.viewRule = PREV;
  app.save(col);
});
