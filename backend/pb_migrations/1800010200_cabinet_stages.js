/// <reference path="../pb_data/types.d.ts" />
// 展台只保存有序关联。删除藏品由 PB 清理关联，注销时一并删除展台。
migrate((app) => {
  const stages = new Collection({
    type: "base", name: "cabinet_stages",
    listRule: "", viewRule: "", createRule: null, updateRule: null, deleteRule: null,
    fields: [
      { name: "owner", type: "relation", collectionId: app.findCollectionByNameOrId("users").id, required: true, maxSelect: 1, cascadeDelete: true },
      { name: "items", type: "relation", collectionId: app.findCollectionByNameOrId("owned_models").id, maxSelect: 5 },
    ],
  });
  stages.addIndex("idx_cabinet_stage_owner", true, "owner", "");
  app.save(stages);
}, (app) => {
  app.delete(app.findCollectionByNameOrId("cabinet_stages"));
});
