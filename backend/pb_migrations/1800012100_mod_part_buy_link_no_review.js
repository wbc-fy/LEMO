/// <reference path="../pb_data/types.d.ts" />
/**
 * 作品商品链接改为「保存后立即可点」（2026-12-19 产品口径）。
 *
 * 1800012000 引入了 `buyNeedsReview` 复核位（与店铺外链同口径）；产品确认商品链接
 * 不需要人工闸门，因此删除该列：详情页只要 `buyUrl` 非空就渲染可点击外链。
 *
 * 保留的部分：服务端 https + authority 白名单（`modparts.pb.js`）不变——
 * 「立即可点」不等于放弃协议校验，javascript:/http/userinfo 仍一律 400。
 * 店铺外链（`shops.needsReview`）不受影响，仍由运营核准。
 */
migrate((app) => {
  let parts;
  try { parts = app.findCollectionByNameOrId("mod_parts"); } catch (e) { return; }
  if (parts.fields.getByName("buyNeedsReview")) {
    parts.fields.removeByName("buyNeedsReview");
    app.save(parts);
  }
  const fresh = app.findCollectionByNameOrId("mod_parts");
  if (fresh.fields.getByName("buyNeedsReview")) {
    throw new Error("mod_parts.buyNeedsReview 未删除");
  }
}, (app) => {
  /* down：把复核位加回来（默认 false = 已放行；历史复核状态不回填，因为已不再使用） */
  let parts;
  try { parts = app.findCollectionByNameOrId("mod_parts"); } catch (e) { return; }
  if (!parts.fields.getByName("buyNeedsReview")) {
    parts.fields.add(new BoolField({ name: "buyNeedsReview" }));
    app.save(parts);
  }
});
