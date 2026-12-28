/// <reference path="../pb_data/types.d.ts" />
// 审核范围固定为 2026-12-28 的 61 条。依次为乐模 ID、原商品号、品牌、名称、形态、比例和新出处。
// 不重建型号，不替换图片，不改玩家展柜或作品。历史迁移保留原始对应关系供复核。
migrate((app) => {
  const changes = [
    ["cnmodel00000014","96980","核金重构","亡灵法师 阿努比斯","成品","1/9",""],
    ["auto6e37707186c","118714","和模线","蝙蝠侠：阿卡姆骑士 阿卡姆骑士","拼装","1/10","https://www.sina.cn/news/detail/5254309718524963.html"],
    ["auto85dd96ab569","123854","和模线","铁锈蔷薇 兰德·科茜基妮","拼装","1/12","https://www.bilibili.com/video/BV17xdwBzEGJ/"],
    ["cnmodel00000017","82706","和模线","超限零点 军用义体 塔斯提尔 TASTIER","拼装","",""],
    ["cnmodel00000018","136960","和模线","超限零点 拳击手 巴奇 曜夜黑","拼装","",""],
    ["cnmodel00000019","96982","和模线","超限零点 孤影","拼装","","https://www.bilibili.com/video/BV1ShSxYHE8b/"],
    ["cnmodel00000020","82707","和模线","超限零点 泛用型机械犬","拼装","",""],
    ["auto174ff8b5781","102017","将魂姬","解限机-矛隼","拼装","1/10","https://www.bilibili.com/video/BV12ABVBGEXU/"],
    ["auto182fbe13608","73245","将魂姬","MG-07 诸葛亮·白泽","拼装","1/10",""],
    ["autod1c42c71980","102118","将魂姬","解限机 UBP-A04S 黑豹 衍生拼装机娘","拼装","1/10","https://www.sina.cn/news/detail/5311206732333858.html"],
    ["autoe9d4926aa16","67014","将魂姬","影系列 RS-09 申猴","拼装","",""],
    ["autof3b5af41594","67005","将魂姬","影系列 RS-05 辰龙","拼装","1/10",""],
    ["auto5ea2c6416cb","96388","御模道","原创机娘系列 无尽黑夜 芬里尔 白狼（指挥官型）","拼装","1/12",""],
    ["auto92050b8c77c","113338","御模道","无尽黑夜 卡米拉机娘（幽银血魅）","拼装","","https://www.sina.cn/news/detail/5208605781134551.html"],
    ["autoaa16034c4f6","79328","御模道","原创机娘系列 无尽黑夜 芬里尔","拼装","1/12","https://www.sina.cn/news/detail/5004586226290396.html"],
    ["autob136a08d729","56317","御模道","原创机娘系列 四圣兽 - 白虎机娘","拼装","1/12",""],
    ["autobb0727874f6","68975","御模道","复仇者联盟系列 钢铁侠 50号装甲 豪华拼装版","拼装","1/9",""],
    ["auto08a51e90456","128058","无限新星","RMD系列 利扎得 极地鲨","拼装","",""],
    ["auto0bfeb0925d6","97308","无限新星","RMD系列 雷霆 魔鬼鱼装备","拼装","",""],
    ["auto518cdf3adc0","129980","无限新星","RMD系列 青鸢","拼装","1/100","https://www.sina.cn/news/detail/5325342043803117.html"],
    ["auto63e8137e988","117342","无限新星","RMD系列 极速 魔鬼鱼装备","拼装","1/100",""],
    ["autoa820bbe6133","118314","无限新星","RMD系列 芬里尔","拼装","1/72",""],
    ["autoa8935c585e5","93527","无限新星","PMD（Perfaction Metal Design）曙光","拼装","","https://www.sina.cn/news/detail/4968039100451278.html"],
    ["autoabfa201f904","93711","无限新星","裁决 限定版","拼装","",""],
    ["autofa6f4b56886","83942","无限新星","UMD极致细节设计 先驱","拼装","",""],
    ["autoa4b72beead6","105165","无限维度","复仇女神","拼装","","https://www.bilibili.com/video/BV1npC6YaEnv/"],
    ["autoba2001fcbec","83997","核金重构","圆桌骑士系列 白龙骑士 加拉哈德","拼装","1/12",""],
    ["autode76e61a37e","105683","核金重构","索菲亚·F·希琳 碧蓝兔子","成品","1/9","https://www.sina.cn/news/detail/5316594630397485.html"],
    ["autoee09eda02bb","75418","核金重构","雷霆特遣队 — 威士忌· 酸","成品","1/9","https://www.bilibili.com/opus/947673551655141395"],
    ["autofb7c07774d3","106953","核金重构","『尼尔：自动人形 Ver1.1a』YoRHa No.2 Type B","成品","1/9","https://www.bilibili.com/opus/1114167834364084232"],
    ["cnmodel00000013","135270","核金重构","玄缄","成品","1/12","https://www.sina.cn/news/detail/5359869781084051.html"],
    ["cnmodel00000015","87659","核金重构","王者荣耀 孙尚香 末日机甲","拼装","","https://www.bilibili.com/video/BV171vQeoEST/"],
    ["cnmodel00000016","84046","核金重构","核心晶者 03号机 轰天号","拼装","","https://www.sina.cn/news/detail/5303911058505962.html"],
    ["auto12b9c65cf55","93674","模寿","先祖效应 MCT-AP01 至臻级·温侯","成品","",""],
    ["auto3d6b31b26df","81216","模寿","MCT-E01 至臻级·上帝之鞭","成品","","https://cn.moshowtoys.com/yjzpost/fa5d6978.html"],
    ["auto68df1b78053","135801","模寿","先祖效应 MCT-E02 先锋级·湖中骑士","拼装","","https://cn.moshowtoys.com/yjzpost/914f9d56.html"],
    ["auto87159e12d09","129178","模寿","精英级·大汉虎贲·奎宿装套装","成品","","https://cn.moshowtoys.com/yjzpost/1dc37237.html"],
    ["autoa4bff7ffe06","81269","模寿","机动战队 至臻X级·空呪罗（ASYURA）","成品","","https://cn.moshowtoys.com/yjzproduct/0b607018.html"],
    ["autoaf8e9b110b5","80998","模寿","先祖效应 MCT-E02 至臻级·湖中骑士","成品","","https://cn.moshowtoys.com/yjzproduct/2fe94454.html"],
    ["auto45cd2f089c9","61740","橘猫工业","CODE BEAST系列 百刃","拼装","1/100",""],
    ["auto6f41e7d00df","86803","橘猫工业","光能使者 光能使者","拼装","",""],
    ["auto8c516c9113b","134547","橘猫工业","QOSMOS 开心超人联盟 开心超人&机车侠","成品","",""],
    ["autob4ed3828a2c","84891","橘猫工业","SUPER ROBOT HEROES 白色闪创 Rollout.ver","拼装","",""],
    ["auto0da7d1f7c72","137671","藏道模型","四圣兽 玉螭 · 青龙武斗版","成品","","https://www.sina.cn/news/detail/4985341929063652.html"],
    ["auto1de21236ca9","119463","藏道模型","星尘级 白银骑士团 克尔柏洛斯","成品","",""],
    ["auto3d23d5476c4","141493","藏道模型","影域众 · 飐冥 黑幽灵","成品","",""],
    ["auto62e1cda237a","81315","藏道模型","四圣兽 青龙","成品","1/72",""],
    ["autof38f10a8710","81317","藏道模型","四圣兽 白虎","成品","1/72",""],
    ["autof98935e8398","118832","藏道模型","和平装备 艾克斯 X","成品","",""],
    ["auto086bc79b885","106310","蜗之壳","胜利女神：新的希望 小红帽：荒诞红","成品","1/12",""],
    ["auto0e826d71623","118102","蜗之壳","米塔 疯狂米塔","成品","1/12","https://www.bilibili.com/video/BV1L9v8BaEJE/"],
    ["auto0fba4bb442d","130060","酋长大陆","AGF-098 维吉兰特","拼装","1/144",""],
    ["auto1f0064bbef6","125564","酋长大陆","迅捷异人","拼装","",""],
    ["auto295ad7a9dba","112781","酋长大陆","超动骑兵系列 扎洛夫 ZA-08 大娃力士（达瓦里氏）1/144拼装模型","拼装","1/144",""],
    ["auto43743c80928","134271","酋长大陆","巫术师","拼装","","https://www.bilibili.com/video/BV1ktmwBZEyH/"],
    ["auto7bedc9246b2","138992","酋长大陆","狼蛛小队","拼装","",""],
    ["cnmodel00000008","130970","酋长大陆","突击型锋狼","拼装","1/18","https://www.bilibili.com/video/BV1uznpzmEBr/"],
    ["cnmodel00000009","121866","酋长大陆","标准型锋狼","拼装","","https://www.bilibili.com/video/BV1mhqyB8Eey/"],
    ["cnmodel00000010","125563","酋长大陆","哨兵异人","拼装","","https://www.bilibili.com/video/BV1NcJW6bEGc/"],
    ["cnmodel00000011","139641","酋长大陆","斯塔格 II 式 灰色版","拼装","1/144",""],
    ["cnmodel00000012","139642","酋长大陆","斯塔格 II 式 蓝色版","拼装","1/144",""],
  ];
  for (const [id, code, brand, name, type, scale, source] of changes) {
    const [kit] = app.findRecordsByFilter("kits", "id={:id} && sourceUrl={:old}", "", 1, 0,
      { id, old: "https://www.hpoi.net/hobby/" + code });
    if (!kit) continue;
    // 旧资料页仍在，但管理员已改过版本时，只撤下旧来源。
    const match = kit.getString("brand") === brand && kit.getString("name") === name &&
      kit.getString("productType") === type && kit.getString("scale") === scale &&
      !kit.getString("productNo") && !kit.getString("version");
    kit.set("sourceUrl", match ? source : "");
    // 模寿官网明确标注奎宿装套装是拼装产品。
    if (match && id === "auto87159e12d09") kit.set("productType", "拼装");
    app.save(kit);
  }
}, () => {
  // 回滚应用时不自动重新发布停用来源，也不覆盖管理员后续核验。
});
