// 只登记目录中的明确制造商，平台、分销商、IP 和产品线不能单独计作厂商。
export const sources = {
  "good": [
    "www.goodsmileus.com",
    "0533/2434/9616",
    "Good Smile US"
  ],
  "kot": [
    "kotobukiya-us.com",
    "0888/1533/7785",
    "寿屋美国官网"
  ],
  "fig": [
    "77figure.com",
    "0652/6989/1301",
    "77figure"
  ],
  "ins": [
    "inshobby.com",
    "0244/0681/8897",
    "INS Hobby"
  ],
  "toy": [
    "toydojo.com",
    "0564/2783/9650",
    "Toy Dojo"
  ],
  "kit": [
    "www.gundamplanet.com",
    "0671/4769/4277",
    "Gundam Planet"
  ],
  "usa": [
    "www.usagundamstore.com",
    "0727/8355",
    "USA Gundam Store"
  ],
  "g2": [
    "g2bgundamstore.com",
    "0666/9769/1351",
    "G2B Gundam Store"
  ],
  "gs": [
    "www.gunplastyle.com",
    "0520/6789/3425",
    "Gunpla Style"
  ],
  "jap": [
    "japan-figure.com",
    "0568/2298/8958",
    "Japan Figure"
  ],
  "gund": [
    "gundam-store.dk",
    "0268/6179/7421",
    "Gundam Store"
  ]
};
const groups = `万代|Bandai|Bandai Hobby|Bandai Spirits|BANDAI SPIRITS: Hobby|BANDAI SPIRITS: Ichibansho|BANDAI SPIRITS: Tamashii Nations|BANDAI SPIRITS: Banpresto|BANDAI: Shokugan|Tamashii Nations|Banpresto
寿屋|Kotobukiya|KOTOBUKIYA US ONLINE
大漫匠|AniMester
壹理创玩|壹理創玩|Yilichuangwan
伊达斯科技|イーダス科学 EDDAS Technology|EDDAS Technology
万象聚变|万象聚変|Wanxiangjubian
NUMBER 57
和模线|和模線（Hemoxian）|和模線|Hemoxian
摩动核|摩動核|Motor Nuclear|摩動核 Motor Nuclear
酋长大陆|酋長大陸|Sheik Mainland
模寿|Moshow|Moshow 模寿
蜗之壳|Snail Shell|蝸之殻スタジオ（スネイルシェルスタジオ）
藏玩阁|Cang Toys|蔵玩閣（Cang-Toys）
藏道模型|CangDao Model|蔵道模型|蔵道模型 CangDao Model|Cangdao
将魂姬|将魂姫 MS General|MS General
御模道|御模道（Eastern Model/E-Model）
橘猫工业|橘猫工業（オレンジキャットインダストリー）
无限维度|Infinite Dimension
无限新星|IN ERA+|IN ERA
Hot Toys|Hot Toys（ホットトイズ）
Good Smile|Good Smile Company
threezero
INART
暗源 JOYTOY|JoyToy|JoyToy Source 暗源|ジョイトイ JoyToy Source|JoyToy Source|ジョイトイ JoyToy
孩之宝|Hasbro
Takara Tomy
布鲁可|Blokees
Good Smile Arts Shanghai
MegaHouse
Max Factory
Mastermind Creations
Newage
52TOYS
Magic Square
FuRyu|FuRyu Corporation
Dr. Wu
SEGA
青岛社|Aoshima
Fans Toys
Funko
TAITO
Iron Factory
FREEing
X-Transbots
Square Enix
中动玩具|ZD Toys|中動玩具（ZD Toys）
SooSooToys
Tomytec
Jada Toys|Jada
Medicos Entertainment|Medicos
Rocket Toys
Dasin
Mechanic Studio
长谷川|Hasegawa
Keeppley
Claynel
Morstorm
Storm Collectibles
SNAA|SNAA Model
机甲之城|Mechanicore|Mechanicore（機甲の城）|機甲の城 Mechanicore
机核工业|Mecha Core Industry|Mecha Core Industry 機核工業
核诚治造|Earnestcore Craft|核誠治造（Earnestcore Craft）
ZZA Model
Sunday Hobby
小T|XiaoT
铭匠传|銘匠伝
铁创模型|鉄創模型
吞时工作室|Tunshi Studio
Hobby Sakura
FondJoy
小号手|Trumpeter
Phat! Company
Solarain
YOLOPARK|YOLOPARK(ヨロパーク)
CAPCOM
Myethos
SWToys
Super7
Union Creative
KADOKAWA
Welly
CCS Toys
Gong
Boss Fight Studio|Boss Fight
Toys Battalion
Present Toys
Panlos
Orange Rouge
Design COCO
Action Toys
Asmus Toys
Easy & Simple
Takara Tomy Arts
I8 Toys
拼酷|Piececool
Youtooz
System Service
海洋堂|Kaiyodo
Medicom Toy|MAFEX
HASUKI
Kyosho
DX9
Fury Toys
APEX|Apex Toys
Hobby Boss
富士美|Fujimi
Aniplex
LPZZ
异次元重工|Degenerator Industry|異次元重工（Degenerator Industry）
Doyusha
千值练|Sentinel
Maestro Union
田宫|Tamiya
大火鸟制造|大火鳥製造
LINJIHUN
Maisto
Re-Ment
SOSKILL
Romankey
Babyface Studio
Fans Hobby
Bear Panda Studio|Bearpanda
Ramen Toy
BroToys
Star Ace Toys|Star Ace
W-Dragon
MPH Studio
VToys
Nottaa Collection
PlayToy
Hono Studio
Patriot Studio
Mezco Toys|Mezco
King Arts
VERYCOOL
Aug Toys
Auldey
HowlingStar
Master Team
ModoKing|創世模王 Modoking
Pop Mart
Toy Notch
AXYTOYS
PLUM|PLUM PMOA
WAVE
BellFine
Sideshow
Blitzway
Unique Toys
Pangu
Playmates
NECA
Flame Toys
Robosen
McFarlane Toys|McFARLANE TOYS 25
Hiya Toys|HIYA
Easy Model
Daban
Beast Kingdom
Alter
Toys Alliance
Diamond Select Toys
Hot Wheels
ThreeA
Mighty Jaxx
Storm Arena
冰感工作室|SexyIce2019|SexyIce|Sexy Ice 2019 Studio
Nuke Matrix|Nuke Matrix（ヌークマトリックス）`.split("\n").map(line=>line.split("|"));
export const brands = groups.map(row=>row[0]);
export const normalize = value => value.normalize("NFKC").toLowerCase().replace(/[\s.・_-]+/gu,"");
const vendors = new Map(groups.flatMap(([name,...aliases])=>[name,...aliases].map(s=>[normalize(s),name])));
export function manufacturer(value, page) {
  // 仅此商品由大漫匠以核金重构品牌发布，其他同店产品仍按原厂商归类。
  if (page === "https://77figure.com/products/animester-polestars-white-model-kit" &&
      normalize(value) === "animester") return "核金重构";
  return vendors.get(normalize(value));
}
export function catalogSource(url) {
  return Object.keys(sources).find(k=>url.startsWith("https://"+sources[k][0]+"/products/") && /^[-a-zA-Z0-9_]+$/.test(url.split("/products/")[1]) && url.split("/products/").length===2);
}
