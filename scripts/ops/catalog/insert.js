// 仅由发布器复制到隔离迁移目录。采集内容只作为 JSON 数据传递。
migrate((app) => {
  const kits = app.findCollectionByNameOrId("kits");
  const products = JSON.parse(toString($os.readFile("/tmp/lemo-cycle/batch.json")));
  if (!Array.isArray(products) || !products.length || products.length > 8) throw Error("批次无效");
  for (const item of products) {
    const existing = app.findRecordsByFilter(kits,
      "id={:id} || name={:name} || sourceUrl={:url} || manualUrl={:url} || (jan!='' && jan={:jan}) || (brand={:brand} && productNo!='' && productNo={:sku})",
      "", 1, 0, {id:item.id,name:item.name,url:item.sourceUrl,jan:item.jan || "",brand:item.brand,sku:item.productNo || ""});
    if (existing.length) throw Error("入库前发生冲突");
    const row = new Record(kits);
    for (const key of ["id","name","brand","sourceUrl","productType","grade","scale","jan","productNo"]) {
      if (item[key]) row.set(key,item[key]);
    }
    app.save(row);
  }
}, () => {
  // 已引用型号永不自动删除。
});
