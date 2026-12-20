/// <reference path="../pb_data/types.d.ts" />
migrate(
  (app) => {
    const admin = "@request.auth.isAdmin = true";
    const text = (name, max = 80, required = false) => ({
      name,
      type: "text",
      max,
      required,
    });
    const create = (name, rule, fields, indexes = []) => {
      const c = new Collection({
        name,
        type: "base",
        listRule: rule,
        viewRule: rule,
        createRule: null,
        updateRule: null,
        deleteRule: null,
        fields: [
          ...fields,
          { name: "created", type: "autodate", onCreate: true },
        ],
      });
      for (const index of indexes) c.addIndex(...index);
      app.save(c);
      return c;
    };
    const defs = create(
      "kit_tag_definitions",
      "",
      [text("code"), text("label"), text("category")],
      [["idx_kt_code", true, "code", ""]],
    );
    // 固定首版词典，后续扩词走增量迁移。
    const dictionary = [
      ["color.7ea2_8272", "红色", "color"],
      ["color.6a59_8272", "橙色", "color"],
      ["color.9ec4_8272", "黄色", "color"],
      ["color.7eff_8272", "绿色", "color"],
      ["color.84dd_8272", "蓝色", "color"],
      ["color.7d2b_8272", "紫色", "color"],
      ["color.9ed1_8272", "黑色", "color"],
      ["color.767d_8272", "白色", "color"],
      ["color.7070_8272", "灰色", "color"],
      ["color.7c89_8272", "粉色", "color"],
      ["color.91d1_8272", "金色", "color"],
      ["color.94f6_8272", "银色", "color"],
      ["color.68d5_8272", "棕色", "color"],
      ["color.6c99_8272", "沙色", "color"],
      ["color.9752_8272", "青色", "color"],
      ["color.900f_660e_4ef6", "透明件", "color"],
      ["color.8ff7_5f69", "迷彩", "color"],
      ["color.91d1_5c5e_611f", "金属感", "color"],
      ["color.6e10_53d8_8272", "渐变色", "color"],
      ["style.79d1_5e7b", "科幻", "style"],
      ["style.519b_4e8b", "军事", "style"],
      ["style.5199_5b9e", "写实", "style"],
      ["style.673a_68b0", "机械", "style"],
      ["style.5947_5e7b", "奇幻", "style"],
      ["style.53e4_98ce", "古风", "style"],
      ["style.548c_98ce", "和风", "style"],
      ["style.54e5_7279", "哥特", "style"],
      ["style.8d5b_535a_670b_514b", "赛博朋克", "style"],
      ["style.5de5_4e1a_98ce", "工业风", "style"],
      ["style.53ef_7231", "可爱", "style"],
      ["style.82f1_6c14", "英气", "style"],
      ["style.6e05_51b7", "清冷", "style"],
      ["style.751c_7f8e", "甜美", "style"],
      ["style.7aef_5e84", "端庄", "style"],
      ["style.5a01_4e25", "威严", "style"],
      ["style.mature", "御姐", "style"],
      ["body.9ad8_6311", "高挑", "body"],
      ["body.7ea4_7ec6", "纤细", "body"],
      ["body.5706_6da6", "圆润", "body"],
      ["body.5a07_5c0f", "娇小", "body"],
      ["body.957f_817f", "长腿", "body"],
      ["body.5bbd_80a9", "宽肩", "body"],
      ["body.539a_91cd", "厚重", "body"],
      ["armor.heavy", "重装甲", "armor"],
      ["armor.8f7b_88c5_7532", "轻装甲", "armor"],
      ["armor.5916_9aa8_9abc", "外骨骼", "armor"],
      ["armor.9aa8_67b6_5916_9732", "骨架外露", "armor"],
      ["armor.72ec_773c", "独眼", "armor"],
      ["armor.517d_578b", "兽型", "armor"],
      ["armor.591a_8db3", "多足", "armor"],
      ["armor.5c65_5e26", "履带", "armor"],
      ["armor.7fc5_8180", "翅膀", "armor"],
      ["weapon.76fe_724c", "盾牌", "weapon"],
      ["weapon.957f_67aa", "长枪", "weapon"],
      ["weapon.6b65_67aa", "步枪", "weapon"],
      ["weapon.greatsword", "巨剑", "weapon"],
      ["weapon.53cc_5200", "双刀", "weapon"],
      ["weapon.70ae_51fb", "炮击", "weapon"],
      ["armor.80cc_5305", "背包", "armor"],
      ["armor.5c16_523a", "尖刺", "armor"],
      ["armor.5934_76d4", "头盔", "armor"],
      ["outfit.517d_8033", "兽耳", "outfit"],
      ["outfit.732b_8033", "猫耳", "outfit"],
      ["outfit.5154_8033", "兔耳", "outfit"],
      ["outfit.5973_4ec6", "女仆", "outfit"],
      ["outfit.5236_670d", "制服", "outfit"],
      ["outfit.77ed_88d9", "短裙", "outfit"],
      ["outfit.957f_88d9", "长裙", "outfit"],
      ["outfit.773c_955c", "眼镜", "outfit"],
      ["body.5fae_7b11", "微笑", "body"],
      ["body.4e25_8083", "严肃", "body"],
      ["body.5706_8138", "圆脸", "body"],
      ["body.5c16_8138", "尖脸", "body"],
      ["body.5a03_5a03_8138", "娃娃脸", "body"],
      ["hair.twintails", "双马尾", "hair"],
      ["hair.9a6c_5c3e", "马尾", "hair"],
      ["hair.957f_53d1", "长发", "hair"],
      ["hair.77ed_53d1", "短发", "hair"],
      ["hair.9f50_5218_6d77", "齐刘海", "hair"],
      ["hair.9ed1_53d1", "黑发", "hair"],
      ["hair.white", "白发", "hair"],
      ["hair.silver", "银发", "hair"],
      ["hair.84dd_53d1", "蓝发", "hair"],
      ["hair.7d2b_53d1", "紫发", "hair"],
      ["hair.7c89_53d1", "粉发", "hair"],
      ["hair.7eff_53d1", "绿发", "hair"],
      ["hair.7ea2_53d1", "红发", "hair"],
      ["hair.91d1_53d1", "金发", "hair"],
      ["hair.68d5_53d1", "棕发", "hair"],
      ["armor.8d85_53d8_5f62", "超变形", "armor"],
      ["eyes.red", "红瞳", "eyes"],
      ["eyes.84dd_77b3", "蓝瞳", "eyes"],
      ["eyes.7eff_77b3", "绿瞳", "eyes"],
      ["eyes.5f02_8272_77b3", "异色瞳", "eyes"],
      ["weapon.6d6e_6e38_70ae", "浮游炮", "weapon"],
      ["category.mecha_girl", "机娘", "category"],
      ["category.673a_7532", "机甲", "category"],
      ["category.624b_529e", "手办", "category"],
    ];
    for (const [code, label, category] of dictionary) {
      const row = new Record(defs);
      row.set("code", code);
      row.set("label", label);
      row.set("category", category);
      app.save(row);
    }
    const base = () => [
      {
        name: "kit",
        type: "relation",
        collectionId: app.findCollectionByNameOrId("kits").id,
        maxSelect: 1,
        required: true,
        cascadeDelete: true,
      },
      text("edition", 80, true),
    ];
    create(
      "kit_tag_decisions",
      "",
      [...base(), text("head"), text("payload", 64000)],
      [["idx_kt_edition", true, "kit,edition", ""]],
    );
    create(
      "kit_tag_proposals",
      admin + ' || (@request.auth.id != "" && owner = @request.auth.id)',
      [
        ...base(),
        text("owner"),
        text("status"),
        text("target"),
        text("payload", 2000),
        text("note", 300),
        text("image", 512),
      ],
      [
        [
          "idx_kt_pending",
          true,
          "kit,edition,owner,target",
          "status='pending'",
        ],
      ],
    );
    create(
      "kit_tag_audits",
      admin,
      [
        ...base(),
        text("actor"),
        text("action"),
        text("proposal"),
        text("before", 64000),
        text("after", 64000),
        text("reason", 300),
        text("previous"),
      ],
      [["idx_kt_history", false, "kit,created", ""]],
    );
  },
  (app) => {
    for (const name of [
      "kit_tag_audits",
      "kit_tag_proposals",
      "kit_tag_decisions",
      "kit_tag_definitions",
    ]) {
      const c = app.findCollectionByNameOrId(name);
      if (
        name !== "kit_tag_definitions" &&
        app.findRecordsByFilter(c, "id != ''", "", 1, 0).length
      )
        throw Error("请先归档标签记录");
      app.delete(c);
    }
  },
);
