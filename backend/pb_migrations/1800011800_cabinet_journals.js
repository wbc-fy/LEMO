/// <reference path="../pb_data/types.d.ts" />
// 独立私有集合。内置列表、单条、展开、写入和订阅均不向普通客户端开放。
migrate(
  (app) => {
    const journals = new Collection({
      type: "base",
      name: "cabinet_journals",
      listRule: null,
      viewRule: null,
      createRule: null,
      updateRule: null,
      deleteRule: null,
      fields: [
        {
          name: "owner",
          type: "relation",
          collectionId: app.findCollectionByNameOrId("users").id,
          required: true,
          maxSelect: 1,
          cascadeDelete: true,
        },
        { name: "version", type: "number", onlyInt: true, min: 1, required: true },
        { name: "payload", type: "text", hidden: true, required: true, max: 25165824 },
        { name: "showcase", type: "text", hidden: true, required: true, max: 25165824 },
      ],
    });
    journals.addIndex("idx_journal_owner", true, "owner", "");
    app.save(journals);
  },
  (app) => {
    app.delete(app.findCollectionByNameOrId("cabinet_journals"));
  },
);
