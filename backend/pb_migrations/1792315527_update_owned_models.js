/// <reference path="../pb_data/types.d.ts" />
/**
 * v0.3.0 展柜实体收藏：状态四值化 + 入手价格字段
 *   - status 枚举：五值（stash/building/done/sealed/display）
 *       → 四值（display/reserved/stash/done，收藏展示居首）
 *   - 新增 price（number，入手价格/元，选填）
 *   - 存量行迁移：building(制作中)→stash(堆积中)、sealed(未开封)→display(收藏展示)
 *     （与前端 src/lib/schemas.ts normalizeCabinetStatus 同一映射规则）
 * serve 启动时自动执行（PocketBase 按文件名时间戳顺序应用 pb_migrations）。
 */
migrate((app) => {
  const collection = app.findCollectionByNameOrId("owned_models");

  // 1) status 枚举收窄为四值
  const status = collection.fields.getByName("status");
  if (status) {
    status.values = ["display", "reserved", "stash", "done"];
  }

  // 2) 新增入手价格字段（幂等：已存在则跳过）
  let hasPrice = true;
  try {
    hasPrice = Boolean(collection.fields.getByName("price"));
  } catch (e) {
    hasPrice = false;
  }
  if (!hasPrice) {
    collection.fields.add(new NumberField({ name: "price" }));
  }

  app.save(collection);

  // 3) 存量行旧状态归一（单行失败不阻塞其余）
  const remap = [
    ["building", "stash"],
    ["sealed", "display"],
  ];
  for (const pair of remap) {
    const from = pair[0];
    const to = pair[1];
    let rows = [];
    try {
      rows = app.findRecordsByFilter("owned_models", 'status = "' + from + '"', "", 0, 0);
    } catch (e) {
      continue; // 无匹配行/查询失败：跳过
    }
    for (const r of rows) {
      if (!r) continue;
      r.set("status", to);
      try {
        app.save(r);
      } catch (e) {
        /* 单行失败跳过 */
      }
    }
  }
}, (app) => {
  // down：恢复五值枚举（best-effort）。
  // price 列与已归一的存量行不回滚——新值无法反推旧值（stash 分不清原堆积/制作中）。
  const collection = app.findCollectionByNameOrId("owned_models");
  const status = collection.fields.getByName("status");
  if (status) {
    status.values = ["stash", "building", "done", "sealed", "display"];
  }
  return app.save(collection);
})
