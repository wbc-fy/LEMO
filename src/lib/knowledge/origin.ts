import { brandName } from "./hobby";

/**
 * 品牌产地：国内 / 海外（2026-12-19）。
 *
 * 为什么单列：用户说「国内」「国产」时是在限定品牌产地，不是一个能拿去搜商品的词。
 * 档案里没有产地字段，把词塞进 any/traits 只会静默落空，最后把万代、寿屋、Good Smile
 * 当成「符合国内」的候选。所以产地必须是独立的硬过滤条件，并且按品牌归一判定。
 *
 * 口径：
 * - 国内 = 中国大陆品牌；港台品牌按海外处理（Hot Toys、千值练等不当作国产）。
 * - 未登记品牌返回 undefined：宁可不认，也不猜。
 * - 只用于检索过滤和回答约束，不写进档案正文/搜索索引（否则「国内」会匹配一切）。
 */
export type Origin = "国内" | "海外";

const domestic = [
  "酋长大陆",
  "摩动核",
  "和模线",
  "核金重构",
  "藏道模型",
  "模寿",
  "将魂姬",
  "蜗之壳",
  "无限维度",
  "无限新星",
  "橘猫工业",
  "藏玩阁",
  "御模道",
  "冰感工作室",
  "异次元重工",
  "壹理创玩",
  "铭匠传",
  "机甲之城",
  "铁创模型",
  "核诚治造",
  "大漫匠",
  "拼酷",
  "中动玩具",
  "布鲁可",
  "暗源 JOYTOY",
  "INART",
  "SNAA",
  "ZZA Model",
  "Nuke Matrix",
  "Mechanic Studio",
  "Hiya Toys",
  "SooSooToys",
  "Toys Battalion",
  "SWToys",
  "Present Toys",
  "Rocket Toys",
  "伊达斯科技",
  "小T",
  "ModoKing",
  "Panlos",
  "Keeppley",
  "FondJoy",
  "Pangu",
  "Dasin",
  "Morstorm",
  "YOLOPARK",
  "大火鸟制造",
  "LINJIHUN",
  "52TOYS",
  "小号手",
  "Patriot Studio",
  "VERYCOOL",
  "Romankey",
  "Bear Panda Studio",
  "Ramen Toy",
  "HowlingStar",
  "Welly",
  "吞时工作室",
];

const foreign = [
  "万代",
  "寿屋",
  "Good Smile",
  "Good Smile Company",
  "Good Smile Arts Shanghai",
  "Max Factory",
  "Alter",
  "MegaHouse",
  "田宫",
  "青岛社",
  "长谷川",
  "富士美",
  "海洋堂",
  "孩之宝",
  "Takara Tomy",
  "Tomytec",
  "Medicom Toy",
  "Medicom",
  "KADOKAWA",
  "Aniplex",
  "FuRyu",
  "SEGA",
  "Orange Rouge",
  "Phat! Company",
  "FREEing",
  "PLUM",
  "WAVE",
  "Union Creative",
  "Hobby Sakura",
  "Claynel",
  "BellFine",
  "Design COCO",
  "Square Enix",
  "CAPCOM",
  "Doyusha",
  "Hot Toys",
  "threezero",
  "千值练",
  "Star Ace Toys",
  "King Arts",
  "Action Toys",
  "Flame Toys",
  "Mezco Toys",
  "NECA",
  "McFarlane Toys",
  "Super7",
  "Boss Fight Studio",
  "Jada Toys",
  "Funko",
  "Sideshow",
  "Playmates",
  "Blitzway",
  "Mighty Jaxx",
  "Beast Kingdom",
  "Maisto",
  "Storm Collectibles",
  "BigBoysToys",
  "Soap Studio",
  "Asmus Toys",
  "Kids Logic",
];

const norm = (value: string) =>
  value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s·_-]/g, "");

const domesticKeys = new Set(domestic.map(norm));
const foreignKeys = new Set(foreign.map(norm));

/** 按品牌名判断产地；别名先按 hobby.ts 的规范名归一。 */
export function brandOrigin(brand: string): Origin | undefined {
  const key = norm(brandName(brand));
  if (domesticKeys.has(key)) return "国内";
  if (foreignKeys.has(key)) return "海外";
  return undefined;
}

/* 「国内价格」「国内能买到吗」问的是渠道和价，不是品牌产地，不能当成硬条件。 */
const availability =
  /国内[^，。；\n]{0,6}(?:买|卖|价|渠道|库存|到货|发货|入手|官网|代理|市场|行情)/;
const clear =
  /(?:不限|都可以|都行|无所谓|随便|不挑)[^，。；\n]{0,8}(?:产地|国内|国产|日系|日本|海外)|(?:产地|国内|国产|日系|日本|海外)[^，。；\n]{0,8}(?:都行|都可以|不限|无所谓|不挑)/;
const negDomestic =
  /(?:不要|别|拒绝|排除|不考虑|不想选|不想要|别给我|别推荐)[^，,。；\n]{0,8}(?:国内|国产|国模|国货)/;
const negForeign =
  /(?:不要|别|拒绝|排除|不考虑|不想选|不想要|别给我|别推荐)[^，,。；\n]{0,8}(?:日本|日系|海外|进口|外国|欧美|美系)/;
const domesticWord = /国产|国模|国货|国内/;
const foreignWord = /日本|日系|海外|进口|外国|欧美|美系/;

/**
 * 从对话里解析本轮仍然生效的产地要求。
 *
 * 逐句扫描、后说的覆盖先说的：这样「国内」能跨轮继承（用户第二轮只说「要机甲，军事风」），
 * 而「产地不限」「国内外都行」会把它清掉。历史只放用户发言，避免把回答里的词当条件。
 */
export function originRequirement(current: string, history = ""): Origin | undefined {
  let origin: Origin | undefined;
  for (const clause of (history + "\n" + current)
    .normalize("NFKC")
    .split(/[。！？；\n]/)) {
    if (!clause.trim()) continue;
    if (clear.test(clause)) {
      origin = undefined;
      continue;
    }
    if (negDomestic.test(clause)) {
      origin = "海外";
      continue;
    }
    if (negForeign.test(clause)) {
      origin = "国内";
      continue;
    }
    if (domesticWord.test(clause) && !availability.test(clause)) {
      origin = "国内";
      continue;
    }
    if (foreignWord.test(clause)) origin = "海外";
  }
  return origin;
}
