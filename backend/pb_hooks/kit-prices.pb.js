/// <reference path="../pb_data/types.d.ts" />
cronAdd("kit_prices_hourly", "5 * * * *", () => {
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
          /定金|订金|尾款|预售|预定|二手|补款/.test([data.title,variant.properties_name].join(" "))) continue;
      const prices = quotes.get(kit) || {};
      prices[platform] = Math.min(prices[platform] || cents, cents);
      quotes.set(kit, prices);
    } catch {
      // 网络错误可能含带密钥的完整地址。
      console.warn("模型报价不可用", source.id);
    }
  }
  const collection = $app.findCollectionByNameOrId("kit_prices");
  for (const [kit, prices] of quotes) {
    try {
      const record = new Record(collection);
      record.set("kit", kit);
      record.set("hour", hour);
      for (const platform of Object.keys(prices)) record.set(platform, prices[platform]);
      $app.save(record);
    } catch { console.warn("模型报价未写入", kit, hour); }
  }
});
