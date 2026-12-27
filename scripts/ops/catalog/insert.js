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
    // 快照后管理员可能补录包装条码。事务内再次核对整码，避免把较长条码的子串当成同款。
    if (item.jan) {
      const barcode = String(item.jan);
      if (!/^\d{12,13}$/.test(barcode)) throw Error("包装条码格式无效");
      const full = barcode.padStart(13, "0");
      const short = full.startsWith("0") ? full.slice(1) : full;
      const matches = app.findRecordsByFilter(kits,
        "jan={:full} || jan={:short} || extraBarcodes~{:short}", "", 0, 0, {full,short});
      for (const match of matches) {
        const codes = [match.getString("jan"), ...match.getString("extraBarcodes").split(/\s+/)];
        if (codes.includes(full) || codes.includes(short)) throw Error("包装条码已收录，请核对版本");
      }
    }
    const row = new Record(kits);
    for (const key of ["id","name","brand","sourceUrl","productType","grade","scale","jan","productNo"]) {
      if (item[key]) row.set(key,item[key]);
    }
    app.save(row);
  }
}, () => {
  // 已引用型号永不自动删除。
});
