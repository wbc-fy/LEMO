/// <reference path="../pb_data/types.d.ts" />
// 保留原有规则，额外收紧待审行。撤销迁移不得默默公开未审内容。
migrate(
  (app) => {
    const names = [
      "users",
      "comments",
      "owned_models",
      "virtual_collectibles",
      "owned_albums",
      "collection_sets",
      "shops",
      "cabinet_journals",
      "cabinet_stages",
      "mod_part_kits",
      "owned_model_parts",
    ];
    for (const name of names) {
      const col = app.findCollectionByNameOrId(name);
      col.fields.add(new TextField({ name: "reviewKey", max: 64 }));
      col.addIndex("idx_review_" + name, false, "reviewKey", "reviewKey != ''");
      if (name === "users") {
        col.fields.add(new TextField({ name: "profileProposal", hidden: true, max: 65536 }));
        for (const f of ["avatar", "cover"]) {
          const old = col.fields.getByName(f);
          col.fields.add(
            new FileField({
              name: "pending_" + f,
              hidden: true,
              maxSelect: 1,
              maxSize: old.maxSize,
              mimeTypes: old.mimeTypes,
            }),
          );
        }
      } else if (name !== "cabinet_journals") {
        const owner =
          name === "comments"
            ? "authorId"
            : name === "cabinet_stages"
              ? "owner"
              : name === "owned_model_parts"
                ? "ownedModelId.ownerId"
                : "ownerId";
        for (const key of ["listRule", "viewRule"]) {
          const rule = String(col[key]);
          const gate =
            name === "mod_part_kits"
              ? "@collection.mod_parts.id ?= partId && ((reviewKey = '' && @collection.mod_parts.status ?= 'published') || (@request.auth.id != '' && @collection.mod_parts.authorId ?= @request.auth.id))"
              : "(reviewKey = '' || (@request.auth.id != '' && " + owner + " = @request.auth.id))";
          col[key] = rule ? "(" + rule + ") && " + gate : gate;
        }
      }
      app.save(col);
    }
  },
  (app) => {
    const names = [
      "users",
      "comments",
      "owned_models",
      "virtual_collectibles",
      "owned_albums",
      "collection_sets",
      "shops",
      "cabinet_journals",
      "cabinet_stages",
      "mod_part_kits",
      "owned_model_parts",
    ];
    for (const name of names) {
      const col = app.findCollectionByNameOrId(name);
      if (app.findRecordsByFilter(name, "reviewKey != ''", "", 1, 0).length)
        throw new Error("请先处置所有待审和退回内容，再回退公开审核迁移");
      if (name === "users")
        for (const key of ["profileProposal", "pending_avatar", "pending_cover"])
          col.fields.removeByName(key);
      else if (name !== "cabinet_journals")
        for (const key of ["listRule", "viewRule"]) {
          const at = String(col[key]).lastIndexOf(
            name === "mod_part_kits" ? ") && @collection.mod_parts.id" : ") && (reviewKey = ''",
          );
          col[key] = at >= 0 ? String(col[key]).slice(1, at) : "";
        }
      col.removeIndex("idx_review_" + name);
      col.fields.removeByName("reviewKey");
      app.save(col);
    }
  },
);
