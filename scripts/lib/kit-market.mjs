// 先从少量有明确版本特征的模型开始。关键词全部命中，排除词任意命中就跳过。
export const targets = [
  { kit:"bandai002316367", query:"万代 MG 1/100 自由高达 2.0", omit:["正义","强袭","MGEX","限定","透明","电镀"], jd:["https://item.m.jd.com/product/12187292857.html"] },
  { kit:"bandai002583176", query:"万代 MGEX 1/100 强袭自由高达", omit:["非凡","扎古","异端","嫣红","2.0","限定","透明","电镀"] },
  { kit:"cnmodel00000029", query:"摩动核 MNP-XH04 哪吒", omit:["金属色","佛怒红莲","限定","透明","电镀"] },
  { kit:"cnmodel00000004", query:"和模线 超限零点 拳击手 巴奇", omit:["塔斯提尔","孤影","离民众","极限爆发","曜夜","黑色","限定"] },
  { kit:"autof7369a231e9", query:"万代 HG 1/144 阿斯塔隆", omit:["赫米特","哈米特","HC版","限定","改装","透明","电镀"] },
];

export const platforms = {
  jd: { search:"https://search.jd.com/Search?keyword=", home:"https://www.jd.com/",
    title:".sku-name, #itemName, .prod_buy .fn, .buy_area .fn, .item-name",
    price:".summary-price .p-price .price, #priceSale, .price_wrap .price, .price-area .price" },
  taobao: { search:"https://s.taobao.com/search?q=", home:"https://www.taobao.com/",
    title:"[class*='mainTitle'], [class*='Title--'] h1, .tb-main-title",
    price:"[class*='extraPrice'], [class*='priceText'], #J_PromoPriceNum, #J_StrPrice .tb-rmb-num" },
  pinduoduo: { search:"https://mobile.yangkeduo.com/search_result.html?search_key=", home:"https://mobile.yangkeduo.com/login.html",
    title:"[class*='goodsName'], [class*='goods-title'], [class*='goods_name']",
    price:"[class*='groupPrice'], [class*='goods-price'], [class*='goods_price']" },
};

const normalize = s => s.normalize("NFKC").toUpperCase().replace(/[\s·-]/g,"");
export const preorderPattern = /预[定订售购约]|[订定]金|尾款|补款|意向金|订购|订货|截单|先行款/;

export function matches(target, title, allowPreorder = false) {
  const text = normalize(title);
  return target.query.split(" ").every(part => text.includes(normalize(part))) &&
    !target.omit.some(part=>text.includes(normalize(part))) &&
    (allowPreorder || !preorderPattern.test(text)) &&
    !/二手|散货|水[贴帖]|支架|配件|改件|补件|替换|特效|代工|成品|空盒|盲盒|福袋|非万代|适用|专用|套装|组合|租赁|瑕疵|损盒|多款|随机|包邮补差|改色|配色|喷涂|千手改|光翼|外甲|翻模|高仿/.test(text);
}

// 只重建平台自己的商品页地址，不保留跟踪参数或跳转链接。
export function product(platform, href) {
  let url;
  try { url = new URL(href); } catch { return; }
  const {hostname:host, pathname:path, searchParams:params} = url;
  if (url.protocol !== "https:" || url.port || url.username || url.password) return;
  if (platform === "jd" && ["item.jd.com","item.m.jd.com"].includes(host)) {
    const id = path.match(/^\/(?:product\/)?([1-9]\d{0,19})\.html$/)?.[1];
    if (id) return "https://item.m.jd.com/product/"+id+".html";
    if (host==="item.jd.com" && /^\/product\/[\w-]{8,80}\.html$/.test(path)) return url.origin+path;
  }
  if (platform === "taobao" && ["item.taobao.com","detail.tmall.com"].includes(host) && path==="/item.htm") {
    const id = params.get("id");
    if (/^[1-9]\d{0,19}$/.test(id)) return url.origin+path+"?id="+id;
  }
  if (platform === "pinduoduo" && host==="mobile.yangkeduo.com" && path==="/goods.html") {
    const id = params.get("goods_id");
    if (/^[1-9]\d{0,19}$/.test(id)) return url.origin+path+"?goods_id="+id;
  }
}

export function blocked(url, text) {
  const host = new URL(url).hostname;
  if (/系统繁忙|系统忙碌|服务繁忙/.test(text)) return "平台繁忙";
  if (/频控|访问过于频繁|安全验证|滑动验证|请完成验证|暂时无法展示该商品/.test(text)) return "访问受限";
  if (/^(passport|login)\./.test(host) || /登录查看价格|登录后查看|手机登录|扫码登录|登录后继续|[¥￥]\s*[\d.]*[?？]/.test(text)) return "需登录";
}

export function extract(target, platform, {title,prices,body,multi}) {
  if (!matches(target,title) || preorderPattern.test(body)) return {reason:"型号或版本不符"};
  if (platform!=="jd" && (multi || /选择规格|请选择款式|多种规格|颜色分类|选择款式|选择商品规格/.test(body))) return {reason:"多规格待核对"};
  if (/已售罄|已下架|暂无报价|无货|到货通知|暂时缺货|预售中|暂不销售/.test(body) ||
      !/现货|有货|加入购物车|立即购买|发起拼单|单独购买/.test(body)) return {reason:"未确认在售"};
  if (prices.length === 0) return {reason:"未读到公开价格"};
  const amounts = prices.map(p=>p.normalize("NFKC").replace(/^\s*[¥￥]?\s*/,"").trim());
  if (amounts.some(p=>!/^\d{1,6}(?:\.\d{1,2})?$/.test(p))) return {reason:"价格不明确"};
  const values = new Set(amounts.map(p=>Math.round(Number(p)*100)));
  const [cents] = values;
  if (!cents || values.size!==1) return {reason:"多价或无效价格"};
  return {cents};
}
