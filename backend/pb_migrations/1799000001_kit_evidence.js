/// <reference path="../pb_data/types.d.ts" />
// 复用改件与机体唯一关联。旧行保持空白，不能由历史关联推断已实测。
// updated 由 1793600000 创建。确认主体和实测结论仅由后台维护。
migrate((app) => {
  const links = app.findCollectionByNameOrId("mod_part_kits");
  const fields = { claim: 20, conditions: 240, evidence: 320, verifiedBy: 80,
    verifiedOn: 10, testedEvidence: 320, testedStatus: 20 };
  for (const name of Object.keys(fields)) {
    if (!links.fields.getByName(name)) links.fields.add(new TextField({ name, max: fields[name] }));
  }
  // 每次读取关联时复核父项和机体，避免孤儿行、草稿与下架数据泄露。
  const visible = "@collection.mod_parts.id = partId && @collection.kits.id = kitId && " +
    "(@collection.mod_parts.status = 'published' || " +
    "(@request.auth.id != '' && @collection.mod_parts.authorId = @request.auth.id))";
  links.listRule = visible;
  links.viewRule = visible;
  app.save(links);
}, (app) => {
  const links = app.findCollectionByNameOrId("mod_part_kits");
  for (const name of ["claim", "conditions", "evidence", "verifiedBy", "verifiedOn", "testedEvidence", "testedStatus"]) {
    links.fields.removeByName(name);
  }
  links.listRule = "";
  links.viewRule = "";
  app.save(links);
});
