// 管理员核准的报价按服务端收到日期归档，不接受客户端指定的日期或商品链接。
function validate(row) {
  const field=k=>row.getString(k);
  if (["title","shop","variant"].some(k=>!field(k).trim())) return false;
  if (row.getBool("tmall") && field("platform")!=="taobao") return false;
  if (field("kind")==="stock" && (field("ship") ||
      /预[定订售购约]|[订定]金|尾款|补款|意向金|订货|截单|先行款|二手|补差|代工|空盒|仅配件/.test(field("title")+" "+field("variant")))) return false;
  return true;
}

function approved(app,hour,kit) {
  const start = new Date(hour*3600000).toISOString().replace("T"," ");
  const end = new Date((hour+24)*3600000).toISOString().replace("T"," ");
  const filter = "status='approved' && created >= {:start} && created < {:end} && "+
    (kit ? "kit={:kit}" : "kind='stock'");
  return app.findRecordsByFilter("kit_quote_reviews",filter,"cents,id",kit?100:0,0,
    kit ? {start,end,kit} : {start,end}).filter(validate);
}

function display(app,hour,kit) {
  return approved(app,hour,kit).map(r=>{
    const platform=r.getString("platform"), item=r.getString("item"), sku=r.getString("sku");
    const url=platform==="jd" ? "https://item.m.jd.com/product/"+item+".html" :
      platform==="taobao" ? "https://"+(r.getBool("tmall")?"detail.tmall.com":"item.taobao.com")+
        "/item.htm?id="+item+(sku?"&skuId="+sku:"") :
        "https://mobile.yangkeduo.com/goods.html?goods_id="+item;
    const kind=r.getString("kind"), referenceCents=r.getInt("cents");
    const preorder=kind==="stock"?null:{deposit:0,balance:0,total:0,ship:r.getString("ship")};
    if(preorder) preorder[kind]=referenceCents;
    return {platform,url,shop:r.getString("shop"),variant:r.getString("variant"),
      label:preorder?"预订价":"在售价",guide:false,referenceCents,preorder};
  });
}

function publish(app, hour, store) {
  const day=Math.floor((hour+8)/24)*24-8;
  const prices=new Map();
  for (const r of approved(app,day,"")) {
    if (r.getString("kind")!=="stock") continue;
    const kit=r.getString("kit"), platform=r.getString("platform"), cents=r.getInt("cents");
    const row=prices.get(kit)||{};
    row[platform]=Math.min(row[platform]||cents,cents);
    prices.set(kit,row);
  }
  for(const [kit,row] of prices) store.merge(app,day,kit,row);
}
module.exports={validate,display,publish};
