import type { Kit } from "./types";
import kotobukiya from "./kotobukiyaLines.json";

type Product = Pick<Kit,"brand"|"name"|"sourceUrl"|"productNo"|"aliases"|"productType"|"grade">;

// 寿屋的商品常只写角色名。用官网分类页的商品编号确定系列，不把商店编号当成品番。
const seriesByProduct = new Map<string,string>();
for (const [line, ids] of Object.entries(kotobukiya)) {
  for (const id of ids) if (!seriesByProduct.has(id)) seriesByProduct.set(id,line);
}

// 官方名称没有“高达”的已核对机体，不能仅凭 HG 或比例判断。
const gunplaNumbers = new Set(["2898622","2845058","2815193","2825364","2836582","2815163","2845053","2780468","2805079","2836519","2794161","2794159","2815148","2773842","2773840","2794142","2783959","2805106","2773826","2773833","2783936","2762140","2773818","2784363","2801712","2773793","2773792","2762148","2762135","2762133","2753047"]);

const lines: Record<string,Record<string,RegExp>> = {
  "孩之宝":{"Studio Series":/Studio Series/i,"Marvel Legends":/Marvel Legends/i,"Transformers Legacy":/Transformers Legacy/i},
  "Max Factory":{"figma":/\bfigma\b/i,"PLAMAX":/PLAMAX/i,"POP UP PARADE":/POP UP PARADE/i},
  "MegaHouse":{"FigUnity":/FigUnity/i,"Look Up":/look\s?up/i},
  "Medicom Toy":{"MAFEX":/MAFEX/i},
  "Orange Rouge":{"黏土娃":/Nendoroid Doll/i,"黏土人":/Nendoroid(?! Doll)/i},
  "SNAA":{"圆桌骑士":/Round Table Knight/i},
  "Nuke Matrix":{"Cyber Forest":/Cyber Forest/i},
  "冰感工作室":{"虫系列":/虫系列|蟲系列|VERMIN/i},
  "Hot Toys":{"VGM":/Videogame Masterpiece|\bVGM\b/i,"MMS":/MM#|\bMMS\b|Movie Masterpiece/i,"TMS":/TM#|\bTMS\b|Television Masterpiece/i},
  threezero:{"MDLX":/\bMDLX\b/i,"DLX":/\bDLX\b/i,"FigZero":/FigZero/i,"ROBO-DOU":/ROBO-DOU/i,"Premium":/\bPremium\b/i},
  INART:{"1/6 收藏人偶":/1\/6 收藏人偶|1\/6 Collectible Figure/i,"INART Action":/INART Action/i},
  "Good Smile":{"G.S. Collection":/G\.S\. Collection/i,"PLAMATEA":/PLAMATEA/i,"MODEROID":/MODEROID/i,"黏土人":/黏土人(?! Doll)|Nendoroid(?! Doll)/i,"黏土人 Doll":/黏土人 Doll|Nendoroid Doll/i,"POP UP PARADE":/POP UP PARADE/i},
  "核金重构":{"圆桌骑士":/圆桌骑士/,"核心晶者":/核心晶者/,"雷霆特遣队":/雷霆特遣队/,"王者荣耀":/王者荣耀/,"尼尔":/尼尔/,"超限斗神":/超限斗神/},
  "和模线":{"超限零点":/超限零点/,"永劫无间":/永劫无间/,"胜利女神":/胜利女神/,"铁锈蔷薇":/铁锈蔷薇/,"萝莎计划":/萝莎计划|星花/,"蝙蝠侠":/蝙蝠侠/},
  "摩动核":{"星甲魂将传":/星甲魂将传|MN[PQ]-XH/,"MNP 拼装":/MNP-XH/,"MNQ 合金":/MNQ-XH/},
  "酋长大陆":{"超动骑兵":/超动骑兵|维吉兰特|斯塔格/,"锋狼":/锋狼/,"异人":/异人/,"三分钟计划":/三分钟计划|巫术师/},
  "藏玩阁":{"变创纪":/帝威|剑羿|罡雷|天啸|破刃|巨犀|异虫小队|变创纪/,"界神之战":/女娲|巴风特|炎帝|须佐之男|奥丁|伏羲|阿努比斯|界神之战/,"机娘":/赛玛瑙|莫菈|^珑(?: |$)/},
  "无限维度":{"复仇女神":/复仇女神/,"核心晶者":/核心晶者/},
  "将魂姬":{"影系列":/影系列|RS-\d/,"解限机":/解限机/,"MG 系列":/MG-\d/,"极次元":/极次元/},
  "模寿":{"先祖效应":/先祖效应|MCT-(E|AP)\d/,"先锋级":/先锋级/,"至臻级":/至臻级/,"至臻X级":/至臻X级/,"卓越级":/卓越级/,"精英级":/精英级/},
  "藏道模型":{"四圣兽":/四圣兽/,"白银骑士团":/白银骑士团/,"三国":/三国/,"影域众":/影域众/,"和平装备":/和平装备/},
  "御模道":{"无尽黑夜":/无尽黑夜/,"四圣兽":/四圣兽/,"复仇者联盟":/复仇者联盟/},
  "橘猫工业":{"QOSMOS":/QOSMOS/i,"SUPER ROBOT HEROES":/SUPER ROBOT HEROES/i,"CODE BEAST":/CODE BEAST/i,"光能使者":/光能使者/},
  "蜗之壳":{"胜利女神":/胜利女神|NIKKE/i,"米塔":/米塔|MiSide/i},
  "无限新星":{"RMD":/RMD/,"UMD":/UMD/,"PMD":/PMD/},
};


// 与模型库共用系列名称。无法归类的兜底项不能被选为全系适配。
export const productLines = [
  ...Object.keys(kotobukiya).filter(name => name !== "其他手办").concat("世界树", "FRAME ARTIST").map(name => "寿屋 · " + name),
  ...["高达", "30MS", "30MM", "30MF", "食玩", "S.H.Figuarts", "S.H.MonsterArts", "FiguartsZERO",
    "一番赏", "ROBOT魂", "METAL BUILD", "超合金", "宝可梦", "假面骑士", "Figure-rise"].map(name => "万代 · " + name),
  ...Object.entries(lines).flatMap(([brand, rules]) => Object.keys(rules).map(name => brand + " · " + name)),
];

export function kitLines(kit:Product):string[] {
  const text=[kit.name,kit.productNo,kit.aliases].filter(Boolean).join(" ").normalize("NFKC");
  if (kit.brand==="万代") {
    if (/食玩|GUNDAM CONVERGE|G FRAME|BANDAI CANDY/i.test(text)) return ["食玩"];
    if (/S\.H\.Figuarts/i.test(text)) return ["S.H.Figuarts"];
    if (/S\.H\.MonsterArts/i.test(text)) return ["S.H.MonsterArts"];
    if (/FiguartsZERO/i.test(text)) return ["FiguartsZERO"];
    if (/一番赏|Ichibansho/i.test(text)) return ["一番赏"];
    if (/ROBOT魂|Robot Spirits/i.test(text)) return ["ROBOT魂"];
    if (/METAL BUILD/i.test(text)) return ["METAL BUILD"];
    if (/超合金|Chogokin/i.test(text)) return ["超合金"];
    if (/30 MINUTES SISTERS|30MS/i.test(text)) return ["30MS"];
    if (/30 MINUTES MISSIONS|30MM/i.test(text)) return ["30MM"];
    if (/30 MINUTES FANTASY|30MF/i.test(text)) return ["30MF"];
    if (/宝可梦|ポケモン|POK.MON/i.test(text)) return ["宝可梦"];
    if (/假面骑士|仮面ライダー/.test(text)) return ["假面骑士"];
    if (/Figure-rise/i.test(text)) return ["Figure-rise"];
    if (/高达|敢达|ガンダム|GUNDAM|GUNPLA/i.test(text) ||
        gunplaNumbers.has(kit.productNo ?? "")) return ["高达"];
  }
  if (kit.brand==="寿屋") {
    if (/YGGDRASIS|世界树|世界樹系列/i.test(text)) return ["女神装置","世界树"];
    const id=kit.sourceUrl?.match(/^https:\/\/kotobukiya-us\.com\/products\/(\d+)$/)?.[1];
    const line=id && seriesByProduct.get(id);
    if (line) return [line];
    if (/MEGAMI DEVICE|女神装置|メガミデバイス|PUNI☆MOFU|BUSTER DOLL/i.test(text)) return ["女神装置"];
    if (/FRAME ARMS GIRL|机甲少女/i.test(text)) return ["机甲少女"];
    if (/创彩少女庭园|創彩少女庭園|SOUSAISHOJOTEIEN/i.test(text)) return ["创彩少女庭园"];
    if (/HEXA GEAR|六角机牙/i.test(text)) return ["六角机牙"];
    if (/ARCANADEA|阿尔卡纳蒂亚/i.test(text)) return ["阿尔卡纳蒂亚"];
    if (/MARUTTOYS/i.test(text)) return ["MARUTTOYS"];
    if (/D-STYLE/i.test(text)) return ["D-STYLE"];
    if (/\bHMM\b/i.test(text)) return ["HMM"];
    if (/FRAME ARTIST/i.test(text)) return ["FRAME ARTIST"];
    if (/OSHI WORKS/i.test(text)) return ["OSHI WORKS"];
    if (/Q VILLAGE/i.test(text)) return ["Q VILLAGE"];
  }
  const found=Object.entries(lines[kit.brand ?? ""] ?? {}).filter(([,rule])=>rule.test(text)).map(([line])=>line);
  return found.length ? found : ["其他系列"];
}

export function lineCounts(kits:Product[]) {
  const counts = new Map<string,number>();
  for (const kit of kits) for (const line of kitLines(kit)) counts.set(line,(counts.get(line) ?? 0)+1);
  const priority=["女神装置","世界树","创彩少女庭园","机甲少女","阿尔卡纳蒂亚","高达","食玩"];
  const rank=(line:string)=>line==="其他系列"?100:priority.includes(line)?priority.indexOf(line):50;
  return [...counts].sort(([a,n],[b,m])=>rank(a)-rank(b) || m-n || a.localeCompare(b,"zh-CN"));
}
