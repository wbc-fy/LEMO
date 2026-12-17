// 扩库优先级只影响新候选，不改变已发布商品、图源权限或审核标准。
const domestic = new Set([
  "铭匠传","小T","ZZA Model","Sunday Hobby","SOSKILL","壹理创玩","伊达斯科技","万象聚变","NUMBER 57",
  "核金重构","和模线","酋长大陆","摩动核","模寿","无限维度","无限新星","藏道模型","藏玩阁",
  "将魂姬","御模道","橘猫工业","蜗之壳","暗源 JOYTOY","大火鸟制造","大漫匠","布鲁可","Daban","机甲之城","铁创模型","核诚治造","机核工业",
  "SNAA","CCS Toys","Nuke Matrix","52TOYS","冰感工作室","中动玩具","异次元重工","吞时工作室",
]);
const machineLines = new Set(["小T","ZZA Model","铭匠传","Sunday Hobby","伊达斯科技","万象聚变","NUMBER 57","摩动核","模寿","无限维度","无限新星","藏道模型","酋长大陆","SNAA","机甲之城","机核工业","铁创模型"]);
const later = /Q版公仔|搪胶公仔|美少女手办|黏土人|粘土人|ねんどろいど|Q版手办|Nendoroid|Funko|Youtooz|POP UP PARADE|Q Posket|Look Up|Vinyl Figure|blind ?box|ブラインドボックス|随机款|Figure Box|用\s*合金フレーム|alloy frame (?:model )?kit for|pre assembled alloy frame|盲盒|plush|ぬいぐるみ|驾驶员套装|pilot set|pilot figure|tactical set|accessories|单独驾驶员|手办底座|水贴|水転写|武器包|改件包|配件包|换装包|支架|デカール|オプションパーツ|option (?:parts|set|pack)|(?:weapon|accessory|booster|expansion|effect|upgrade|armor|armour) (?:pack|set|kit)|parts (?:set|only)|body only|head only|display (?:base|stand)|decal|conversion kit|charger|keychain/i;
const girls = /机娘|機娘|メガミデバイス|女神装置|Megami Device|Frame Arms Girl|フレームアームズ・ガール|\b30\s*(?:MS\b|Minutes? Sisters?)|30ミニッツシスターズ|Arcanadea|アルカナディア|阿尔卡纳蒂亚|ATK Girl|A\.T\.K\. GIRL|装甲少女|武装神姫|机甲少女|机械少女|機械少女|(?:mecha|armored|armoured|cyborg|robot) girl|Cyber Forest|雷霆特遣队|铁锈蔷薇|萝莎计划|十二大战|十二大戦|Twelves? War Zodiac|Thunderbolt Squad|Lilly MK3|Rusty Rose|赛博森林|サイバーフォレスト|ファンタジーガール|Ultimate Weapon Girl|Bird Binary|末日机甲|无尽黑夜|武机姬|Raider of Shadow|Fantasy Girl|Rosado/i;
const machines = /机甲|機甲|机器人|機器人|人型兵器|机动战士|機動戦士|高达|敢达|钢弹|ガンダム|ガンプラ|Gundam|Gunpla|Mobile Suit|Zaku|ザク|(?:\b30MM\b|30 Minutes? Missions?)|Frame Arms|フレームアームズ|Hexa Gear|ヘキサギア|Zoids|ゾイド|变形金刚|變形金剛|Transformers|トランスフォーマー|变形机甲|変形ロボ|核心晶者|解限机|星甲魂将|Tekkaman|Gun Buster|Black Getter|光能使者|超限斗神|绛天战甲|应龙号|先祖效应|超动骑兵|锋狼|机动警察|Patlabor|鉄人28号|铁人28号|超合金魂|超时空要塞|Macross|マクロス|装甲核心|Armored Core|アーマード・コア|魔神Z|Mazinger|盖塔机器人|Getter Robo|Voltron|ROBO DOU|ROBO道|MODEROID|Dreadnought|Battlesuit|泰坦机甲|铁魁|Tiekui|(?:EVA|エヴァ)(?:\s*初号機|初号机|[\s-]*(?:unit|0[0-9]))|\b(?:mecha|mech|robot|gokin)\b|ROBOT魂|Metal Build/i;

function titleOf({name="",aliases="",englishName="",info={},page=""}) {
  // 仅取型号、系列与商品路径，不采信介绍中的关联推荐。
  return [name,englishName,aliases,info?.series,page?.split("/").at(-1)].filter(Boolean).join(" ").normalize("NFKC").replace(/[-_]+/g," ");
}

// 人工核实的近期关注对象，属于采集线索，不代表销售排行。到期回到原轮转顺序。
const watch = [
  ["万代", /极狐|極狐|ギーツ|\bGeats\b/i, "极狐", "https://www.bilibili.com/video/BV1eNwPzpE5G/"],
  ["模寿", /先锋级|ヴァンガード級|Vanguard Class|MSF0+1/i, "先锋级", "https://cn.moshowtoys.com/category/popular-news/"],
  ["核金重构", /紫微星|紫薇星|Zi\s*wei|Polestars?/i, "紫微星", "https://www.bilibili.com/video/BV1bwpxz4Ej3/"],
  ["将魂姬", /解限机|Mecha Break|UBP A04S/i, "解限机", "https://www.bilibili.com/opus/1235592267828297753"],
  ["藏道模型", /白银骑士团|白銀騎士団|CD SK 0\d/i, "白银骑士团", "https://post.smzdm.com/p/a5r0k6qk/"],
  ["和模线", /超限零点|超限零點|Over Zero|孤影|Lone Shadow/i, "超限零点", "https://www.bilibili.com/video/BV1X5zGYbEkz/"],
  ["御模道", /卡米拉|Carmilla|カーミラ/i, "卡米拉", "https://www.bilibili.com/video/BV1XScceHEmM/"],
  ["御模道", /妲己|Daji/i, "妲己", "https://www.bilibili.com/video/BV17P7Z6qEAF/"],
  ["摩动核", /戟虎|MNP CR02/i, "戟虎", "https://www.bilibili.com/video/BV133dGBfEKr/"],
  ["SNAA", /圆桌骑士|円卓の騎士|Round Table Knight|SC 010/i, "圆桌骑士", "https://www.bilibili.com/video/BV1VzVw6aE6q/"],
  ["万代", /真骨[雕彫]|Shinkocchou Seihou/i, "真骨彫製法", "https://tamashiiweb.com/item_brand/shinkocchou/"],
];

export function hotTopic(row, today = new Date().toISOString().slice(0,10)) {
  const until = "2027-03-17";
  if(today < "2026-12-17" || today > until || !modelFocus(row)) return;
  const title = titleOf(row);
  if(row.brand==="万代" && !/S\.?H\.?\s*Figuarts|\bSHF\b|真骨[雕彫]|Shinkocchou/i.test(title)) return;
  const hit = watch.find(([brand,pattern])=>brand===row.brand && pattern.test(title));
  if(hit) return {topic:hit[2],source:hit[3],until};
}

export function modelFocus(row) {
  const {brand}=row;
  const title=titleOf(row);
  if(!title.trim() || later.test(brand+" "+title))return null;
  const girl=girls.test(title) ||
    brand==="和模线" && /梅德塔[残殘][响響]|玖[莲蓮]|Jiu\s*Lian|Reverberation of Medta/i.test(title) ||
    brand==="寿屋" && /YGGDRASIS|世界[树樹]|創彩少女庭園|创彩少女庭园|Sousai Shojo Teien|PUNI☆MOFU|Buster Doll/i.test(title) ||
    brand==="将魂姬" && /UBP A04S|UBP R02T|解限机|Mecha Break/i.test(title) ||
    brand==="核金重构" && /紫微星|紫薇星|Polestars?|Zi\s*wei/i.test(title) ||
    brand==="御模道" && /A\.?T\.?K\.?\s*GIRL|妲己|卡米拉|岭王醒狮|Lion Dance/i.test(title) ||
    brand==="Nuke Matrix" && /Callisto|Malkina|Cyclone Hopper|Lightning Beetle|Mad Wolf/i.test(title) ||
    brand==="将魂姬" && /MG \d|RS \d|影系列|极次元|七宗罪|七つの大罪|Sin Series|Seven Deadly Sins|赵云与乘黄|诸葛亮|Zhuge Liang/i.test(title);
  const mech=machines.test(title) || machineLines.has(brand) ||
    brand==="壹理创玩" && /果宝特攻|洛洛历险记|宇宙星神|超兽武装|Fruity Robo|霹靂火|超獣武装/i.test(title) ||
    brand==="和模线" && /猫狗特攻队|Meow! Woof! Secret Service|极速猎手|Speed Hunter/i.test(title) ||
    brand==="核诚治造" && /Robot Build|RB \d/i.test(title) ||
    brand==="藏玩阁" && /变创纪|界神之战|God Sector|War of the God|蚩尤|Chiyou/i.test(title) ||
    brand==="和模线" && /NZS 05 3|诸神之熵|孤影|Lone Shadow|岳龙|Yue Long|Forging Soul|Over Zero|超限零点|Heart Warrior|Boxer Baki|Inputer|Tastier/i.test(title) ||
    ["核金重构","大漫匠"].includes(brand) && /圆桌骑士|Round Table Knight|Crimson Sky Armor|White Dragon Knight/i.test(title);
  if(brand==="万代" && /S\.?H\.?\s*Figuarts|\bSHF\b|真骨[雕彫]|Shinkocchou/i.test(title) &&
     /假面骑士|仮面ライダー|(?:Masked|Kamen) Rider|极狐|ギーツ|Geats|Shadow Moon|影月/i.test(title))
    return {category:"可动人偶",domestic:false};
  if(!girl&&!mech){
    if(brand==="冰感工作室" && /蟲系列|虫系列|\bVERMIN\b|成品|可[动動]人偶|action figure/i.test(title))return {category:"可动人偶",domestic:true};
    if(/\bfigma\b/i.test(title)&&["Max Factory","Good Smile","FREEing","Tomytec","Good Smile Arts Shanghai"].includes(brand))
      return {category:"可动人偶",domestic:false};
    if(brand==="万代" && /S\.H\.(?:Figuarts|MonsterArts)|Figure rise|FiguartsZERO|30MF|30MP|HI METAL|食玩|CONVERGE|G FRAME|^(?:HG|MG|RG|PG|MGEX|RE\/100)\b/i.test(title) ||
       brand==="寿屋" && /HMM|ヘキサギア|メガロマリア|MEGALOMARIA|M\.S\.G|洛克人|ROCKMAN|MARUTTOYS|ARTFX|ゾイド|装甲核心/i.test(title) ||
       ["Max Factory","Good Smile"].includes(brand) && /\b(?:PLAMAX|PLAMATEA)\b|THE合体/i.test(title))
      return {category:"厂商系列",domestic:false};
    return null;
  }
  return {category:girl?"机娘":"机甲", domestic:domestic.has(brand)};
}

export function inScope(row) {
  return process.env.LEMO_MODEL_SCOPE==="all" || !!modelFocus(row);
}

// 同一厂商交替选机娘和机甲，保留各自原质量顺序。
function* rotate(groups) {
  const queues=groups.map(group=>{
    const girls=[],machines=[];
    for(const row of group)(modelFocus(row)?.category==="机娘"?girls:machines).push(row);
    return [girls.reverse(),machines.reverse()];
  });
  for(let i=0;queues.length;i++){
    for(const q of queues)yield q[i%2].pop()??q[1-i%2].pop();
    for(let j=queues.length-1;j>=0;j--)if(!queues[j][0].length&&!queues[j][1].length)queues.splice(j,1);
  }
}

// 大厂与国内轮流取样。品牌内保留机娘与机甲轮转，其他厂商在优先队列后补位。
export function focusQueue(groups, today = new Date().toISOString().slice(0,10)) {
  const hot=[],regular=[];
  for(const group of groups){
    const priority=[],rest=[];
    for(const row of group){
      if(!inScope(row)) continue;
      (hotTopic(row,today)?priority:rest).push(row);
    }
    if(priority.length) hot.push(priority);
    if(rest.length) regular.push(rest);
  }
  return [...interleave(hot),...interleave(regular)];
}

function interleave(groups) {
  const local=[],major=[],other=[];
  for(const rows of groups){
    const brand=rows[0].brand;
    if(domestic.has(brand)) local.push(rows);
    else if(["万代","寿屋","Max Factory","Good Smile"].includes(brand)) major.push(rows);
    else {
      const figma=rows.filter(r=>/\bfigma\b/i.test([r.name,r.aliases,r.info?.series].join(" ")));
      if(figma.length)major.push(figma);
      if(figma.length<rows.length)other.push(rows.filter(r=>!figma.includes(r)));
    }
  }
  const rank=rows=>["万代","寿屋","Max Factory","Good Smile"].indexOf(rows[0].brand)+1||5;
  major.sort((a,b)=>rank(a)-rank(b));
  const a=rotate(local),b=rotate(major),c=rotate(other),out=[];
  for(let i=0;;i++){
    const row=(i%2?a.next().value??b.next().value:b.next().value??a.next().value)??c.next().value;
    if(!row)return out;
    out.push(row);
  }
}
