import notes from "./kitProductNotes.json" with { type: "json" };
import type { Kit } from "./types";
import { kitTitle } from "./kitText";

// 2026-12-18 参照厂商及零售商商品页整理。商品细节限定厂商与完整原名，不能沿用到限定色或后续版本。
export type CatalogNote = Note & { brand: string; name: string };
type Note = { text: string; url: string };
const bandai = (code: string) => "https://www.bandaispirits.co.jp/products/search/detail.php?grp_id=5325&prd_id=" + code;
const products = new Map<string, Note>([
  ...Object.entries(notes),
  ["核金重构/红莲 Padma", {
    url: "https://www.bilibili.com/opus/1155745136397778946",
    text: "红莲是一款 1/9 包胶可动模型，战术头盔带有磁控灯效。她既能手持红莲之刃近战，也能搭配弓射破甲弹摆出远程攻击的姿势。",
  }],
  ["和模线/超限零点 拳击手 巴奇", {
    url: "https://www.bilibili.com/video/BV1xAn3zkEqt/",
    text: "巴奇是《超限零点》里的拳击手，按 1/10 比例拼好后约高 21 厘米。套件里有拳击手专用战袍，还可以通过另购的模块化配件扩展为四臂或六臂形态。",
  }],
  ["酋长大陆/标准型锋狼", {
    url: "https://www.bilibili.com/video/BV1mhqyB8Eey/",
    text: "标准型锋狼的关节主要采用 POK 材料。武器包括三把长枪、一把手枪和一把战术匕首，可以在持长枪警戒和拔刀近战的造型之间切换。",
  }],
  ["酋长大陆/哨兵异人", {
    url: "https://www.bilibili.com/video/BV1NcJW6bEGc/",
    text: "哨兵异人用两枚不同的头雕表现两种状态。替换头部就能在哨兵模式与杀戮模式之间切换，展示时可以分别搭配站岗警戒和向前突袭的姿势。",
  }],
  ["万代/RG 1/144 #01 RX-78-2 高达", {
    url: bandai("4543112632807000"),
    text: "2010 年推出的这款 RX-78-2 是 RG 系列的开篇之作。约 12.5 厘米高的机身内采用预先成型的可动骨架，组装时能看到关节如何在狭小空间里活动。",
  }],
  ["万代/MG 1/100 RX-78-2 Gundam Ver 2.0", {
    url: bandai("4543112555205000"),
    text: "MG 2.0 追求电视动画里的初代高达轮廓。核心战机折叠成核心模块时，座椅会随之转向正面。装入机身后，模型仍能转腰和俯仰。",
  }],
  ["万代/PG Unleashed 1/60 RX-78-2 Gundam", {
    url: bandai("4573102607652000"),
    text: "这款 1/60 初代高达可以打开多处装甲舱盖，展示骨架和内部机械。银色、哑光和铬色等不同表面处理配合金属零件与蚀刻贴片，让打开的装甲内外呈现不同质感。",
  }],
  ["万代/HG 1/144 RX-78-2 高达 G40 工业设计版", {
    url: bandai("4573102581839000"),
    text: "如果把 18 米高的高达当成现实中的工业产品来设计，它会是什么样子？G40 由工业设计师奥山清行参与设计，团队借助三维模型检验机体结构，再将这套设计缩小到 1/144。",
  }],
  ["万代/MG 自由高达 Ver.2.0", {
    url: bandai("4549660048831000"),
    text: "这款 1/100 自由高达重新设计了骨架和外甲。屈肘时手臂能伸缩，大腿装甲也会滑动。展开背翼和光束炮，就能摆出《机动战士高达 SEED》中的全弹发射姿态。",
  }],
  ["万代/RG 自由高达", {
    url: bandai("4543112716255000"),
    text: "RG 版以 1/144 比例还原自由高达，参考真实机械的构造重新刻画了翼面。光束步枪可以挂在盾牌上，机翼则能在高机动和全弹发射两种姿态之间切换。",
  }],
  ["万代/HGCE 自由高达", {
    url: bandai("4543112967275000"),
    text: "这款 1/144 自由高达采用腹部双关节，肩膀可以大幅抬起，适合摆出扭腰挥剑的动作。两把光束军刀还能首尾相连，组成双头武器。",
  }],
  ["万代/MGEX 强袭自由高达", {
    url: bandai("4573102633682000"),
    text: "MGEX 版的看点是藏在装甲下的金色骨架。万代用三种特殊加工、两种金属色成型和蚀刻贴片做出不同的金属质感，再透过装甲间隙和红色透明件露出内部结构。",
  }],
  ["万代/RG 强袭自由高达", {
    url: "https://gundam-official.com/product/pbd-2211988",
    text: "这款 1/144 强袭自由高达用金色成型件表现机体骨架，背翼内部则用了金色电镀件。展开机翼后，两种金色在光线下会呈现不同的光泽。",
  }],
  ["万代/MG 强袭自由高达", {
    url: bandai("4543112480835000"),
    text: "这款《机动战士高达 SEED DESTINY》的强袭自由高达采用联动式背翼，每片机翼还能滑动伸展。弯曲膝盖时，大腿外甲会随之移动，两支光束步枪也能组合成长步枪。",
  }],
  ["万代/HG 1/144 ガンダムアシュタロン", {
    url: bandai("4580886844555000"),
    text: "阿斯塔隆高达是《机动新世纪高达 X》中弗罗斯特兄弟的弟弟奥尔巴驾驶的机体。两侧巨钳可以直接展开和收拢，换上部分零件后还能变为 MA 形态。光束长矛另有弩形态。",
  }],
  ["万代/Macross Delta HG #12 VF-31E Siegfried (Chuck Mustang Custom) 1/100 Scale Model Kit", {
    url: bandai("4573102725462000"),
    text: "这架 VF-31E 来自《超时空要塞 Δ》，是查克·马斯坦古驾驶的变形战机。HG 版用替换部分零件的方式简化变形过程，可以展示战斗机、半人形和人形三种形态。",
  }],
  ["寿屋/FRAME ARMS GIRL GOURAI-KAI Ver.2 SAMURAI Form", {
    url: "https://www.kotobukiya.co.jp/product/detail/p4934054035830/",
    text: "武士形态以轰雷改 Ver.2 为基础，换用专属配色，搭配扩展装甲 G 和武士长刀。套件还附有玛特利亚的腿部零件，用来装上武士风格的护胫。",
  }],
  ["Good Smile/黏土人 2498 葬送的芙莉莲 辛美尔", {
    url: "https://www.goodsmile.com/ja/product/57430/%E3%81%AD%E3%82%93%E3%81%A9%E3%82%8D%E3%81%84%E3%81%A9%2B%E3%83%92%E3%83%B3%E3%83%A1%E3%83%AB",
    text: "《葬送的芙莉莲》中的勇者辛美尔带着剑和苍月草花冠登场。换上自信、惆怅或闭眼的表情，既可以摆出他爱耍帅的一面，也可以让他静静戴着花冠。",
  }],
  ["Good Smile/黏土人 2925 初音未来 深海少女版", {
    url: "https://www.goodsmile.com/ja/product/1139829/%E3%81%AD%E3%82%93%E3%81%A9%E3%82%8D%E3%81%84%E3%81%A9%2B%E5%88%9D%E9%9F%B3%E3%83%9F%E3%82%AF%2B%E6%B7%B1%E6%B5%B7%E5%B0%91%E5%A5%B3Ver.",
    text: "造型取自音乐人ゆうゆ的歌曲《深海少女》MV。换上坐姿下半身，初音就能坐在珊瑚椅上，再配合纯真、流泪和微笑三种表情，重现歌曲中不同的情绪。",
  }],
  ["Good Smile/黏土人 2768 初音未来 十面埋伏版", {
    url: "https://www.goodsmile.com/ja/product/62211/%E3%81%AD%E3%82%93%E3%81%A9%E3%82%8D%E3%81%84%E3%81%A9%2B%E5%88%9D%E9%9F%B3%E3%83%9F%E3%82%AF%2B%E5%8D%81%E9%9D%A2%E5%9F%8B%E4%BC%8FVer.",
    text: "这款初音未来以画师 Rei 的《十面埋伏》为原型。琵琶与飞燕点明了画作的主题，凛然、寂寞和祈祷三种表情则让同一身装束呈现不同的神态。",
  }],
  ["Good Smile/黏土人 初音未来 葛饰北斋联动版 (Rella)", {
    url: "https://www.goodsmile.com/ja/product/1144442/%E3%81%AD%E3%82%93%E3%81%A9%E3%82%8D%E3%81%84%E3%81%A9%2B%E5%88%9D%E9%9F%B3%E3%83%9F%E3%82%AF%2B%E8%91%9B%E9%A3%BE%E5%8C%97%E6%96%8E%E3%82%B3%E3%83%A9%E3%83%9CVer.%2BRella%2B",
    text: "这款黏土人取材于葛饰北斋与初音未来的联动企划，采用画师 Rella 的设计。让初音拿起画笔，再换上侧目微笑或吐舌的表情，就能摆出俏皮的作画姿势。",
  }],
]);

const guide = "https://satellite.bandai-hobby.net/For_Oversea_Customer/images/pdf/GNC_web_2023.pdf#page=5";
const gunpla: Partial<Record<NonNullable<Kit["grade"]>, Note>> = {
  HG: { url: guide, text: "HG 系列重视拼装的易上手程度，收录的机体种类也多。可以挑选同一作品、同一比例的机体，组合成剧中的对战场面。" },
  MG: { url: guide, text: "MG 系列用 1/100 比例刻画机械细节。拼装时可以留意关节周围的零件，看看外甲如何为机体活动留出空间。" },
  RG: { url: guide, text: "RG 系列把机体当作真实机械来设计，通过细分的配色、表面质感与关节结构，在较小的尺寸下表现机械层次。" },
};

// 背景介绍只谈原作或系列，避免把示例商品的配件、尺寸、特典套用到其他款式。
const background: [RegExp, string, string][] = [
  [/^永劫无间 岳山 应龙号 (典藏版|通贩版)$/, "https://www.yjwujian.cn/news/update/20240702/33456_1164405.html", "应龙号是《永劫无间》与机械设计师大河原邦男合作打造的原创机甲。游戏中，岳山装备奥义特效挂饰「2674·赤徽」后，就能化身应龙号。"],
  [/^(?!.*GQuuuuuuX).*\bRX-78-2\b/i, "https://gundam-official.com/news/i/special-series/ms-pb/special-series_ms-pb_20100722_486p", "原作中的 RX-78-2 由阿姆罗·雷驾驶，隶属地球联邦军。机体设定全长 18 米，标志性武器包括光束步枪和两把光束军刀。"],
  [/初音未来|Hatsune Miku/i, "https://piapro.net/pages/character/", "初音未来最初是歌声合成软件的封面角色。创作者为她写歌、绘制形象，也让她从电脑屏幕走上了虚拟歌手的演唱会舞台。"],
  [/草薙京|Kyo Kusanagi/i, "https://game.snk-corp.co.jp/official/nbc/museum/kof/index.html", "草薙京继承了能操纵火焰的草薙流古武术。他的家族曾参与封印大蛇，八神庵则是他的宿敌。"],
  [/二阶堂红丸/, "https://game.snk-corp.co.jp/official/nbc/museum/kof/index.html", "红丸擅长把雷电与腿技结合起来。从《拳皇 ’94》开始，他和草薙京既是并肩出战的队友，也是彼此较劲的对手。"],
  [/赛马娘|Umamusume/i, "https://umamusume.jp/about", "《赛马娘》的角色以真实赛马为原型。她们在特雷森学园训练，赢得比赛后还能站上胜利演唱会的中心位置。"],
  [/^(?:葬送的芙莉莲 )?芙莉莲(?: |$)|\bFrieren OSHI WORKS$/i, "https://frieren-anime.jp/character/chara_group1/1-1/", "芙莉莲是活了上千年的精灵魔法使。她曾与勇者一行人击败魔王，如今与菲伦和休塔尔克一起前往灵魂安眠之地。"],
  [/^黏土娃|^黏土人 Doll|^Nendoroid Doll/i, "https://www.goodsmile.com/ja/nendoroiddoll", "黏土娃沿用黏土人的头部尺寸，把身体调整到方便穿布制服装的比例。可动素体让换装和调整姿势都成为展示的一部分。"],
  [/^(黏土人|Nendoroid) (?!Basic\b)/i, "https://www.goodsmile.com/ja/aboutnendoroids", "黏土人把角色缩成大头小身的比例，表情是造型的重点。这个系列通过替换脸部和手脚零件，让同一个角色演出不同的小场景。"],
  [/^figma\b/i, "https://www.figma.jp/ja/brandproduct/figma", "figma 希望让可动人偶在静止时也保留雕像的线条。调整姿势时，可以从侧面观察四肢轮廓与关节的衔接。"],
  [/^MODEROID\b/i, "https://www.goodsmile.info/ja/moderoid/", "MODEROID 系列通过分色板件和预涂装零件来还原原作配色。喜欢改造的玩家还可以在拼好后追加涂装和细节。"],
  [/^PLAMATEA\b/i, "https://corporate.goodsmile.com/ja/news/3221/", "PLAMATEA 是 Good Smile 与 Max Factory 合作推出的可动拼装系列，以人物角色为主。组装完成后，可以用姿势表现角色的性格。"],
  [/^HELLO! GOOD SMILE\b/i, "https://www.goodsmile.com/ja/product/60360/HELLO%2BGOOD%2BSMILE%2B%E3%83%87%E3%82%A4%E3%83%93%E3%83%83%E3%83%89", "HELLO! GOOD SMILE 采用简化的头身比例。系列利用头部左右转动，让并排展示的角色也能互相对视。"],
  [/^POP UP PARADE\b/i, "https://www.goodsmile.com/en/product/8950/POP%2BUP%2BPARADE%2BPopp", "POP UP PARADE 汇集了不同动画和游戏的角色。常规款多在 17 至 18 厘米左右，方便把来自不同作品的角色放在同一层展示。"],
  [/^S\.H\.Figuarts\b/i, "https://tamashiiweb.com/item_brand/shfiguarts/", "S.H.Figuarts 在手掌大小的可动人偶上结合造型、关节和涂装。展示时可以先摆出角色的招牌动作，再微调视线和重心。"],
  [/^METAL BUILD\b/i, "https://tamashiiweb.com/item_brand/metal_build/", "METAL BUILD 将合金玩具的结构与设计师对原作的重新演绎结合起来。对照动画设定，能看出轮廓和机械细节上的变化。"],
  [/^一番赏 /, "https://www.bandaispirits.co.jp/story/002/", "一番赏是万代推出的角色抽奖系列，每张签都对应奖品。同一主题往往有多个赏级，收藏时可对照赏级和主题名区分版本。"],
  [/^30MM\b/i, "https://bandai-a.akamaihd.net/corp/press/100000781632363.pdf#page=2", "30MM 把量产机的改装作为玩法核心。系列采用共通的关节结构，方便在不同机体之间换装部件，搭配出自己的武装方案。"],
  [/^30MS\b/i, bandai("4573102685629000"), "30MS 将脸部、发型和身体拆分成不同的选配单元。玩家可以从角色的表情和发型入手，再搭配另售的身体与装备。"],
  [/^RMZ-\d/i, "https://www.takaratomy.co.jp/products/tsparkofficial/realize/rmz027_dibison_thoma/", "索斯机械兽的 REALIZE MODEL 系列采用 1/100 比例，在方便组装和陈列的同时，着重表现机械兽关节的动作。"],
  [/\bOSHI WORKS\b/i, "https://company.kotobukiya.co.jp/news/news-11826/", "寿屋推出 OSHI WORKS 的出发点是让玩家更容易收齐喜爱的角色，选角范围和入手价格都是这个系列的设计重点。"],
];

const kotobukiya: Record<string, Note> = {
  "机甲少女": { url: "https://shop.kotobukiya.co.jp/shop/g/g4934054130269/", text: "机甲少女源自寿屋的机器人系列「骨装机兵」。以轰雷为例，岛田文金把柳濑敬之设计的机器人重新画成少女，让原本的机体结构成为角色身上的装甲。" },
  "女神装置": { url: "https://www.kotobukiya.co.jp/title/megamidevice/", text: "在女神装置的世界里，玩家让约 14 厘米高的自律型机器人对战。系列以浅井真纪设计的素体为基础，不同设计师再为角色赋予各自的外观。" },
  "创彩少女庭园": { url: "https://www.kotobukiya.co.jp/blog4/sousaishojoteien/article/detail/2/", text: "创彩少女庭园把普通女孩的日常生活作为拼装题材。陈列时可以从穿搭、表情和姿势入手，给角色设计一幕校园日常。" },
  "阿尔卡纳蒂亚": { url: "https://www.kotobukiya.co.jp/title/arcanadea/", text: "阿尔卡纳蒂亚的故事把现实、异世界和虚拟世界交织在一起。角色造型里的奇幻元素正是这个世界观的一部分。" },
  "六角机牙": { url: "https://www.kotobukiya.co.jp/product/detail/p4934054109302/", text: "六角机牙的改装玩法建立在六角形接口上。六边形的结构让玩家能按 60 度的间隔改变连接方向，重新安排部件的位置。" },
};

export function kitReference(kit: Kit, lines: string[], entry?: CatalogNote): (Note & { label: string; specific?: boolean }) | undefined {
  if (kit.intro && /[一-龥]/.test(kit.intro)) return;
  if (entry && entry.brand === kit.brand && entry.name === kit.name) {
    return { text: entry.text, url: entry.url, specific: true, label: "单品介绍来源" };
  }
  const product = products.get(kit.brand + "/" + kit.name);
  if (product) return { ...product, specific: true, label: "单品介绍来源" };

  const title = kitTitle(kit.name);
  const match = background.find(([pattern]) => pattern.test(kit.name) || pattern.test(title));
  if (match) return { text: match[2], url: match[1], label: "背景资料来源" };

  if (kit.brand === "万代" && lines.includes("高达") && kit.grade && kit.productType === "拼装") {
    const grade = gunpla[kit.grade];
    if (grade) return { ...grade, label: "系列介绍来源" };
  }
  if (kit.brand === "寿屋") {
    const line = lines.find(key => Object.hasOwn(kotobukiya, key));
    if (line) return { ...kotobukiya[line], label: "系列介绍来源" };
  }
}
