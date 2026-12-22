/// <reference path="../pb_data/types.d.ts" />
// 一行是一批照片，独立于藏品的九张展示图。文件下载同样检查可见性。
migrate((app) => {
  const owner = '@request.auth.id != "" && ownerId = @request.auth.id';
  const read = '(' + owner + ') || published = true';
  app.save(new Collection({
    type: "base", name: "owned_albums",
    listRule: read, viewRule: read, deleteRule: owner,
    createRule: owner + ' && model.ownerId = @request.auth.id && @request.auth.isBanned = false',
    updateRule: null,
    fields: [
      { type: "relation", name: "ownerId", collectionId: app.findCollectionByNameOrId("users").id, maxSelect: 1, required: true, cascadeDelete: true },
      { type: "relation", name: "model", collectionId: app.findCollectionByNameOrId("owned_models").id, maxSelect: 1, required: true, cascadeDelete: true },
      { type: "bool", name: "published" },
      { type: "file", name: "photo", required: true, protected: true, maxSelect: 9, maxSize: 5242880,
        mimeTypes: ["image/jpeg", "image/png", "image/webp", "image/avif", "image/gif"], thumbs: ["320x320"] },
      { type: "autodate", name: "created", onCreate: true },
    ],
    indexes: ["CREATE INDEX idx_owned_albums_model ON owned_albums(model, created)", "CREATE INDEX idx_owned_albums_owner ON owned_albums(ownerId)"],
  }));
}, (app) => app.delete(app.findCollectionByNameOrId("owned_albums")));
