// 发布后单独执行的型号事实导入。既有型号保留，不更新用户数据。
migrate((app) => {
  const kits = app.findCollectionByNameOrId("kits");
  const products = [
    {"id":"autoee709afd4bf","name":"MDLX 变形金刚 大黄蜂","brand":"threezero","grade":"other","productType":"成品","aliases":"ThreeZero - Transformers - MDLX Bumblebee","sourceUrl":"https://toydojo.com/products/threezero-transformers-mdlx-bumblebee"},
    {"id":"auto914dbd9f9b3","name":"MDLX 变形金刚 补天士 失落之光限定版","brand":"threezero","grade":"other","productType":"成品","aliases":"ThreeZero - Transformers - MDLX Lost Light Rodimus Prime (Exclusive)","sourceUrl":"https://toydojo.com/products/threezero-transformers-mdlx-lost-light-rodimus-prime-exclusive-black-friday-2025"},
    {"id":"autoaa331165d93","name":"忍者神龟 洛克斯泰迪","brand":"暗源 JOYTOY","grade":"other","productType":"成品","aliases":"1:18 Rocksteady Action Figure","scale":"1/18","sourceUrl":"https://inshobby.com/products/1-18-rocksteady-action-figure"},
    {"id":"auto78dbefa8eb1","name":"忍者神龟 比博","brand":"暗源 JOYTOY","grade":"other","productType":"成品","aliases":"1:18 Bebop Action Figure","scale":"1/18","sourceUrl":"https://inshobby.com/products/1-18-bebop-action-figure"},
    {"id":"autof264c93cf6c","name":"泰罗奥特曼 可动人偶","brand":"Aug Toys","grade":"other","productType":"成品","aliases":"1:6 Ultraman Taro Action Figure","scale":"1/6","sourceUrl":"https://inshobby.com/products/1-6-ultraman-taro-action-figure"},
    {"id":"auto29bb7bd4c9e","name":"杰克奥特曼 可动人偶","brand":"Aug Toys","grade":"other","productType":"成品","aliases":"1:6 Ultraman Jack Action Figure","scale":"1/6","sourceUrl":"https://inshobby.com/products/1-6-ultraman-jack-action-figure"},
    {"id":"autoda692563289","name":"幽游白书 浦饭幽助 绿色校服","brand":"Dasin","grade":"other","productType":"成品","aliases":"1:12 Urameshi Yusuke Action Figure","scale":"1/12","sourceUrl":"https://inshobby.com/products/1-12-urameshi-yusuke-collectible-figure"},
    {"id":"auto5230b4954e6","name":"胜利女神 妮姬 多萝西 1/10","brand":"Hobby Sakura","grade":"other","productType":"成品","aliases":"6979272330105 1/10 Dorothy (Goddess of Victory: NIKKE)","scale":"1/10","sourceUrl":"https://www.gundamplanet.com/products/1-10-dorothy-goddess-of-victory-nikke"},
    {"id":"auto2e9ef77f76e","name":"街头霸王 II Balrog 2P 限定色","brand":"Jada Toys","grade":"other","productType":"成品","aliases":"Jada Toys Street Fighter II - Balrog Player 2 Exclusive","scale":"1/12","sourceUrl":"https://toydojo.com/products/jada-toys-street-fighter-ii-balrog-player-2"},
    {"id":"autoce48e45375e","name":"街头霸王 II T. Hawk","brand":"Jada Toys","grade":"other","productType":"成品","aliases":"Jada Toys Street Fighter II - T. Hawk","scale":"1/12","sourceUrl":"https://toydojo.com/products/jada-toys-street-fighter-ii-t-hawk"},
    {"id":"auto35f8d85fbc3","name":"环太平洋 尤里卡突袭者","brand":"LINJIHUN","grade":"other","productType":"成品","aliases":"Striker Eureka Action Figure","sourceUrl":"https://inshobby.com/products/striker-eureka-action-figure"},
    {"id":"autob489dc1696a","name":"环太平洋 暴风赤红","brand":"LINJIHUN","grade":"other","productType":"成品","aliases":"Crimson Typhoon Action Figure","sourceUrl":"https://inshobby.com/products/crimson-typhoon-action-figure"},
    {"id":"auto09cbcebf773","name":"Valentine 可动人偶 1/6","brand":"SWToys","grade":"other","productType":"成品","aliases":"1:6 Valentine Action Figure","scale":"1/6","sourceUrl":"https://inshobby.com/products/1-6-valentine-action-figure"},
    {"id":"auto926f0e4e8e1","name":"BEASTBOX IB-13 异形","brand":"52TOYS","grade":"other","productType":"成品","aliases":"Beastbox IB-13 Alien Xenomorph","sourceUrl":"https://inshobby.com/products/beastbox-ib-13-alien-xenomorph"},
    {"id":"autofb4fb3b79cc","name":"幽游白书 藏马 红色校服","brand":"Dasin","grade":"other","productType":"成品","aliases":"1:12 Kurama Action Figure","scale":"1/12","sourceUrl":"https://inshobby.com/products/1-12-kurama-collectible-figure"},
    {"id":"auto77b2352b3c4","name":"街头霸王 II 布兰卡","brand":"Jada Toys","grade":"other","productType":"成品","aliases":"1:12 Blanka Action Figure","scale":"1/12","sourceUrl":"https://inshobby.com/products/1-12-blanka-action-figure"},
    {"id":"auto2d936a15e0b","name":"环太平洋 危险流浪者","brand":"LINJIHUN","grade":"other","productType":"成品","aliases":"Gipsy Danger Action Figure","sourceUrl":"https://inshobby.com/products/gipsy-danger-action-figure"},
    {"id":"auto8a143819b12","name":"绿箭侠 奥利弗·奎恩 2.0 DX","brand":"Star Ace Toys","grade":"other","productType":"成品","aliases":"1:8 Oliver Queen the Green Arrow 2.0 DX Version Action Figure","scale":"1/8","sourceUrl":"https://inshobby.com/products/1-8-oliver-queen-the-green-arrow-2-0-dx-version-action-figure"},
    {"id":"autoeca9fa6e4e3","name":"赛博朋克 Taki Dawn Break 绯红 WF2026 限定版","brand":"VToys","grade":"other","productType":"成品","aliases":"1:12 Cyberpunk Taki Dawn Break Crimson Red WF2026 Edition Action Figure","scale":"1/12","sourceUrl":"https://inshobby.com/products/1-12-cyberpunk-taki-dawn-break-crimson-red-wf2026-edition-action-figure"},
    {"id":"auto0bdfc652b17","name":"超人 黑色战衣 2.0","brand":"FondJoy","grade":"other","productType":"成品","aliases":"1:9 Superman Black 2.0 Action Figure","scale":"1/9","sourceUrl":"https://inshobby.com/products/1-9-superman-black-2-0-action-figure"},
    {"id":"auto4ae511e993a","name":"赛罗奥特曼 发光可动人偶","brand":"中动玩具","grade":"other","productType":"成品","aliases":"1:10 Ultraman Zero Light-Up Action Toy","scale":"1/10","sourceUrl":"https://inshobby.com/products/1-10-ultraman-zero-light-up-action-toy"},
    {"id":"autoe28f4bd480f","name":"咒术回战 五条悟 2.0","brand":"Asmus Toys","grade":"other","productType":"成品","aliases":"1:6 Satoru Gojo 2.0 Action Figure","scale":"1/6","sourceUrl":"https://inshobby.com/products/1-6-satoru-gojo-2-0-action-figure"},
    {"id":"auto76f4937cf7d","name":"赛马娘 Hishi Miracle Trio-Try-iT","brand":"FuRyu","grade":"other","productType":"成品","aliases":"4571623511649 Trio-Try-iT Figure: Hishi Miracle (Umamusume: Pretty Derby)","sourceUrl":"https://www.gundamplanet.com/products/trio-try-it-figure-hishi-miracle-umamusume-pretty-derby"},
    {"id":"auto177ebf4e6f7","name":"金刚狼 黄蓝战衣 面罩版","brand":"Hono Studio","grade":"other","productType":"成品","aliases":"1:6 Wolverine Action Figure","scale":"1/6","sourceUrl":"https://inshobby.com/products/1-6-wolverine-action-figure"},
    {"id":"autoaef3a6eb8e3","name":"死神 黑崎一护 始解造型","brand":"Dasin","grade":"other","productType":"成品","aliases":"1:10 Kurosaki ichigo Action Figure","scale":"1/10","sourceUrl":"https://inshobby.com/products/1-10-kurosaki-ichigo-action-figure"},
    {"id":"autoec2ef1fe0a5","name":"街头霸王 古烈 蓝色版","brand":"Jada Toys","grade":"other","productType":"成品","aliases":"1:12 Guile Action Figure (Blue Color)","scale":"1/12","sourceUrl":"https://inshobby.com/products/1-12-guile-action-figure-blue-color"},
    {"id":"autoe894f08eac1","name":"铠甲勇士 帝皇侠 暗黑版","brand":"异次元重工","grade":"other","productType":"成品","aliases":"1:12 Emperor Hero Dark Version Action Figure","scale":"1/12","sourceUrl":"https://inshobby.com/products/1-12-emperor-hero-dark-version-action-figure"},
    {"id":"auto462017e846e","name":"铠甲勇士 捕将","brand":"异次元重工","grade":"other","productType":"成品","aliases":"1:12 Captor Action Figure","scale":"1/12","sourceUrl":"https://inshobby.com/products/1-12-captor-action-figure"},
    {"id":"autoa3f4aa859cc","name":"机械战警 凯恩 机器人","brand":"Hiya Toys","grade":"other","productType":"成品","aliases":"1:18 Cain Robot Action Figure","scale":"1/18","sourceUrl":"https://inshobby.com/products/1-18-cain-robot-action-figure"}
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
  console.log("[migrate 1800008100] 新增型号 " + added + "，跳过 " + (products.length - added));
}, () => {
  // 可能已有展柜、改件或笔记引用，回退时不删除商品。
});
