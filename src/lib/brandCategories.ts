// 入柜时按厂商业务找品牌。品类可交叉，不作为单款型号的标签，也不限制产品线。
// 依据站内产品线、在库商品和厂商目录维护。新增品牌始终可从全部品牌和搜索找到。
export const brandCategories: Record<string, string[]> = {
  拼装模型: [
    "万代", "寿屋", "摩动核", "无限维度", "核金重构", "和模线", "酋长大陆", "将魂姬", "模寿",
    "御模道", "橘猫工业", "无限新星", "布鲁可", "大火鸟制造", "田宫", "青岛社", "长谷川",
    "富士美", "小号手", "Good Smile", "Doyusha", "Flame Toys", "Max Factory", "MegaHouse",
    "ModoKing", "Morstorm", "Nuke Matrix", "PLUM", "SNAA", "SOSKILL", "Tomytec", "YOLOPARK",
    "WAVE", "拼酷", "机甲之城", "铁创模型", "核诚治造", "机核工业", "壹理创玩", "伊达斯科技",
    "万象聚变", "NUMBER 57", "ZZA Model", "铭匠传", "小T", "Sunday Hobby",
  ],
  机甲: [
    "万代", "摩动核", "寿屋", "藏玩阁", "核金重构", "和模线", "酋长大陆", "无限维度", "模寿",
    "藏道模型", "御模道", "橘猫工业", "无限新星", "冰感工作室", "threezero", "Good Smile",
    "52TOYS", "暗源 JOYTOY", "布鲁可", "大火鸟制造", "孩之宝", "千值练", "青岛社", "长谷川",
    "Action Toys", "Blitzway", "CCS Toys", "Flame Toys", "King Arts", "Max Factory", "MegaHouse",
    "Morstorm", "PLUM", "SNAA", "Takara Tomy", "Toy Notch", "YOLOPARK", "WAVE", "拼酷",
    "机甲之城", "铁创模型", "核诚治造", "机核工业", "壹理创玩", "伊达斯科技", "万象聚变",
    "NUMBER 57", "ZZA Model", "铭匠传", "小T", "Sunday Hobby",
  ],
  机娘: [
    "寿屋", "万代", "将魂姬", "御模道", "核金重构", "蜗之壳", "大火鸟制造", "Nuke Matrix",
    "Good Smile", "橘猫工业", "核诚治造", "HowlingStar", "SOSKILL", "大漫匠", "Max Factory",
  ],
  雕像: [
    "Sideshow", "寿屋", "Beast Kingdom", "Blitzway", "CAPCOM", "Design COCO", "McFarlane Toys",
    "Medicos Entertainment", "MegaHouse", "Square Enix", "Star Ace Toys", "W-Dragon", "海洋堂",
  ],
  手办: [
    "万代", "寿屋", "Good Smile", "Good Smile Arts Shanghai", "Alter", "Aniplex", "APEX",
    "Bear Panda Studio", "BellFine", "CAPCOM", "Claynel", "Design COCO", "FREEing", "FuRyu",
    "Hobby Sakura", "KADOKAWA", "Max Factory", "Medicos Entertainment", "MegaHouse", "Myethos",
    "Orange Rouge", "Phat! Company", "PLUM", "SEGA", "Solarain", "Square Enix", "System Service",
    "TAITO", "Union Creative", "WAVE", "海洋堂", "大漫匠",
  ],
  可动人偶: [
    "万代", "蜗之壳", "海洋堂", "孩之宝", "千值练", "暗源 JOYTOY", "中动玩具", "异次元重工",
    "吞时工作室", "大漫匠", "Hot Toys", "threezero", "INART", "Good Smile", "Good Smile Arts Shanghai",
    "Beast Kingdom", "Boss Fight Studio", "BroToys", "Dasin", "FondJoy", "FREEing", "Fury Toys",
    "Gong", "HASUKI", "Hiya Toys", "Hono Studio", "HowlingStar", "Jada Toys", "King Arts",
    "LINJIHUN", "LPZZ", "Maestro Union", "Max Factory", "McFarlane Toys", "Medicom Toy",
    "Medicos Entertainment", "MegaHouse", "Mezco Toys", "NECA", "Orange Rouge", "Patriot Studio",
    "Playmates", "Ramen Toy", "Romankey", "Sideshow", "Square Enix", "Storm Collectibles",
    "Super7", "Tomytec", "VToys", "核诚治造",
  ],
  兵人: [
    "Hot Toys", "INART", "threezero", "暗源 JOYTOY", "Asmus Toys", "Aug Toys", "Blitzway",
    "Easy & Simple", "HASUKI", "Hono Studio", "I8 Toys", "Master Team", "PlayToy", "Present Toys",
    "Rocket Toys", "Sideshow", "SooSooToys", "Star Ace Toys", "SWToys", "Toys Battalion", "VERYCOOL",
  ],
  变形玩具: [
    "孩之宝", "Takara Tomy", "藏玩阁", "52TOYS", "大火鸟制造", "Action Toys", "Dr. Wu", "DX9",
    "Fans Hobby", "Fans Toys", "Iron Factory", "Magic Square", "Mastermind Creations", "Mechanic Studio",
    "MPH Studio", "Newage", "Pangu", "Unique Toys", "X-Transbots", "万代", "千值练", "Good Smile",
  ],
  车模: [
    "田宫", "青岛社", "富士美", "长谷川", "Maisto", "Welly", "Jada Toys", "Takara Tomy", "Tomytec",
    "Doyusha", "ModoKing", "Ramen Toy", "Hot Toys",
  ],
  军事模型: ["田宫", "小号手", "长谷川", "青岛社", "富士美", "Doyusha", "Tomytec", "拼酷"],
  潮玩盲盒: [
    "52TOYS", "万代", "Funko", "Medicom Toy", "Mighty Jaxx", "Youtooz", "Beast Kingdom", "Hot Toys",
    "Takara Tomy", "海洋堂", "MegaHouse",
  ],
  积木: ["布鲁可", "Keeppley", "Panlos"],
};
