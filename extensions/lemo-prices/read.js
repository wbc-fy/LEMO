// 仅在扩展弹窗发来请求时读取当前页面可见字段。不读取账号、Cookie、内嵌脚本或请求记录。
(() => {
  const rules = {
    taobao: {
      title:".tb-main-title,[class*='mainTitle'],[class*='Title--'] h1,[class*='ItemTitle']",
      shop:".slogo-shopname,.shop-name,[class*='ShopName'],[class*='shopName']",
      price:"#J_PromoPriceNum,#J_StrPrice .tb-rmb-num,[class*='extraPrice'],[class*='priceText']",
      option:".tb-sku li.tb-selected,[class*='valueItem'][class*='selected'],[class*='skuItem'][class*='active']",
    },
    jd: {
      title:".sku-name,#name h1,#itemName,.prod_buy .fn,.buy_area .fn,h1.sku-title",
      shop:".shopName,.shop-name,.J-hove-wrap .name,#popbox .mt .name,[class*='shopName']",
      price:"#jd-price,.p-price .price,.summary-price .price,#priceSale,.price_wrap .price,.price-area .price",
      option:"#choose-attrs .selected,.choose-attrs .selected,#choose .selected,.sku_choose .selected",
    },
    pinduoduo: {
      title:"[class*='goodsName'],[class*='goods-name'],[class*='goods_title'],[class*='goods-title']",
      shop:"[class*='mallName'],[class*='mall-name'],[class*='shopName']",
      price:"[class*='groupPrice'],[class*='goodsPrice'],[class*='goods-price'],[class*='goods_price']",
      option:"[class*='sku'][class*='selected'],[class*='spec'][class*='active']",
    },
  };

  function read() {
    const u = new URL(location.href);
    let platform, item;
    if (["item.taobao.com","detail.tmall.com","item.m.taobao.com"].includes(u.hostname) && u.pathname==="/item.htm") {
      platform="taobao"; item=u.searchParams.get("id");
    } else if (["item.jd.com","item.m.jd.com"].includes(u.hostname)) {
      platform="jd"; item=u.pathname.match(/^\/(?:product\/)?(\d+)\.html$/)?.[1];
    } else if (["mobile.yangkeduo.com","mobile.pinduoduo.com"].includes(u.hostname) && u.pathname==="/goods.html") {
      platform="pinduoduo"; item=u.searchParams.get("goods_id");
    }
    if (!platform || u.port || !/^[1-9]\d{0,19}$/.test(item)) return {error:"无法确认商品编号，请打开标准商品详情页。"};
    const rule=rules[platform];
    const visible=selector=>[...document.querySelectorAll(selector)].filter(el=>
      el.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && el.getClientRects().length &&
      !el.closest("del,s,aside,[class*='recommend'],[class*='Recommend'],[class*='related']"));
    const clean=el=>el.innerText?.replace(/\s+/g," ").trim() || "";
    const first=selector=>visible(selector).map(clean).find(Boolean) || "";
    // 淘宝详情的评价区也有 mainTitle，优先限定商品标题块，再排除评价标题。
    const tb=platform==="taobao";
    const heading=tb && first("[class*='ItemTitle--'] [class*='mainTitle--'],[class*='ItemTitle--'] h1");
    const title=(heading || visible(rule.title).map(clean).find(t=>t && !/^(用户评价|宝贝评价|商品评价|商品详情|商品参数|猜你喜欢)/.test(t)) || first("h1") || document.title).slice(0,180);
    const shop=((tb && first("[class^='shopName--']")) || first(rule.shop)).slice(0,80);
    const selected=tb ? visible("[class*='valueItem--'][class*='isSelected--'] [class*='valueItemText--']") : [];
    const option=[...new Set((selected.length ? selected : visible(rule.option+",[aria-selected=true][role=option]")).map(clean).filter(Boolean))].join(" / ").slice(0,100);
    const sku=platform==="jd" ? item : u.searchParams.get("skuId") || u.searchParams.get("sku_id") || "";
    const body=document.body.innerText.slice(0,1200);
    if (/访问过于频繁|滑动验证|登录后查看|安全验证|系统繁忙|已下架|已售罄|暂时缺货|暂不销售|已截单/.test(body+title))
      return {error:"商品不可售或页面受限，未采集。"};
    const nodes=visible(rule.price+",[itemprop=price]");
    if (tb && !nodes.length) {
      // 整个价格块必须只有单一带货币符号的金额，拒绝带折扣说明和起售价的组合块。
      for (const block of visible("[class^='block2--']")) {
        if (/^[¥￥]\s*\d+(?:\.\d{1,2})?$/.test(clean(block))) nodes.push(block);
      }
    }
    const surrounding=nodes.map(n=>clean(n.matches("[class^='block2--']")?n:n.parentElement).slice(0,160)).join(" ");
    const context=title+" "+surrounding;
    const pre=/预[定订售购约]|[定订]金|意向金|尾款|补款|订货|截单/.test(context+" "+body);
    const kinds=[[/[定订]金/,"deposit"],[/尾款|补款/,"balance"],[/全款|预[订定]全价/,"total"]].filter(([re])=>re.test(context));
    const kind=pre && kinds.length===1 ? kinds[0][1] : "";
    const amounts=nodes.map(n=>{
      const value=clean(n).normalize("NFKC").replace(/^¥\s*/,"");
      return /^[1-9]\d{0,2},\d{3}(?:\.\d{1,2})?$/.test(value) ? value.replace(",","") : value;
    });
    const ambiguous=!amounts.length || new Set(amounts).size!==1 ||
      !/^\d{1,6}(?:\.\d{1,2})?$/.test(amounts[0]) || !Number(amounts[0]) ||
      /[?？]|优惠前|新人价|学生价|会员价|专享|券后|到手价|补贴后|预估|起售|起步|[元\d]起|[~至-]\s*[¥￥]?\d/.test(surrounding) ||
      (pre && !kind);
    const ship=pre ? context.match(/(?:预计)?(?:20\d{2}年)?\d{1,2}月(?:上旬|中旬|下旬|底|\d{1,2}日)?\s*(?:发货|出货)|(?:出货|发货)(?:时间)?[：: ]*(?:20\d{2}年)?\d{1,2}月(?:上旬|中旬|下旬|底|\d{1,2}日)?/)?.[0] : "";
    return {platform,item,sku:/^[1-9]\d{0,19}$/.test(sku)?sku:"",title,shop,option,pre,kind,
      tmall:u.hostname==="detail.tmall.com",amount:ambiguous?"":amounts[0],ship:ship||""};
  }
  chrome.runtime.onMessage.addListener((message,sender,reply)=>{
    if (sender.id===chrome.runtime.id && message?.type==="lemo.read") reply(read());
  });
})();
