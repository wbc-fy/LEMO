// 厂商商品页与图床必须成对匹配。不得把平台图片、商品页面跳转或任意云存储当作官图。
const makers = new Map([
  ["万代", ["www.bandaispirits.co.jp/products/search/detail.php", "bandai-a.akamaihd.net/bc/img/model/b/"]],
  ["模寿", ["cn.moshowtoys.com/yjz", "cn.moshowtoys.com/wp-content/uploads/image/"]],
  ["蜗之壳", ["www.wozhikestudio.com/productInfo/", "wozhike-1306886396.cos.ap-nanjing.myqcloud.com/cimg/"]],
  ["摩动核", ["www.mdhtoy.com/", "www.mdhtoy.com/static/upload/image/"]],
  ["Nuke Matrix", ["www.nukematrix.com/", "www.nukematrix.com/static/upload/image/"]],
  ["Hot Toys", ["www.hottoys.jp/item/view/", "www.hottoys.jp/catalog/swfdata/"]],
]);

function matches(raw, prefix, image) {
  if (typeof raw !== "string" || !URL.canParse(raw)) return false;
  const u = new URL(raw);
  if (u.username || u.password || u.port || u.hash || !u.href.startsWith("https://" + prefix)) return false;
  if (image) return /\.(jpe?g|png|webp)$/i.test(u.pathname) &&
    (!u.search || u.search === "?imageMogr2/crop/960x960/gravity/center");
  if (u.hostname === "www.bandaispirits.co.jp") return u.pathname === "/products/search/detail.php" &&
    /^\d+$/.test(u.searchParams.get("prd_id") || "") && [...u.searchParams.keys()].every(k => ["prd_id","grp_id"].includes(k));
  if (u.hostname === "www.nukematrix.com" && !/^\/(products|limited)\//.test(u.pathname)) return false;
  if (u.hostname === "cn.moshowtoys.com" && !/^\/yjz(post|product)\//.test(u.pathname)) return false;
  return !u.search && !u.pathname.endsWith("/");
}
export function officialPage(brand, page) {
  const pair = makers.get(brand);
  return !!pair && matches(page, pair[0], false);
}
export function officialPair(brand, page, image) {
  const pair = makers.get(brand);
  return officialPage(brand, page) && matches(image, pair[1], true);
}
export function reviewed(rows) {
  const ids = new Set();
  if (!Array.isArray(rows) || !rows.length) throw Error("缺少待处理档案");
  for (const r of rows) {
    if (!/^[a-z0-9]{15}$/.test(r.id) || ids.has(r.id) || !r.name?.trim() || typeof r.productNo !== "string" || typeof r.version !== "string" ||
      !r.credit?.trim() || !r.proof?.trim() || r.display !== true || r.mark !== true || r.checked !== true ||
      !Array.isArray(r.images) || !r.images.length || r.images.length > 9 || new Set(r.images).size !== r.images.length ||
      r.images.some(image => !officialPair(r.brand, r.page, image))) throw Error("缺少授权、版本核验或图源不合规 " + r.id);
    ids.add(r.id);
  }
}
