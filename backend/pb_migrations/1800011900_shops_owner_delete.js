/// <reference path="../pb_data/types.d.ts" />
/**
 * 我的店铺（/me/shops）：放开店主删除自己名下的店铺外链。
 *
 * 背景：`shops.deleteRule` 自建表起一直是 null（仅超管），设计师新建店铺的入口上线后，
 * 加错/建错的一条只能找运营删，「自己维护店铺外链」的闭环不成立。
 *
 * 规则只放行本人行（他人删=/404，不泄露存在性）；封禁账号由
 * `shopsguard.pb.js` 的 delete 钩子拦（与 create/update 同口径）。
 *
 * 关联清理：被删店铺在 `mod_parts.shopIds` 里的引用由 PocketBase 删除流程摘除；
 * 读端本身也按「现存店铺 ∩ 作品选择」过滤，即使有残留 id 也不会渲染不存在的店。
 */
migrate((app) => {
  let shops;
  try { shops = app.findCollectionByNameOrId("shops"); } catch (e) { return; }
  shops.deleteRule = "@request.auth.id != '' && ownerId = @request.auth.id";
  app.save(shops);
  const fresh = app.findCollectionByNameOrId("shops");
  const want = "@request.auth.id != '' && ownerId = @request.auth.id";
  if (String(fresh.deleteRule) !== want) {
    throw new Error("shops.deleteRule 未落库: " + String(fresh.deleteRule));
  }
}, (app) => {
  let shops;
  try { shops = app.findCollectionByNameOrId("shops"); } catch (e) { return; }
  shops.deleteRule = null;
  app.save(shops);
});
