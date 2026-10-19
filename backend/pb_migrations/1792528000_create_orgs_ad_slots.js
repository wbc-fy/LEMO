/// <reference path="../pb_data/types.d.ts" />
/**
 * 批次5①：CMS 种子迁入前置——新建 orgs（官方机构）与 ad_slots（广场侧边广告位）集合。
 *
 * 背景：官方分区此前是纯前端 mock（src/lib/mock/orgs.ts，orgs.ts api 无远程路径），
 *   广场广告位（mockAdSlots）同样无集合。本批把两类内容迁入服务端 CMS：
 *   迁移建集合 → 1792528003 种子灌入 → 前端 api 真实化（远程优先，mock 退居离线回落）。
 *
 * ⚠️ 建表范式铁律（本文件首版踩坑实证，LESSONS §八.11）：new Collection 构造器的
 *   fields 数组只认【普通对象】{name,type,...}——塞字段类实例（new TextField 等）
 *   会被 JSVM 静默丢弃，表建成零业务列，indexes 随即报 "no such column"。
 *   类实例只能在构造后经 collection.fields.add() 追加（follows 迁移 1792441600 范式）。
 *
 * orgs 字段对照前端 Organization 类型（src/lib/types.ts）：
 *   legacyId（=mock id org1..org5，前端 withId 映射）/ slug（/official/[slug] 路由键，
 *   偏唯一索引）/ name / kind（select 四值，对照 config.ts orgKindMeta）/ verified
 *   （身份核验标识，非质量担保）/ intro / cover(json CoverStyle) / announcements
 *   (json [{title,date}]，可空)。
 * ad_slots 字段对照 AdSlot 类型：legacyId(=ads1)/ title / brand / cover(json) / label。
 *
 * 规则：读公开（官方内容本就公开展示）；写 = null（仅超管）——官方内容由种子迁移
 *   与未来的管理端维护，普通用户/登录用户均不可写（与 notifications 批次4 收紧同理）。
 * autodate：created/updated 必加（LESSONS §八.1：缺列则 sort=-created 400 → 静默回落 mock）。
 * down：删除两个集合（种子行随集合丢弃）。
 */

migrate((app) => {
  try {
    app.findCollectionByNameOrId("orgs");
  } catch (e) {
    const orgs = new Collection({
      type: "base",
      name: "orgs",
      listRule: "",
      viewRule: "",
      createRule: null, // 仅超管（官方内容由种子/管理端维护）
      updateRule: null,
      deleteRule: null,
      fields: [
        { name: "legacyId", type: "text" },
        { name: "slug", type: "text", required: true },
        { name: "name", type: "text", required: true },
        { name: "kind", type: "select", maxSelect: 1, values: ["brand", "shop", "studio", "event"], required: true },
        { name: "verified", type: "bool" },
        { name: "intro", type: "text" },
        { name: "cover", type: "json" },
        { name: "announcements", type: "json" },
      ],
      indexes: [
        // slug 是 /official/[slug] 路由键：非空唯一（偏索引范式同 idx_users_handle）
        "CREATE UNIQUE INDEX `idx_orgs_slug` ON `orgs` (`slug`) WHERE `slug` != ''",
        "CREATE INDEX `idx_orgs_legacyId` ON `orgs` (`legacyId`)",
      ],
    });
    orgs.fields.add(new AutodateField({ name: "created", onCreate: true, onUpdate: false }));
    orgs.fields.add(new AutodateField({ name: "updated", onCreate: true, onUpdate: true }));
    app.save(orgs);
  }

  try {
    app.findCollectionByNameOrId("ad_slots");
  } catch (e) {
    const adSlots = new Collection({
      type: "base",
      name: "ad_slots",
      listRule: "",
      viewRule: "",
      createRule: null, // 仅超管（广告位人工配置档期，规范 §05.2）
      updateRule: null,
      deleteRule: null,
      fields: [
        { name: "legacyId", type: "text" },
        { name: "title", type: "text", required: true },
        { name: "brand", type: "text" },
        { name: "cover", type: "json" },
        { name: "label", type: "text" },
      ],
      indexes: [
        "CREATE INDEX `idx_ad_slots_legacyId` ON `ad_slots` (`legacyId`)",
      ],
    });
    adSlots.fields.add(new AutodateField({ name: "created", onCreate: true, onUpdate: false }));
    adSlots.fields.add(new AutodateField({ name: "updated", onCreate: true, onUpdate: true }));
    app.save(adSlots);
  }
}, (app) => {
  try {
    app.delete(app.findCollectionByNameOrId("ad_slots"));
  } catch (e) { /* 不存在则跳过 */ }
  try {
    app.delete(app.findCollectionByNameOrId("orgs"));
  } catch (e) { /* 不存在则跳过 */ }
});
