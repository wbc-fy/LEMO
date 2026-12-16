/// <reference path="../pb_data/types.d.ts" />
// 端点是投递凭据，只允许服务端读写。每个设备只保留一个待处理信号。
migrate((app) => {
  const collection = new Collection({
    type: "base", name: "push_devices",
    listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null,
    fields: [
      { name: "endpoint", type: "text", required: true, max: 2048 },
      { name: "revision", type: "text", max: 24 },
      ...["queued", "afterTime", "attempts", "expires"].map(name => ({ name, type: "number", onlyInt: true })),
      { name: "inbox", type: "bool" }, { name: "activity", type: "bool" },
    ],
    indexes: [
      "CREATE UNIQUE INDEX idx_push_endpoint ON push_devices (endpoint)",
      "CREATE INDEX idx_push_due ON push_devices (afterTime,queued) WHERE queued>0",
      "CREATE INDEX idx_push_owner ON push_devices (owner)",
    ],
  });
  collection.fields.add(new RelationField({ name: "owner", collectionId: app.findCollectionByNameOrId("users").id,
    required: true, maxSelect: 1, cascadeDelete: true }));
  app.save(collection);
  const fresh = app.findCollectionByNameOrId("push_devices");
  if (fresh.indexes.length < 3 || !fresh.fields.getByName("revision") || !fresh.fields.getByName("owner"))
    throw new Error("设备订阅表不完整");
}, app => app.delete(app.findCollectionByNameOrId("push_devices")));
