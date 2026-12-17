// 官网商品页与商城目录分开。只允许商品永久链接，拒绝重定向和外部图床。
export const domesticSources = {
  nuke: {host:"www.nukematrix.com",brand:"Nuke Matrix",site:"核能矩阵官网",
    path:/^\/(?:products\/(?:cyber-forest|senlindexiatian|chufeng)|limited)\/\d+\.html$/,
    feeds:["/products/","/products_2/","/products/cyber-forest/","/products/chufeng/","/products/senlindexiatian/"]},
  moshow: {host:"cn.moshowtoys.com",brand:"模寿",site:"模寿官网",
    path:/^\/yjzproduct\/[a-f0-9]{8}\.html$/,
    feeds:["/productcategory/",...[96,95,94,105,122].map(id=>"/yjzproductcat/"+id+".html")]},
  motor: {host:"www.mdhtoy.com",brand:"摩动核",site:"摩动核官网",
    path:/^\/(?:MNP|MNQ|MNQQ|MNM|MNZ)\/\d+\.html$/,feeds:["/product.html","/MNP.html","/MNQ.html"]},
  cang: {host:"www.cangtoys.com",brand:"藏玩阁",site:"藏玩阁官网",
    path:/^\/products\/\w+\.html$/,feeds:["pzjn","cpjn","pzjj","bxjj"].map(k=>"/product_"+k+".html")},
};

export function domesticSource(page) {
  return Object.values(domesticSources).find(({host,path})=>{
    const origin="https://"+host;
    return page.startsWith(origin+"/") && path.test(page.slice(origin.length));
  });
}
