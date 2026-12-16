/// <reference path="../pb_data/types.d.ts" />
migrate(app => {
  const kit = { name:"kit", type:"relation", collectionId:app.findCollectionByNameOrId("kits").id, maxSelect:1, required:true, cascadeDelete:true };
  // 仅超管维护核对过的整盒现货规格。一个版本允许对比多个店铺。
  const sources = new Collection({
    name:"kit_price_sources", type:"base", fields:[
      kit,
      {name:"platform", type:"select", values:["taobao","jd","pinduoduo"], maxSelect:1, required:true},
      ...["item","sku"].map(name => ({name, type:"text", pattern:"^[1-9][0-9]{0,19}$", required:true})),
      {name:"enabled", type:"bool"},
    ],
  });
  sources.addIndex("idx_price_sku", true, "platform,item,sku", "");
  app.save(sources);
  const prices = new Collection({
    name:"kit_prices", type:"base", listRule:"", viewRule:"", fields:[
      {...kit},
      {name:"hour", type:"number", onlyInt:true, required:true, min:1},
      ...["taobao","jd","pinduoduo"].map(name => ({name,type:"number",onlyInt:true,min:0})),
    ],
  });
  prices.addIndex("idx_kit_hour", true, "kit,hour", "");
  app.save(prices);
}, app => {
  for (const name of ["kit_prices","kit_price_sources"]) app.delete(app.findCollectionByNameOrId(name));
});
