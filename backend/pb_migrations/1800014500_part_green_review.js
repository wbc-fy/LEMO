/// <reference path="../pb_data/types.d.ts" />
// 只给新提交版本派单，既有待审作品继续由管理员处理。回退不改已预扣账本。
migrate(
  (app) => {
    const parts = app.findCollectionByNameOrId("mod_parts");
    parts.fields.add(new TextField({ name: "aiTicket", hidden: true, max: 64 }));
    parts.addIndex("idx_ai_mod_parts", false, "aiTicket", "aiTicket != ''");
    app.save(parts);
  },
  (app) => {
    const parts = app.findCollectionByNameOrId("mod_parts");
    parts.removeIndex("idx_ai_mod_parts");
    parts.fields.removeByName("aiTicket");
    app.save(parts);
  },
);
