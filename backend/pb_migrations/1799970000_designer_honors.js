/// <reference path="../pb_data/types.d.ts" />
migrate((app) => {
  const grants = new Collection({
    type: "base", name: "designer_grants",
    listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null,
    fields: [
      { name: "owner", type: "relation", collectionId: app.findCollectionByNameOrId("users").id, required: true, maxSelect: 1, cascadeDelete: true },
      { name: "code", type: "select", required: true, maxSelect: 1, values: ["certified", "original", "engineering", "painting", "mentor", "community", "work"] },
      { name: "part", type: "text" },
      { name: "revision", type: "number", onlyInt: true },
      { name: "issuer", type: "text", required: true },
      { name: "created", type: "autodate", onCreate: true, onUpdate: false },
      { name: "ended", type: "text" },
      { name: "endedBy", type: "text" },
    ],
  });
  grants.addIndex("idx_designer_active", true, "owner,code,part", "ended = ''");
  grants.addIndex("idx_designer_feed", false, "code,created,id", "ended = ''");
  app.save(grants);

  // 管理端也能编辑作品。以字段实际变化为准，互动计数和后台转码不影响收录。
  const fields = "authorId status title intro category license glbKey placement displayBody pieceCount fitText fitScopes effectPhotos coverFocus shopIds rev".split(" ");
  function expire(key) {
    return "UPDATE designer_grants SET ended=strftime('%Y-%m-%dT%H:%M:%fZ','now'), endedBy='system' WHERE code='work' AND ended='' AND part=" + key + ";";
  }
  function trigger(name, event, sql) {
    app.db().newQuery("CREATE TRIGGER honor_" + name + " AFTER " + event + " BEGIN " + sql + " END").execute();
  }
  trigger("edit", "UPDATE ON mod_parts WHEN " + fields.map(f => "OLD."+f+" IS NOT NEW."+f).join(" OR "), expire("OLD.id"));
  trigger("remove", "DELETE ON mod_parts", expire("OLD.id"));
  trigger("link", "INSERT ON mod_part_kits", expire("NEW.partId"));
  trigger("unlink", "DELETE ON mod_part_kits", expire("OLD.partId"));
  trigger("relink", "UPDATE ON mod_part_kits WHEN OLD.partId IS NOT NEW.partId OR OLD.kitId IS NOT NEW.kitId", expire("OLD.partId")+expire("NEW.partId"));
}, (app) => {
  for (const key of ["edit","remove","link","unlink","relink"]) app.db().newQuery("DROP TRIGGER IF EXISTS honor_"+key).execute();
  app.delete(app.findCollectionByNameOrId("designer_grants"));
});
