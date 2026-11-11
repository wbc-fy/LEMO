/// <reference path="../pb_data/types.d.ts" />
/**
 * M1-g 摆位 transform 存储位（2026-11-11）：mod_parts 新增 placement（json，选填）。
 *   - 形状（写入端 PlacementEditor / 读取端 ModPartViewer 共用，schemas.ts 有 zod 镜像）：
 *     { p:[x,y,z], r:[rx,ry,rz]（弧度）, s: 等比缩放, standV: 支架版本 }
 *     standV 进存储是为了支架几何将来换代时能区分旧摆位（PLAN §2 决策11 的
 *     "通用展示支架"是抽象形体，几何可能迭代；不存版本就只能全量重摆）。
 *   - 为什么是 json 列而不是新集合：一件改件只有一个摆位（一对一），建集合等于
 *     为单行造 join；json 列 + zod 镜像 + 读取端 clamp 已够（恶意值由消费端夹住，
 *     写规则本来就是本人——规则管谁能写，消费端管写得多离谱）。
 *   - 选填 + 空默认：没摆过位的存量行 = 无 placement，播放端走"无支架自取景"旧形态。
 *   - 幂等：字段已存在则跳过。
 */
migrate((app) => {
  let collection;
  try {
    collection = app.findCollectionByNameOrId("mod_parts");
  } catch (e) {
    return; // 集合不存在（本条只在 1793600000 之后应用）
  }

  let has = true;
  try {
    has = Boolean(collection.fields.getByName("placement"));
  } catch (e) {
    has = false;
  }
  if (!has) {
    // JSVM 全局是 JSONField（全大写，先例 1792343518）；JsonField 不存在 = ReferenceError
    collection.fields.add(
      new JSONField({
        name: "placement",
      })
    );
  }

  app.save(collection);
});
