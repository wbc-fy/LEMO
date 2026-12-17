// 浏览器快照和可选的万邦报价共用北京时间当天零点的记录。重复导入不产生新价格，也不覆盖更低报价。
function merge(app, hour, kit, prices) {
  hour = Math.floor((hour + 8) / 24) * 24 - 8;
  app.runInTransaction(tx=>{
    const rows=tx.findRecordsByFilter("kit_prices","kit={:kit} && hour={:hour}","",1,0,{kit,hour});
    const record=rows[0] || new Record(tx.findCollectionByNameOrId("kit_prices"));
    let changed=false;
    for (const platform of ["jd","taobao","pinduoduo"]) {
      const value=prices[platform];
      if (!Number.isSafeInteger(value) || value<=0) continue;
      const before=record.getInt(platform);
      if (before && before<=value) continue;
      record.set(platform,value);
      changed=true;
    }
    if (changed) {
      record.set("kit",kit);
      record.set("hour",hour);
      tx.save(record);
    }
  });
}

function importFeed(app, dir, now) {
  const today = Math.floor((now + 8) / 24) * 24 - 8;
  for (const hour of now === today ? [today - 24, today] : [today]) {
    for (const channel of ["all","api","jd","taobao","pinduoduo"]) {
      const file=dir+"/"+channel+"-"+hour+".json";
      let raw;
      try { raw=toString($os.readFile(file)); } catch { continue; }
      try {
        const data=JSON.parse(raw);
        if (data.hour!==hour || !Array.isArray(data.offers) || data.offers.length>300) throw new Error();
        const quotes=new Map();
        for (const row of data.offers) {
          if (!row || !/^[a-z0-9]{15}$/.test(row.kit) || !["taobao","jd","pinduoduo"].includes(row.platform) ||
              (channel!=="all" && channel!=="api" && channel!==row.platform) ||
              !Number.isSafeInteger(row.cents) || row.cents<=0 || row.cents>99999999) continue;
          const prices=quotes.get(row.kit)||{};
          prices[row.platform]=Math.min(prices[row.platform]||row.cents,row.cents);
          quotes.set(row.kit,prices);
        }
        for (const [kit,prices] of quotes) {
          try { merge(app,hour,kit,prices); }
          catch { console.warn("模型公开报价写入失败",kit,hour); }
        }
      } catch { console.warn("模型报价快照无效",channel,hour); }
    }
  }
}
module.exports={merge,importFeed};

// 仅返回指定模型当天的店铺展示字段，不返回原始采集报告或内部跳过原因。
function dealers(dir, hour, kit) {
  const rows=[];
  const links={
    taobao:/^https:\/\/item\.taobao\.com\/item\.htm\?id=[1-9]\d{0,19}$/,
    jd:/^https:\/\/item\.m\.jd\.com\/product\/[1-9]\d{0,19}\.html$/,
    pinduoduo:/^https:\/\/mobile\.yangkeduo\.com\/goods\.html\?goods_id=[1-9]\d{0,19}$/,
  };
  const money=n=>Number.isSafeInteger(n) && n>0 && n<=99999999 ? n : 0;
  for (const source of ["guides","dealers"]) {
    let data;
    try { data=JSON.parse(toString($os.readFile(dir+"/"+source+"-"+hour+".json"))); }
    catch { continue; }
    if (!data || data.hour!==hour || !Array.isArray(data.references) || data.references.length>1000) continue;
    const guide=source==="guides";
    if (guide && data.version!==3) continue;
    for (const r of data.references) {
      if (!r || r.kit!==kit || r.reason || typeof r.shop!=="string" || !r.shop.trim() || r.shop.length>90 ||
          typeof r.url!=="string" || !money(r.referenceCents) || !["优惠价","低价","在售价","预订价"].includes(r.label)) continue;
      const platform=guide?"taobao":r.platform;
      if (guide ? !/^https:\/\/tao\.hooos\.com\/goods_[\w-]{1,120}\.html$/.test(r.url) :
          !["jd","taobao","pinduoduo"].includes(platform) || !links[platform].test(r.url)) continue;
      const p=r.preorder;
      if ((r.label==="预订价" && !p) || (p && (typeof p!=="object" || Array.isArray(p)))) continue;
      const preorder=p ? {total:money(p.total),deposit:money(p.deposit),balance:money(p.balance),
        ship:typeof p.ship==="string" && p.ship.length<=32 ? p.ship : ""} : null;
      rows.push({platform,guide,shop:r.shop,url:r.url,label:r.label,referenceCents:r.referenceCents,preorder});
    }
  }
  return rows;
}
module.exports.dealers=dealers;
