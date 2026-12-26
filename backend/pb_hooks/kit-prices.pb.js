/// <reference path="../pb_data/types.d.ts" />
/* PB 容器时区为 UTC：5 19 UTC = 北京时间次日 03:05（跨日后合并当日最低价）。 */
cronAdd("kit_prices_daily", "5 19 * * *", () => {
  const key = $os.getenv("ONEBOUND_KEY");
  const secret = $os.getenv("ONEBOUND_SECRET");
  if (!key || !secret) return;
  const hour = Math.floor(Date.now() / 3600000);
  const sources = $app.findRecordsByFilter("kit_price_sources", "enabled = true", "kit,id", 0, 0);
  const quotes = new Map();
  const items = new Map();
  for (const source of sources) {
    const platform = source.getString("platform");
    const item = source.getString("item");
    const sku = source.getString("sku");
    const kit = source.getString("kit");
    const id = platform + "/" + item;
    try {
      if (!items.has(id)) {
        items.set(id, null);
        const url = "https://api-gw.onebound.cn/" + platform + "/item_get?num_iid=" + item +
          (platform === "jd" ? "&domain_type=jd" : "") + "&cache=no&key=" + encodeURIComponent(key) + "&secret=" + encodeURIComponent(secret);
        const response = $http.send({url, method:"GET", timeout:12});
        if (response.statusCode === 200) items.set(id, response.json.item);
      }
      const data = items.get(id);
      if (!data || String(data.num_iid) !== item) throw new Error();
      const variant = data.skus.sku.find(v => String(v.sku_id) === sku);
      if (!variant || !/^\d+(\.\d{1,2})?$/.test(String(variant.price))) throw new Error();
      const cents = Math.round(Number(variant.price) * 100);
      if (!Number.isSafeInteger(cents) || cents < 1 || !(Number(variant.quantity) > 0) ||
          /定金|订金|尾款|预[定订售购约]|二手|补款|意向金|订购|订货|先行款/.test([data.title,variant.properties_name].join(" "))) continue;
      const prices = quotes.get(kit) || {};
      prices[platform] = Math.min(prices[platform] || cents, cents);
      quotes.set(kit, prices);
    } catch {
      // 网络错误可能含带密钥的完整地址。
      console.warn("模型报价不可用", source.id);
    }
  }
  const store=require(__hooks+"/_kitprices.js");
  for (const [kit, prices] of quotes) {
    try { store.merge($app,hour,kit,prices); }
    catch { console.warn("模型报价未写入", kit, hour); }
  }
});

cronAdd("kit_prices_public", "*/5 * * * *", () => {
  const dir=$os.getenv("LEMO_PRICE_DIR");
  if (dir) require(__hooks+"/_kitprices.js").importFeed($app,dir,Math.floor(Date.now()/3600000));
});

routerAdd("GET","/api/lemo/kit-dealers",e=>{
  const kit=String((e.requestInfo().query || {}).kit || "");
  if (!/^[a-z0-9]{15}$/.test(kit)) return e.json(400,{error:"模型编号无效"});
  const dir=$os.getenv("LEMO_PRICE_DIR");
  const hour=Math.floor((Date.now()/3600000+8)/24)*24-8;
  const rows=dir ? require(__hooks+"/_kitprices.js").dealers(dir,hour,kit) : [];
  const reviewed=require(__hooks+"/_reviewprices.js").display($app,hour,kit);
  return e.json(200,{hour,rows:reviewed.concat(rows)});
});

cronAdd("kit_prices_reviewed","*/5 * * * *",()=>{
  require(__hooks+"/_reviewprices.js").publish($app,Math.floor(Date.now()/3600000),require(__hooks+"/_kitprices.js"));
});
