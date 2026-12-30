/// <reference path="../pb_data/types.d.ts" />
// 站外目录只保存分类编号。原有国内关系和备注行不改写。
migrate(app => {
  const links = app.findCollectionByNameOrId("owned_model_parts");
  links.fields.add(new TextField({name:"siteRef", max:20, pattern:"^(part|kit):[a-z0-9]{15}$"}));
  links.removeIndex("idx_owned_model_parts_pk");
  links.addIndex("idx_owned_model_parts_pk", true, "ownedModelId,modPartId,note,siteRef", "");
  app.save(links);
  const kits = app.findCollectionByNameOrId("kits");
  kits.fields.add(new BoolField({name:"siteCatalog"}));
  app.save(kits);
}, app => {
  if (app.findRecordsByFilter("owned_model_parts", "siteRef != ''", "", 1, 0).length ||
      app.findRecordsByFilter("kits", "siteCatalog = true", "", 1, 0).length)
    throw Error("请先归档国际目录关联");
  const links = app.findCollectionByNameOrId("owned_model_parts");
  links.removeIndex("idx_owned_model_parts_pk");
  links.fields.removeByName("siteRef");
  links.addIndex("idx_owned_model_parts_pk", true, "ownedModelId,modPartId,note", "");
  app.save(links);
  const kits = app.findCollectionByNameOrId("kits");
  kits.fields.removeByName("siteCatalog");
  app.save(kits);
});
