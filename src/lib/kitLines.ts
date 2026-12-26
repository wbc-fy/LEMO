import type { Kit } from "./types";
import kotobukiya from "./kotobukiyaLines.json" with { type: "json" };

type Product = Pick<Kit,"brand"|"name"|"sourceUrl"|"productNo"|"aliases"|"productType"|"grade">;

// 寿屋的商品常只写角色名。用官网分类页的商品编号确定系列，不把商店编号当成品番。
const seriesByProduct = new Map<string,string>();
for (const [line, ids] of Object.entries(kotobukiya)) {
  for (const id of ids) if (!seriesByProduct.has(id)) seriesByProduct.set(id,line);
}

// 官方名称没有“高达”的已核对机体，不能仅凭 HG 或比例判断。
const gunplaNumbers = new Set(["2898622","2845058","2815193","2825364","2836582","2815163","2845053","2780468","2805079","2836519","2794161","2794159","2815148","2773842","2773840","2794142","2783959","2805106","2773826","2773833","2783936","2762140","2773818","2784363","2801712","2773793","2773792","2762148","2762135","2762133","2753047"]);

const lines: Record<string,Record<string,RegExp>> = {
  "小T":{"龙纹镖局":/龙纹镖局|龍紋鏢局|DP-H0[12]/i,"铁啸":/铁啸|鉄嘯|Iron Roars|C\.A\.T-0[24]/i},
  "ZZA Model":{"斗战":/斗战|斗戦/,"GZSS":/GZSS-OX/i,"蓝焰":/蓝焰|CH-01|Blue Flame/i},
  "铭匠传":{"蓝鲸":/蓝鲸|REA-03D/i,"清盛":/清盛/,"逍遥子":/逍遥子/,"天狗判官":/天狗判官/},
  "Sunday Hobby":{"始皇帝":/始皇帝|秦始皇/,"逍遥子":/逍遥子/},
  "SOSKILL":{"流云仙子":/流云仙子|Crane Fairy/i},
  "壹理创玩":{"果宝特攻":/果宝特攻|果寶特攻|Fruity Robo|フルーティーロボ/i,"洛洛历险记":/洛洛历险记|霹雳火|霹靂火|RW-01E/i,"宇宙星神":/宇宙星神|Cosmic Star God/i},
  "伊达斯科技":{"诺姆":/诺姆|Nomes|ノーム/i,"萨拉曼德":/萨拉曼德|Salamander|サラマンダー/i,"144 ULTRA":/144\s*(?:ULTRA|ウルトラ)|希露德/i,"阿斯加德":/阿斯加德|Asgard|アスガルド/i,"瓦尔基里":/瓦尔基里|Valkyrie|ワルキューレ/i},
  "万象聚变":{"TMS":/流星|Meteor|TMS/i,"天启":/天启|天啓|Apocalypse|アポカリプス/i},
  "NUMBER 57":{"傀甲小队":/傀甲小队|Armored Puppet|アーマードパペット/i,"狩人小队":/狩人小队|Man ?Hunter|マンハンター/i},
  "大火鸟制造":{"未来先锋":/未来先锋|ND-01\b/i,"虫机姬":/虫机姬|虫機姫/i},
  "万代":{
    "真骨彫製法":/真骨[雕彫]|Shinkocchou Seihou/i,
    "Holiday Memories":/Holiday Memories/i,"圣斗士星矢":/圣斗士星矢/,"圣战士":/圣战士 Sirbine/i,
    "The Amazing Heroes":/The Amazing Heroes/i,"Art Vignette":/Art Vignette/i,"THEORAMA SOUL":/THEORAMA SOUL/i,
    "Hyokofig":/Hyokofig/i,"MOMETRIA":/MOMETRIA/i,"火影忍者72系列":/火影忍者 72系列/,
    "乔巴机器人":/乔巴机器人/,"福音战士":/福音战士|EVANGELION/i,"宇宙战舰大和号":/宇宙战舰大和号|Space Battleship Yamato/i,
    "圣衣神话":/圣衣神话|Saint Cloth Myth/i,"SYNDUALITY":/SYNDUALITY|Daisyogre/i,"魔神创造传":/魔神创造传/,
    "Grand Ship Collection":/Grand Ship Collection/i,"VIBRATION STARS":/VIBRATION STARS/i,
    "Noir Edge Collection":/Noir Edge Collection/i,"GLITTER&GLAMOURS":/Glitter\s*&\s*Glamours/i,
    "King of Artist":/King of Artist/i,"Battle Record Collection":/Battle Record Collection/i,
    "MAXIMATIC":/MAXIMATIC/i,"Relax time":/Relax time/i,"Memorable Saga":/Memorable Saga/i,
    "30MP":/30MP|30 MINUTES PREFERENCE/i,"HI-METAL R":/HI-METAL R/i,"Grandista":/Grandista/i,"星球大战":/星球大战|Star Wars/i,"龙珠":/龙珠|Dragon Ball/i,"境界战机":/境界战机|境界戦機|Kyoukai Senki/i,"超时空要塞":/超时空要塞|Macross|VF-31[CF]/i,"机动警察":/机动警察|Patlabor/i,"反叛的鲁路修":/反叛的鲁路修|Code Geass|兰斯洛特·阿尔比昂/i,"全金属狂潮":/全金属狂潮|Full Metal Panic/i,"装甲骑兵":/装甲骑兵|VOTOMS/i,"军曹":/军曹|Keroro/i,"超级机器人大战":/超级机器人大战|Super Robot Wars/i},
  "寿屋":{
    "武装神姬":/TYPE DEVIL STRARF|武装神姬/i,"死亡搁浅":/LUDENS|REVERSE TRIKE|Death Stranding|GHOST MECH COFFINS/i,
    "Medabots":/ARC BEETLE|HEAD SCISSORS|METAL BEETLE|Medabots/i,"BellaBot":/Bellabot/i,
    "ToyR!se":/ToyR!se/i,"Nacchin":/Nacchin/i,"ARTIST SUPPORT ITEM":/ARTIST SUPPORT ITEM/i,
    "AMAKUNITECH":/AMAKUNITECH/i,"英雄传说":/英雄传说/,"异度神剑":/异度神剑/,"合金装备":/合金装备|Metal Gear/i,"攻壳机动队":/攻壳机动队|Ghost in the Shell|塔奇克马|HAW206/i,
    "银河英雄传说":/Galactic Empire Forces|Free Planets Alliance/i,"勇者系列":/勇者凯撒|Exkizer|Da-Garn|Mach Superion/i,
    "美少女系列":/美少女系列|BISHOUJO/i,"FRAME MUSIC GIRL":/FRAME MUSIC GIRL/i,"HAND SCALE":/HAND SCALE/i,
    "异度传说":/KOS-MOS|Xenosaga/i,"索斯机械兽":/ZOIDS|Xeno Rex/i,"一击杀虫":/HOIHOI-SAN/i,
    "Muv-Luv":/Muv-Luv|SHIRANUI/i,"斑鸠":/Ikaruga|Ginkei/i,"怒首领蜂":/怒首领蜂|DODONPATI/i,
    "GRANDE SCALE":/GRANDE SCALE/i,"ARTFX":/\bARTFX\b(?! J)/i,"ARTFX J":/\bARTFX J\b/i,"MEGALOMARIA":/MEGALOMARIA/i,"洛克人":/洛克人|Rockman|Mega Man/i,"装甲核心":/装甲核心|Armored Core/i,"骨装机兵":/FRAME ARMS(?! GIRL)/i,"EVA":/Evangelion|福音战士|式波·明日香/i,"变形金刚":/Transformers|变形金刚/i},
  "暗源 JOYTOY":{"战星辰":/战星辰|戦星辰|Battle for the Stars/i,"荷鲁斯之乱":/荷鲁斯之乱|Horus Heresy/i,"战锤40K":/战锤\s*40K|Warhammer (?:40,?000|40K)/i,"暗源战神":/暗源战神|God of War 86/i,"忍者神龟":/忍者神龟|TMNT/i,"拳皇":/拳皇|King of Fighters/i},
  "铁创模型":{"TC 系列":/\bTC[- ]?\d|星恒|星坠|星渊/i},
  "机甲之城":{"焰鹰":/焰鹰|Fire ?Hawk|ZMX-?42/i,"MASX":/MASX-/i},
  "机核工业":{"地卫":/地卫|地衛/,"天卫":/天卫|天衛/},
  "核诚治造":{"ROSADO":/ROSADO|萝莎计划/i,"驳机制":/驳机制|駁機制|Robot Build/i},
  "大漫匠":{"核心晶者":/核心晶者/,"雷霆特遣队":/雷霆特遣队/,"少女前线2":/少女前线2/,"鸣潮":/鸣潮/},
  "CCS Toys":{"铁魄":/铁魄|鉄魄|Mortal Mind/i,"ARTIFACT-X":/ARTIFACT-X/i,"FigScript":/FigScript/i},
  "布鲁可":{"经典版":/经典版|Classic Class/i,"Champion Class":/Champion Class/i,"Action Edition":/Action Edition/i,"Legend Edition":/Legend Edition/i,"Fantasy Edition":/Fantasy Edition/i},
  "52TOYS":{"BEASTBOX":/BEAST\s?BOX/i,"MEGABOX":/MEGA\s?BOX/i,"INFINITYBOX":/INFINITY\s?BOX/i},
  "YOLOPARK":{"AMK PRO":/AMK PRO/i,"AMK Mini":/AMK Mini/i,"AMK":/\bAMK\b(?! (Mini|PRO))/i},
  "FuRyu":{"Trio-Try-iT":/Trio-Try-iT/i,"TENITOL":/TENITOL/i,"BiCute Bunnies":/BiCute Bunnies/i},
  "SEGA":{"Luminasta":/Luminasta/i,"Desktop Cute":/Desktop Cute/i},
  "FREEing":{"figma":/\bfigma\b/i,"B-STYLE":/B-STYLE/i},
  "Tomytec":{"figma":/\bfigma\b/i,"Little Armory":/Little Armory/i},
  "Good Smile Arts Shanghai":{"figma":/\bfigma\b/i,"黏土人":/Nendoroid(?! Doll)|黏土人(?! Doll)/i,"黏土人 Doll":/Nendoroid Doll|黏土人 Doll/i,"POP UP PARADE":/POP UP PARADE/i},
  "孩之宝":{"Studio Series":/Studio Series/i,"Marvel Legends":/Marvel Legends/i,"Transformers Legacy":/Transformers Legacy/i},
  "Max Factory":{"COMBAT ARMORS MAX":/COMBAT ARMORS MAX/i,"PLAMATEA":/PLAMATEA/i,"figma":/\bfigma\b/i,"PLAMAX":/PLAMAX/i,"POP UP PARADE":/POP UP PARADE/i},
  "MegaHouse":{"FigUnity":/FigUnity/i,"Look Up":/look\s?up/i},
  "Medicom Toy":{"MAFEX":/MAFEX/i},
  "Orange Rouge":{"黏土娃":/Nendoroid Doll/i,"黏土人":/Nendoroid(?! Doll)/i},
  "SNAA":{"YR 系列":/YR-\d/i,"圆桌骑士":/圆桌骑士|Round Table Knight/i},
  "Nuke Matrix":{"Cyber Forest":/赛博森林|Cyber Forest/i,"森林的夏天":/森林的夏天/,"雏蜂":/雏蜂/,"限定产品":/限定产品/},
  "冰感工作室":{"虫系列":/虫系列|蟲系列|VERMIN/i},
  "Hot Toys":{"VGM":/Videogame Masterpiece|\bVGM\b/i,"MMS":/MM#|\bMMS\b|Movie Masterpiece/i,"TMS":/TM#|\bTMS\b|Television Masterpiece/i},
  threezero:{"MDLX":/\bMDLX\b/i,"DLX":/\bDLX\b/i,"FigZero":/FigZero/i,"ROBO-DOU":/ROBO-DOU/i,"Premium":/\bPremium\b/i},
  INART:{"1/6 收藏人偶":/1\/6 收藏人偶|1\/6 Collectible Figure/i,"INART Action":/INART Action/i},
  "Good Smile":{"figma":/\bfigma\b/i,"THE合体":/THE\s*合体|THE GATTAI/i,"HELLO! GOOD SMILE":/HELLO! GOOD SMILE/i,"G.S. Collection":/G\.S\. Collection/i,"PLAMATEA":/PLAMATEA/i,"MODEROID":/MODEROID/i,"黏土人":/黏土人(?! Doll)|Nendoroid(?! Doll)/i,"黏土人 Doll":/黏土人 Doll|Nendoroid Doll/i,"POP UP PARADE":/POP UP PARADE/i},
  "核金重构":{"交错战线":/交错战线/,"紫微星":/紫微星|紫薇星|Polestars?/i,"圆桌骑士":/圆桌骑士/,"核心晶者":/核心晶者/,"雷霆特遣队":/雷霆特遣队/,"王者荣耀":/王者荣耀/,"尼尔":/尼尔/,"超限斗神":/超限斗神/},
  "和模线":{"猫狗特攻队":/猫狗特攻队|Meow! Woof! Secret Service/i,"极速猎手":/极速猎手|Speed Hunter|スピード ハンター/i,"无限夺体":/无限夺体|無限奪体/i,"十二神将":/十二神将|十二神將/i,"梅德塔残响":/梅德塔残响|梅德塔殘響|Medta|玖[莲蓮]|Jiu[ -]?Lian/i,"诸神之熵":/NZS-05-3|诸神之熵|神々のエントロピー/i,"超限零点":/超限零点|Over Zero/i,"永劫无间":/永劫无间|Naraka/i,"胜利女神":/胜利女神/,"铁锈蔷薇":/铁锈蔷薇/,"萝莎计划":/萝莎计划|星花/,"蝙蝠侠":/蝙蝠侠/},
  "摩动核":{"星烁级":/星烁级|SP-XH/i,"迅勇级":/迅勇[级級]|BV-XH/i,"赤热五星":/MNP-CR|赤热五星/i,"星甲魂将传":/星甲魂将传|MN[PQ]-(?:BV-)?XH/i,"MNP 拼装":/MNP-(?:BV-)?XH/i,"MNQ 合金":/MNQ-XH/i},
  "酋长大陆":{"超动骑兵":/超动骑兵|维吉兰特|斯塔格/,"锋狼":/锋狼|Fenrir-[AS]/i,"异人":/异人/,"三分钟计划":/三分钟计划|巫术师|3\s*min project/i},
  "藏玩阁":{"变创纪":/帝威|剑羿|罡雷|天啸|破刃|巨犀|异虫小队|变创纪/,"界神之战":/女娲|巴风特|炎帝|须佐之男|奥丁|伏羲|阿努比斯|界神之战/,"机娘":/赛玛瑙|莫菈|^珑(?: |$)/},
  "无限维度":{"复仇女神":/复仇女神/,"核心晶者":/核心晶者/},
  "将魂姬":{"西游战机":/西游战机|西遊戦機/i,"七宗罪":/七宗罪|Seven Deadly Sins/i,"影系列":/影系列|RS-\d/,"解限机":/解限机/,"MG 系列":/MG-\d/,"极次元":/极次元/},
  "模寿":{"机械奔马":/机械奔马|玄龙驰墨/i,"匠心级":/匠心级/i,"先祖效应":/先祖效应|MCT-(E|AP)\d/,"先锋级":/先锋级/,"至臻级":/至臻级|Ultimate Class/i,"至臻X级":/至臻X级/,"卓越级":/卓越级|Excellent Class/i,"精英级":/精英级/},
  "藏道模型":{"巡界使":/巡界使/,"皇家骑士团":/皇家骑士团/,"御魂使":/御魂使/,"四圣兽":/四圣兽/,"白银骑士团":/白银骑士团|CD-SK-/i,"三国":/三国/,"影域众":/影域众/,"和平装备":/和平装备/},
  "御模道":{"A.T.K.GIRL":/A\.?T\.?K\.?\s*GIRL/i,"永恒白昼":/永恒白昼|永遠の白昼|Eternal Daylight/i,"无尽黑夜":/无尽黑夜/,"四圣兽":/四圣兽/,"复仇者联盟":/复仇者联盟/},
  "橘猫工业":{"全金属狂潮":/全金属狂潮|Full Metal Panic|フルメタル・パニック/i,"宇宙骑士":/宇宙骑士|宇宙の騎士|Tekkaman/i,"多用途人形机器人":/多用途人形机器人|Multipurpose Humanoid Robot/i,"QOSMOS":/QOSMOS/i,"SUPER ROBOT HEROES":/SUPER ROBOT HEROES/i,"CODE BEAST":/CODE BEAST/i,"光能使者":/光能使者/},
  "蜗之壳":{"RPG":/RPG-/i,"G.N.PROJECT":/G\.N\.PROJECT/i,"SHELLWORKS":/SHELLWORKS/i,"胜利女神":/胜利女神|NIKKE/i,"米塔":/米塔|MiSide/i},
  "无限新星":{"复仇女神":/复仇女神|Nemesis/i,"RMD":/RMD/i,"UMD":/UMD/,"PMD":/PMD/},
};


// 与模型库共用系列名称。无法归类的兜底项不能被选为全系适配。
export const productLines = [...new Set([
  ...Object.keys(kotobukiya).filter(name => name !== "其他手办").concat("世界树", "FRAME ARTIST").map(name => "寿屋 · " + name),
  ...["高达", "30MS", "30MM", "30MF", "食玩", "S.H.Figuarts", "S.H.MonsterArts", "FiguartsZERO",
    "一番赏", "ROBOT魂", "METAL BUILD", "超合金", "宝可梦", "假面骑士", "Figure-rise"].map(name => "万代 · " + name),
  ...Object.entries(lines).flatMap(([brand, rules]) => Object.keys(rules).map(name => brand + " · " + name)),
])];

export function kitLines(kit:Product):string[] {
  const text=[kit.name,kit.productNo,kit.aliases].filter(Boolean).join(" ").normalize("NFKC");
  if (kit.brand==="万代") {
    if (/食玩|GUNDAM CONVERGE|G[ -]FRAME|BANDAI CANDY|SHODO|MOBILITY JOINT/i.test(text)) return ["食玩"];
    if (/S\.?H\.?\s*Figuarts|\bSHF\b/i.test(text) || lines["万代"]["真骨彫製法"].test(text)) {
      const found=["S.H.Figuarts"];
      if (lines["万代"]["真骨彫製法"].test(text)) found.push("真骨彫製法");
      if (/假面骑士|仮面ライダー|(?:Masked|Kamen) Rider|极狐|Geats|ギーツ|Shadow Moon/i.test(text)) found.push("假面骑士");
      return found;
    }
    if (/S\.H\.MonsterArts/i.test(text)) return ["S.H.MonsterArts"];
    if (/FiguartsZERO/i.test(text)) return ["FiguartsZERO"];
    if (/一番赏|Ichibansho/i.test(text)) return ["一番赏"];
    if (/ROBOT魂|Robot Spirits/i.test(text)) return ["ROBOT魂"];
    if (/METAL BUILD/i.test(text)) return ["METAL BUILD"];
    if (/超合金|Chogokin/i.test(text)) return ["超合金"];
    if (/30 MINUTES SISTERS|\b30MS\b/i.test(text)) return ["30MS"];
    if (/30 MINUTES MISSIONS|\b30MM\b/i.test(text)) return ["30MM"];
    if (/30 MINUTES FANTASY|30MF/i.test(text)) return ["30MF"];
    if (/宝可梦|ポケモン|POK.MON/i.test(text)) return ["宝可梦"];
    if (/假面骑士|仮面ライダー/.test(text)) return ["假面骑士"];
    if (/Figure-rise/i.test(text)) return ["Figure-rise"];
    if (/高达|敢达|钢弹|ガンダム|GUNDAM|GUNPLA|BLACK KNIGHT SQUAD Cal-re|密涅瓦号 LHM-BB01|HG 1\/144 Sigrun|MG 1\/100 老虎|105短剑|HGUC|HGAC|ジーライン・ライトアーマー|G-Fighter|Desultor|Build Strike|FAZZ|(?:OO|00)(?: XN)? Raiser|PMX-003|MURASAME KAI|BOLINOAK-SAMMAHN|Turn X|G-Armor|Mobile GINN|银弹镇压者|Fawn Farsia|短剑L|死亡军团 JDG|RGMGM|曼罗迪|Schwalbe|试作型老虎|卡碧尼|赫尔姆维格|Hashmal|Me02R-M01|TX-ff104|盖雷尔|希古深度武装型|桃桃卡普尔|钢坦克|旗帜式|京宝梵|须佐之男 GNX|沙扎比|村雨改|G-Cannon|M1异端|百炼 阿米达|RE\/100|TMF\/A-|\b(?:STH|YMS|EB|ZGMF|GNX|MSJ|RB)-\d|GQuuuuuuX|ZAKU|扎古|ザク|吉姆|里克大魔|托鲁基斯|Tallgeese|Gelgoog|Zeong|Z['’]Gok|Beguir|Ghirarga|Dilanza|Zowort|Jegan|Geara Doga|Kabakali|Heindree|格雷兹|迪米教练机|里歇尔|钢加农|吉翁|格里姆格德|杰斯塔|巴扎姆|拜亚兰|独角兽版|\b(?:RGM|RGZ|AMX|MSN|MSM|RMS|RX|MS|NRX)-\d/i.test(text) ||
        gunplaNumbers.has(kit.productNo ?? "")) return ["高达"];
  }
  if (kit.brand==="寿屋") {
    if (/YGGDRASIS|世界树|世界樹系列/i.test(text)) return ["女神装置","世界树"];
    const id=kit.sourceUrl?.match(/^https:\/\/kotobukiya-us\.com\/products\/(\d+)$/)?.[1];
    const line=id && seriesByProduct.get(id);
    if (line === "比例手办" && /PUNI☆MOFU/i.test(text)) return ["女神装置",line];
    if (line) return [line];
    if (/MEGAMI DEVICE|女神装置|メガミデバイス|PUNI☆MOFU|BUSTER DOLL/i.test(text)) return ["女神装置"];
    if (/FRAME ARMS[ -]GIRL|机甲少女|フレームアームズ・ガール/i.test(text)) return ["机甲少女"];
    if (/创彩少女庭园|創彩少女庭園|SOUSAI\s*SHOJO\s*TEIEN/i.test(text)) return ["创彩少女庭园"];
    if (/HEXA GEAR|六角机牙|ヘキサギア/i.test(text))
      return /MEGALOMARIA/i.test(text) ? ["MEGALOMARIA","六角机牙"] : ["六角机牙"];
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
