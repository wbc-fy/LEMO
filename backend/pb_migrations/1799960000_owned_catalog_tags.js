/// <reference path="../pb_data/types.d.ts" />
// 机体和站内作品沿用 kitId 与 owned_model_parts。外部选品只有目录键，不保存用户输入的网址。
migrate(app => {
  const models = app.findCollectionByNameOrId("owned_models");
  const scopes = app.findCollectionByNameOrId("mod_parts").fields.getByName("fitScopes");
  if (!models.fields.getByName("productLine")) models.fields.add(new SelectField({
    name: "productLine", maxSelect: 1,
    values: Array.from(scopes.values).filter(value => value.split(" · ").length === 2),
  }));
  if (!models.fields.getByName("marketPartIds")) models.fields.add(new JSONField({ name: "marketPartIds", maxSize: 4096 }));
  app.save(models);
}, app => {
  const models = app.findCollectionByNameOrId("owned_models");
  for (const name of ["marketPartIds", "productLine"]) {
    if (models.fields.getByName(name)) models.fields.removeByName(name);
  }
  app.save(models);
});
