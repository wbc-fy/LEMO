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
    for (const channel of ["all","jd","taobao","pinduoduo"]) {
      const file=dir+"/"+channel+"-"+hour+".json";
      let raw;
      try { raw=toString($os.readFile(file)); } catch { continue; }
      try {
        const data=JSON.parse(raw);
        if (data.hour!==hour || !Array.isArray(data.offers) || data.offers.length>300) throw new Error();
        const quotes=new Map();
        for (const row of data.offers) {
          if (!row || !/^[a-z0-9]{15}$/.test(row.kit) || !["taobao","jd","pinduoduo"].includes(row.platform) ||
              (channel!=="all" && channel!==row.platform) ||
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
