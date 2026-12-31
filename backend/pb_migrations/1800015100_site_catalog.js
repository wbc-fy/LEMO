/// <reference path="../pb_data/types.d.ts" />
// 归属与可见性独立。下架保留本站原行和关联，不能把共享外键占位误作可编辑档案。
// 只扩展原触发器的型号条件。既有楼层、可见性和编号唯一约束全部保留。
function scopeComments(app,forward) {
  const row = new DynamicModel({sql:""});
  app.db().newQuery("SELECT sql FROM sqlite_master WHERE type='trigger' AND name='lemo_comments_target_guard'").one(row);
  const original = "id = NEW.kitRecord AND id = NEW.postId";
  const scoped = "id = NEW.kitRecord AND (id = NEW.postId OR (siteCatalog=1 AND siteRetired=0 AND 'kit:' || id = NEW.postId))";
  const from = forward ? original : scoped;
  if (row.sql.split(from).length !== 2) throw Error("型号评论约束不匹配");
  app.db().newQuery("DROP TRIGGER lemo_comments_target_guard").execute();
  app.db().newQuery(row.sql.replace(from,forward ? scoped : original)).execute();
}
migrate(app => {
  const kits = app.findCollectionByNameOrId("kits");
  kits.fields.add(new BoolField({name:"siteRetired"}));
  app.save(kits);
  scopeComments(app,true);
}, app => {
  if (app.findRecordsByFilter("comments","targetType='kit' && postId~'kit:'","",1,0).length)
    throw Error("仍有本站型号评论，不能回退原标识约束");
  scopeComments(app,false);
  if (app.findRecordsByFilter("kits","siteRetired=true","",1,0).length)
    throw Error("仍有下架型号，不能回退至不识别下架标记的版本");
  const kits = app.findCollectionByNameOrId("kits");
  kits.fields.removeByName("siteRetired");
  app.save(kits);
});
