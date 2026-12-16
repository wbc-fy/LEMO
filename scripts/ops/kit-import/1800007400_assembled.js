// 发布后单独执行的型号事实导入。既有型号保留，不更新用户数据。
migrate((app) => {
  const kits = app.findCollectionByNameOrId("kits");
  const products = [
    {"id":"auto1d612c1085e","name":"MODEROID 苍穹之法芙娜 Mark Dreizehn Kai Chronos","brand":"Good Smile","grade":"other","productType":"拼装","aliases":"4580590195110 MODEROID Fafner Mark Dreizehn Kai Chronos (Fafner in the Azure THE BEYOND)","sourceUrl":"https://www.gundamplanet.com/products/moderoid-fafner-mark-dreizehn-kai-chronos-fafner-in-the-azure-the-beyond"},
    {"id":"auto4fc2f655d06","name":"MODEROID 魔神传说 MazinSaga","brand":"Good Smile","grade":"other","productType":"拼装","aliases":"4580828660830 MODEROID MazinSaga","sourceUrl":"https://www.gundamplanet.com/products/moderoid-mazinsaga"},
    {"id":"autof502b8081e9","name":"PLAMAX 帝皇基拿 King Gainer","brand":"Max Factory","grade":"other","productType":"拼装","aliases":"4545784014943 PLAMAX King Gainer (Overman King Gainer)","sourceUrl":"https://www.gundamplanet.com/products/plamax-king-gainer-overman-king-gainer"},
    {"id":"auto84b370608ac","name":"ZOIDS 1/100 RMZ-027 Dibison Thoma Special","brand":"Takara Tomy","grade":"other","productType":"拼装","aliases":"4904810092599 Realize Model Zoids 1/100 RMZ-027 Dibison Thoma Special","scale":"1/100","sourceUrl":"https://www.gundamplanet.com/products/realize-model-zoids-1-100-rmz-027-dibison-thoma-special"},
    {"id":"auto7448f073fb0","name":"ZOIDS 1/72 AZ-10 Sea Panther","brand":"Takara Tomy","grade":"other","productType":"拼装","aliases":"190526069442 Zoids 1/72 AZ-10 Sea Panther","scale":"1/72","sourceUrl":"https://www.gundamplanet.com/products/zoids-1-72-az-10-sea-panther"},
    {"id":"auto9ebdd395d02","name":"3MIN PROJECT 突击型锋狼 F-026O 黑色版","brand":"酋长大陆","grade":"other","productType":"拼装","aliases":"6976567571328 1/18 3min Project F-026O Fenrir-A6 Assault Type (Black) Model Kit","scale":"1/18","sourceUrl":"https://www.gundamplanet.com/products/1-18-3min-project-f-026o-fenrir-a6-assault-type-black-model-kit"},
    {"id":"auto2d9db08a27d","name":"MODEROID 武装机甲 Vardant 漫画版","brand":"Good Smile","grade":"other","productType":"拼装","aliases":"4580828668195 MODEROID Vardant (Linebarrels of Iron Manga Edition)","sourceUrl":"https://www.gundamplanet.com/products/moderoid-vardant-linebarrels-of-iron-manga-edition"},
    {"id":"auto6c7ae8b5889","name":"MODEROID 传说巨神 伊迪安 迷你合体变形版","brand":"Good Smile","grade":"other","productType":"拼装","aliases":"4570232587083 MODEROID Miniature Combining & Transforming Ideon (Space Runaway Ideon)","sourceUrl":"https://www.gundamplanet.com/products/moderoid-miniature-combining-transforming-ideon-space-runaway-ideon"},
    {"id":"auto25055ee4fd1","name":"MODEROID 魔空战神 风王 第二阶段","brand":"Good Smile","grade":"other","productType":"拼装","aliases":"4580828675209 MODEROID Maku-Senjin Kazenoo: Second Stage (Yamato Takeru)","sourceUrl":"https://www.gundamplanet.com/products/moderoid-maku-senjin-kazenoo-second-stage-yamato-takeru"},
    {"id":"autof863d4c7efe","name":"chitocerium chirality I-hydra","brand":"Good Smile","grade":"other","productType":"拼装","aliases":"4580828665279 chitocerium chirality I-hydra","scale":"1/1","sourceUrl":"https://www.gundamplanet.com/products/chitocerium-chirality-i-hydra"},
    {"id":"auto207b5598840","name":"MODEROID 神魔神 God Mazinger","brand":"Good Smile","grade":"other","productType":"拼装","aliases":"4580590208759 MODEROID God Mazinger","sourceUrl":"https://www.gundamplanet.com/products/moderoid-god-mazinger"},
    {"id":"auto253a03e465b","name":"MODEROID 翠星之加尔刚蒂亚 钱伯","brand":"Good Smile","grade":"other","productType":"拼装","aliases":"4580590202665 MODEROID Chamber (Gargantia on the Verdurous Planet)","sourceUrl":"https://www.gundamplanet.com/products/moderoid-chamber-gargantia-on-the-verdurous-planet"},
    {"id":"auto871d6d72ea8","name":"MODEROID 魔动王 风暴使者 King's Style 黄金版","brand":"Good Smile","grade":"other","productType":"拼装","aliases":"4571697186651 MODEROID King's Style Winzert: Gold Edition (Mado King Granzort)","sourceUrl":"https://www.gundamplanet.com/products/moderoid-kings-style-winzert-gold-edition-mado-king-granzort"},
    {"id":"auto1a25064fac6","name":"PLAMAX 1/72 VF-19P 行星佐拉巡逻队","brand":"Max Factory","grade":"other","productType":"拼装","aliases":"4545784015483 PLAMAX 1/72 VF-19P Excalibur [Planet Zola Patrol Corps] (Macross Dynamite-Seven)","scale":"1/72","sourceUrl":"https://www.gundamplanet.com/products/plamax-1-72-vf-19p-excalibur-planet-zola-patrol-corps-macross-dynamite-seven"},
    {"id":"auto5aeba53cfa7","name":"PLAMATEA 电脑警察 JP-00X-1 Jupiter Bit","brand":"Max Factory","grade":"other","productType":"拼装","aliases":"4545784014868 PLAMATEA JP-00X-1 Jupiter Bit (Dennou Keisatsu Cybercop)","sourceUrl":"https://www.gundamplanet.com/products/plamatea-jp-00x-1-jupiter-bit-dennou-keisatsu-cybercop"},
    {"id":"auto27abcc8023d","name":"3MIN PROJECT 标准型锋狼 Fenrir-A2 橄榄绿版","brand":"酋长大陆","grade":"other","productType":"拼装","aliases":"6976567570512 1/18 3min Project Fenrir-A2 Standard Type (Olive Drab) Model Kit","scale":"1/18","sourceUrl":"https://www.gundamplanet.com/products/1-18-3min-project-fenrir-a2-standard-type-olive-drab-model-kit"},
    {"id":"auto29f222babdd","name":"3MIN PROJECT 标准型锋狼 Fenrir-A2 警蓝版","brand":"酋长大陆","grade":"other","productType":"拼装","aliases":"6976567570321 1/18 3min Project Fenrir-A2 Standard Type (Police Blue) Model Kit","scale":"1/18","sourceUrl":"https://www.gundamplanet.com/products/1-18-3min-project-fenrir-a2-standard-type-police-blue-model-kit"},
    {"id":"auto15d0fc5efa6","name":"MODEROID ALDNOAH.ZERO KG-6 Sleipnir","brand":"Good Smile","grade":"other","productType":"拼装","aliases":"4580828661912 MODEROID KG-6 Sleipnir (ALDNOAH.ZERO)","sourceUrl":"https://www.gundamplanet.com/products/moderoid-kg-6-sleipnir-aldnoah-zero"},
    {"id":"autode3837044e0","name":"MODEROID ALDNOAH.ZERO KG-7 Areion","brand":"Good Smile","grade":"other","productType":"拼装","aliases":"4580828662025 MODEROID KG-7 Areion (ALDNOAH.ZERO)","sourceUrl":"https://www.gundamplanet.com/products/moderoid-kg-7-areion-aldnoah-zero"},
    {"id":"autoec8018444d9","name":"MODEROID 圣刻1092 Niki Vashmarl","brand":"Good Smile","grade":"other","productType":"拼装","aliases":"4580590208643 MODEROID Niki Vashmarl (Wares 1092)","sourceUrl":"https://www.gundamplanet.com/products/moderoid-niki-vashmarl-wares-1092"},
    {"id":"auto43339c2d543","name":"PLAMATEA 舞-HiME 鸨羽舞衣","brand":"Good Smile","grade":"other","productType":"拼装","aliases":"4571697189850 PLAMATEA Mai Tokiha (My-HiME)","sourceUrl":"https://www.gundamplanet.com/products/plamatea-mai-tokiha-my-hime"},
    {"id":"auto03fbf26e974","name":"PLAMATEA Valkyrie Tune Iris Bruckner","brand":"Good Smile","grade":"other","productType":"拼装","aliases":"4571697189553 PLAMATEA Iris = Bruckner (Valkyrie Tune)","sourceUrl":"https://www.gundamplanet.com/products/plamatea-iris-bruckner-valkyrie-tune"},
    {"id":"auto498b2984666","name":"AMK Pro 天空战记 夜叉王 黑木凯","brand":"YOLOPARK","grade":"other","productType":"拼装","aliases":"Kuroki Gai King Yaksha AMK Pro Series Model Kit","sourceUrl":"https://inshobby.com/products/kuroki-gai-king-yaksha-amk-pro-series-model-kit"},
    {"id":"auto00e45801570","name":"AMK EVA 二号机","brand":"YOLOPARK","grade":"other","productType":"拼装","aliases":"Evangelion Production Model-02 AMK Series Model Kit","sourceUrl":"https://inshobby.com/products/evangelion-production-model-02-amk-series-model-kit"},
    {"id":"auto3513dc0e30c","name":"AMK Mini 变形金刚 威震天","brand":"YOLOPARK","grade":"other","productType":"拼装","aliases":"Megatron AMK Mini Series Model Kit","sourceUrl":"https://inshobby.com/products/megatron-amk-mini-series-model-kit"},
    {"id":"auto7576db69a75","name":"EVA 初号机 TV觉醒版 传奇版EX","brand":"布鲁可","grade":"other","productType":"拼装","aliases":"Evangelion Test Type-01 Awakening TV Version Legend Edition EX Model Kit","sourceUrl":"https://inshobby.com/products/evangelion-test-type-01-awakening-tv-version-legend-edition-ex-model-kit"},
    {"id":"autoe627b3d2a9e","name":"EVA 零号机 TV版 传奇版","brand":"布鲁可","grade":"other","productType":"拼装","aliases":"Evangelion Prototype-00 TV Version Legend Edition Model Kit","sourceUrl":"https://inshobby.com/products/evangelion-prototype-00-tv-version-legend-edition-model-kit"},
    {"id":"auto5e54a6ea991","name":"Champion Class 圣斗士星矢 水瓶座卡妙","brand":"布鲁可","grade":"other","productType":"拼装","aliases":"Aquarius Camus Champion Class Model Kit","sourceUrl":"https://inshobby.com/products/aquarius-camus-champion-class-model-kit"},
    {"id":"auto12f634822ff","name":"CC08 变形金刚 超能勇士崛起 暗黑擎天柱","brand":"布鲁可","grade":"other","productType":"拼装","aliases":"858050008534 Blokees CC08 Nemesis Prime (Transformers: Rise of the Beasts)","sourceUrl":"https://www.gundamplanet.com/products/blokees-cc08-nemesis-prime-rise-of-the-beasts"},
    {"id":"auto0dea2fc4b24","name":"BN Metal Works RX-78-2 高达 GFT版","brand":"拼酷","grade":"other","productType":"拼装","aliases":"BN Metal Works RX-78-2 Gundam GFT Metal Assembly Kit","sourceUrl":"https://inshobby.com/products/bn-metal-works-rx-78-2-gundam-gft-metal-assembly-kit"},
    {"id":"auto7120edfeb10","name":"3MIN PROJECT 突击型锋狼 F-026M 深银版","brand":"酋长大陆","grade":"other","productType":"拼装","aliases":"6976567571373 1/18 3min Project F-026M Fenrir-A6 Assault Type (Dark Silver) Model Kit","scale":"1/18","sourceUrl":"https://www.gundamplanet.com/products/1-18-3min-project-f-026m-fenrir-a6-assault-type-dark-silver-model-kit"},
    {"id":"autod05222d4687","name":"3MIN PROJECT 标准型锋狼 Fenrir-A2 沙色版","brand":"酋长大陆","grade":"other","productType":"拼装","aliases":"6976567570451 1/18 3min Project Fenrir-A2 Standard Type (Desert Tan) Model Kit","scale":"1/18","sourceUrl":"https://www.gundamplanet.com/products/1-18-3min-project-fenrir-a2-standard-type-desert-tan-model-kit"},
    {"id":"auto042fec32650","name":"超能陆战队 大白","brand":"Gong","grade":"other","productType":"拼装","aliases":"Baymax Model Kit","sourceUrl":"https://inshobby.com/products/baymax-model-kit"},
    {"id":"autoc364e609e0f","name":"洛克人 Copy-X","brand":"Morstorm","grade":"other","productType":"拼装","aliases":"Rockman Copy-X Assembly Kit","sourceUrl":"https://inshobby.com/products/rockman-copy-x-assembly-kit"},
    {"id":"auto36d57031605","name":"AMK Mini 变形金刚 擎天柱 Convoy","brand":"YOLOPARK","grade":"other","productType":"拼装","aliases":"Optimus Prime Convoy AMK Mini Series Model Kit","sourceUrl":"https://inshobby.com/products/optimus-prime-convoy-amk-mini-series-model-kit"},
    {"id":"auto13e54f5db29","name":"EVA Mark.06 传奇版","brand":"布鲁可","grade":"other","productType":"拼装","aliases":"Evangelion EVA Mark.06 Legend Edition Model Kit","sourceUrl":"https://inshobby.com/products/evangelion-eva-mark-06-legend-edition-model-kit"},
    {"id":"auto28114ccccef","name":"EVA 二号机 行动版","brand":"布鲁可","grade":"other","productType":"拼装","aliases":"Evangelion EVA-02 Action Edition Model Kit","sourceUrl":"https://inshobby.com/products/evangelion-eva-02-action-edition-model-kit"},
    {"id":"auto1e4e7c82c33","name":"赛罗奥特曼 行动版","brand":"布鲁可","grade":"other","productType":"拼装","aliases":"Ultraman Zero Action Edition Model Kit","sourceUrl":"https://inshobby.com/products/ultraman-zero-action-edition-model-kit"},
    {"id":"auto4ab8acd72c1","name":"变形金刚 G1 擎天柱 行动版","brand":"布鲁可","grade":"other","productType":"拼装","aliases":"Transformers G1 Optimus Prime Action Edition Model Kit","sourceUrl":"https://inshobby.com/products/transformers-g1-optimus-prime-action-edition-model-kit"}
  ];

  // 只新增，已有型号及其关联优先。保留快照 ID，让既有型号链接继续有效。
  let added = 0;
  for (const data of products) {
    const matches = app.findRecordsByFilter("kits",
      "id={:id} || name={:name} || sourceUrl={:source} || manualUrl={:source} || (brand={:brand} && productNo!='' && productNo={:code})",
      "", 1, 0, { id:data.id, name:data.name, source:data.sourceUrl, brand:data.brand, code:data.productNo || "" });
    if (matches.length) continue;
    const row = new Record(kits);
    for (const key of Object.keys(data)) row.set(key, data[key]);
    app.save(row);
    added++;
  }
  console.log("[migrate 1800007400] 新增型号 " + added + "，跳过 " + (products.length - added));
}, () => {
  // 可能已有展柜、改件或笔记引用，回退时不删除商品。
});
