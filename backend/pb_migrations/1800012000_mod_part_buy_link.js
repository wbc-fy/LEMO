/// <reference path="../pb_data/types.d.ts" />
/**
 * 作品「单挂商品链接」：每个改件可单独填一条指向具体商品页的 https 外链。
 *
 * 与「设计师店铺」的关系：店铺是作者维度的兜底渠道；商品链接是作品维度的精确入口，
 * 作品页优先展示它。两者可并存，留空即不显示。
 *
 * 安全（R-14 同口径）：`buyUrl` 由作者自维、最终直接进 `<a href>`，协议/authority
 * 白名单与「改链回待复核」在 `modparts.pb.js` 的 create/update 钩子里做（钩子必须
 * 自包含，不能 import 前端或 shopsguard 的判定）；复核位只由服务端写，运营在
 * `/admin → 店铺外链 → 作品商品链接` 核准。
 */
migrate((app) => {
  const parts = app.findCollectionByNameOrId("mod_parts");
  if (!parts.fields.getByName("buyUrl")) parts.fields.add(new TextField({ name: "buyUrl", max: 500 }));
  if (!parts.fields.getByName("buyLabel")) parts.fields.add(new TextField({ name: "buyLabel", max: 40 }));
  if (!parts.fields.getByName("buyNeedsReview")) parts.fields.add(new BoolField({ name: "buyNeedsReview" }));
  app.save(parts);

  const fresh = app.findCollectionByNameOrId("mod_parts");
  for (const name of ["buyUrl", "buyLabel", "buyNeedsReview"]) {
    if (!fresh.fields.getByName(name)) throw new Error("mod_parts." + name + " 未落库");
  }
}, () => {
  /* down：保留列。作者填过的商品链接是数据，回滚代码不应把数据一起删掉。 */
});
