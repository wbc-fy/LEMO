// 只给核验通过且仍然缺图的原档案写入首图。事务内再次比对完整版本。
migrate((app) => {
  const items = JSON.parse(toString($os.readFile("/tmp/lemo-cycle/covers.json")));
  if (!Array.isArray(items) || !items.length || items.length > 8) throw Error("补图批次无效");
  for (const {row, sha, site, sku} of items) {
    const kit = app.findRecordById("kits", row.id);
    if (!/^[a-f0-9]{64}$/.test(sha) || kit.getStringSlice("photo").length ||
        kit.getString("photoCredit") || kit.getString("photoSourceUrl") ||
        Object.keys(row).some(key => kit.getString(key) !== row[key])) throw Error("档案或图片已变化");
    if (sku && !row.productNo && app.findRecordsByFilter("kits",
      "brand={:brand} && productNo={:sku}", "", 1, 0, {brand:row.brand, sku}).length)
      throw Error("品番已有其他档案");
    kit.set("photo", [$filesystem.fileFromPath("/tmp/lemo-cycle/"+sha+".jpg")]);
    kit.set("photoCredit", site);
    kit.set("photoSourceUrl", row.sourceUrl);
    app.save(kit);
  }
}, () => {
  // 已使用的实物图片不自动删除。
});
