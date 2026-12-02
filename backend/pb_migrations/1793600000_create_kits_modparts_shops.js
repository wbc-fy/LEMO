/// <reference path="../pb_data/types.d.ts" />
/**
 * M0-a（PLAN v2 §5）：改件索引四实体建表——kits / mod_parts / mod_part_kits / shops。
 *
 * 设计定稿见 docs/planning/PLAN.md §2-7/12/13 与 2026-11-01 王睿批准的字段表：
 *   - kits 只存事实字段（名称/厂商/等级/比例），**零 3D 文件**——IP 干净的落点；
 *   - mod_parts 的 glbKey 是 **OSS 对象键（text），不是文件字段**——大文件不进
 *     pb_data 的硬约束（[[上传文件存储硬约束]] / OPERATIONS 异地备份整卷推 OSS）；
 *     效果图 effectPhotos 走 PB 文件字段（≤5MB/张、thumbs 与 posts 同款，
 *     rclone storage/ 同步链路现成）；
 *   - 改件×机体 多对多走链接表 mod_part_kits（text-ID + SQL 唯一索引，follows 范式；
 *     本仓不用 PB RelationField 的既有约定）；
 *   - 设计师不建集合：= users 行 + 现成 official 标志（PLAN 决策 1）。
 *
 * 规则：读公开；写 = null（仅超管）——M0 数据由运营手工灌入，录入界面在 M1。
 *   mod_parts 的 hidden 行对游客不可见：list/view 规则里带 isAdmin 豁免
 *   （游客 @request.auth 为 null，路径取值恒 false，无需判空）。
 *
 * 建表铁律（LESSONS §八.11）：new Collection 的 fields 只认普通对象；
 *   类实例（FileField/AutodateField）一律构造后 fields.add() 追加。
 * 不进 setup.mjs REQUIRED_COLLECTIONS（14 个闸门文案钦定，纯运营侧新集合同款豁免）。
 */

migrate((app) => {
  try {
    app.findCollectionByNameOrId("kits");
  } catch (e) {
    const kits = new Collection({
      type: "base",
      name: "kits",
      listRule: "",
      viewRule: "",
      createRule: null,
      updateRule: null,
      deleteRule: null,
      fields: [
        { name: "legacyId", type: "text" },
        { name: "name", type: "text", required: true },
        { name: "brand", type: "text" },
        { name: "grade", type: "select", maxSelect: 1, values: ["HG", "MG", "RG", "PG", "MGEX", "other"] },
        { name: "scale", type: "text" },
        { name: "intro", type: "text" },
      ],
      indexes: [
        "CREATE UNIQUE INDEX `idx_kits_name` ON `kits` (`name`) WHERE `name` != ''",
        "CREATE INDEX `idx_kits_legacyId` ON `kits` (`legacyId`)",
      ],
    });
    kits.fields.add(new AutodateField({ name: "created", onCreate: true, onUpdate: false }));
    kits.fields.add(new AutodateField({ name: "updated", onCreate: true, onUpdate: true }));
    app.save(kits);
  }

  try {
    app.findCollectionByNameOrId("mod_parts");
  } catch (e) {
    const modParts = new Collection({
      type: "base",
      name: "mod_parts",
      // hidden 行只对本地的运营管理员可见（游客 @request.auth 为 null → 路径恒 false）
      listRule: '(status = "published") || (@request.auth.isAdmin = true)',
      viewRule: '(status = "published") || (@request.auth.isAdmin = true)',
      createRule: null,
      updateRule: null,
      deleteRule: null,
      fields: [
        { name: "legacyId", type: "text" },
        { name: "authorId", type: "text", required: true },
        { name: "title", type: "text", required: true },
        { name: "intro", type: "text" },
        { name: "glbKey", type: "text" },
        { name: "license", type: "select", maxSelect: 1, values: ["online", "display", "original"], required: true },
        { name: "status", type: "select", maxSelect: 1, values: ["published", "hidden"], required: true },
      ],
      indexes: [
        "CREATE INDEX `idx_mod_parts_authorId` ON `mod_parts` (`authorId`)",
        "CREATE INDEX `idx_mod_parts_status` ON `mod_parts` (`status`)",
        "CREATE INDEX `idx_mod_parts_legacyId` ON `mod_parts` (`legacyId`)",
      ],
    });
    // 效果图：与 posts.photo 同款口径（5MB/张、图片 MIME 白名单、双档缩略图）；
    // maxSelect=6 是 PLAN §3-6 的定稿数字，改上限 = 本行 + config.ts uploadConfig
    // 侧新常量两处同步（迁移只增不改）。
    modParts.fields.add(
      new FileField({
        name: "effectPhotos",
        maxSelect: 6,
        maxSize: 5242880,
        mimeTypes: ["image/jpeg", "image/png", "image/gif", "image/webp", "image/avif"],
        thumbs: ["640x0", "1080x0"],
        protected: false,
      })
    );
    modParts.fields.add(new AutodateField({ name: "created", onCreate: true, onUpdate: false }));
    modParts.fields.add(new AutodateField({ name: "updated", onCreate: true, onUpdate: true }));
    app.save(modParts);
  }

  try {
    app.findCollectionByNameOrId("mod_part_kits");
  } catch (e) {
    const links = new Collection({
      type: "base",
      name: "mod_part_kits",
      listRule: "",
      viewRule: "",
      createRule: null,
      updateRule: null,
      deleteRule: null,
      fields: [
        { name: "partId", type: "text", required: true },
        { name: "kitId", type: "text", required: true },
      ],
      indexes: [
        "CREATE UNIQUE INDEX `idx_mod_part_kits_part_kit` ON `mod_part_kits` (`partId`, `kitId`)",
        "CREATE INDEX `idx_mod_part_kits_kitId` ON `mod_part_kits` (`kitId`)",
      ],
    });
    links.fields.add(new AutodateField({ name: "created", onCreate: true, onUpdate: false }));
    links.fields.add(new AutodateField({ name: "updated", onCreate: true, onUpdate: true }));
    app.save(links);
  }

  try {
    app.findCollectionByNameOrId("shops");
  } catch (e) {
    const shops = new Collection({
      type: "base",
      name: "shops",
      listRule: "",
      viewRule: "",
      createRule: null,
      updateRule: null,
      deleteRule: null,
      fields: [
        { name: "legacyId", type: "text" },
        { name: "ownerId", type: "text", required: true },
        { name: "platform", type: "select", maxSelect: 1, values: ["xianyu", "taobao", "wechat", "other"], required: true },
        { name: "url", type: "text", required: true },
        { name: "label", type: "text" },
      ],
      indexes: [
        "CREATE INDEX `idx_shops_ownerId` ON `shops` (`ownerId`)",
        "CREATE INDEX `idx_shops_legacyId` ON `shops` (`legacyId`)",
      ],
    });
    shops.fields.add(new AutodateField({ name: "created", onCreate: true, onUpdate: false }));
    shops.fields.add(new AutodateField({ name: "updated", onCreate: true, onUpdate: true }));
    app.save(shops);
  }
}, (app) => {
  // down：反序删（先链接表，再主表）
  for (const name of ["shops", "mod_part_kits", "mod_parts", "kits"]) {
    try {
      app.delete(app.findCollectionByNameOrId(name));
    } catch (e) { /* 不存在则跳过 */ }
  }
});
