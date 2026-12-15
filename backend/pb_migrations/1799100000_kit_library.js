/// <reference path="../pb_data/types.d.ts" />
// 一条 kits 代表一个可购买版本。机体编号用于聚合，不作为适配关系的主键。
migrate((app) => {
  const kits = app.findCollectionByNameOrId("kits");
  for (const name of ["machineCode","productNo","version","englishName","aliases","jan","releaseDate","priceJpy","sourceUrl","manualUrl","janUrl"]) {
    if (!kits.fields.getByName(name)) kits.fields.add(new TextField({name, max: name.endsWith("Url") ? 500 : 160}));
  }
  if (!kits.fields.getByName("photo")) kits.fields.add(new FileField({
    name:"photo", maxSelect:1, maxSize:5242880, mimeTypes:["image/jpeg","image/png","image/webp"], thumbs:["640x0"],
  }));
  kits.addIndex("idx_kit_product", true, "brand, productNo", "productNo != ''");
  kits.addIndex("idx_kit_jan", true, "jan", "jan != ''");
  kits.addIndex("idx_kit_machine", false, "machineCode", "");
  app.save(kits);

  // 数据来自各条记录中的厂商商品页、说明书和条码来源。保留同名历史记录供人工核对。
  const products = [
    {
      "id": "bandai002316367",
      "name": "MG 自由高达 Ver.2.0",
      "brand": "万代",
      "grade": "MG",
      "scale": "1/100",
      "machineCode": "ZGMF-X10A",
      "productNo": "2316367",
      "version": "Ver.2.0",
      "englishName": "Freedom Gundam Ver.2.0",
      "aliases": "自由 自由敢达 BANDAI",
      "jan": "4549660048831",
      "releaseDate": "2016-04-29",
      "priceJpy": "5390",
      "sourceUrl": "https://www.bandaispirits.co.jp/products/search/detail.php?grp_id=5325&prd_id=4549660048831000",
      "manualUrl": "https://manual.bandai-hobby.net/menus/detail/624",
      "janUrl": "https://www.amiami.jp/top/detail/detail?gcode=TOY-GDM-2958-R"
    },
    {
      "id": "bandai002143383",
      "name": "RG 自由高达",
      "brand": "万代",
      "grade": "RG",
      "scale": "1/144",
      "machineCode": "ZGMF-X10A",
      "productNo": "2143383",
      "version": "通常版",
      "englishName": "Freedom Gundam",
      "aliases": "自由 自由敢达 BANDAI",
      "jan": "4543112716255",
      "releaseDate": "2011-11-19",
      "priceJpy": "3080",
      "sourceUrl": "https://www.bandaispirits.co.jp/products/search/detail.php?grp_id=5325&prd_id=4543112716255000",
      "manualUrl": "https://manual.bandai-hobby.net/menus/detail/945",
      "janUrl": "https://www.amiami.jp/top/detail/detail?gcode=TOY-GDM-1435-R"
    },
    {
      "id": "bandai002304000",
      "name": "HGCE 自由高达",
      "brand": "万代",
      "grade": "HG",
      "scale": "1/144",
      "machineCode": "ZGMF-X10A",
      "productNo": "2304000",
      "version": "HGCE",
      "englishName": "Freedom Gundam",
      "aliases": "自由 自由敢达 BANDAI",
      "jan": "4543112967275",
      "releaseDate": "2015-08-08",
      "priceJpy": "2200",
      "sourceUrl": "https://www.bandaispirits.co.jp/products/search/detail.php?grp_id=5325&prd_id=4543112967275000",
      "manualUrl": "https://manual.bandai-hobby.net/menus/detail/463",
      "janUrl": "https://shopping.yahoo.co.jp/products/56816422b0"
    },
    {
      "id": "bandai002583176",
      "name": "MGEX 强袭自由高达",
      "brand": "万代",
      "grade": "MGEX",
      "scale": "1/100",
      "machineCode": "ZGMF-X20A",
      "productNo": "2583176",
      "version": "通常版",
      "englishName": "Strike Freedom Gundam",
      "aliases": "强自 强袭自由 敢达 BANDAI",
      "jan": "4573102633682",
      "releaseDate": "2022-11-19",
      "priceJpy": "17050",
      "sourceUrl": "https://www.bandaispirits.co.jp/products/search/detail.php?grp_id=5325&prd_id=4573102633682000",
      "manualUrl": "https://manual.bandai-hobby.net/menus/detail/646",
      "janUrl": "https://www.sofmap.com/product_detail.aspx?sku=23956390"
    },
    {
      "id": "bandai002211988",
      "name": "RG 强袭自由高达",
      "brand": "万代",
      "grade": "RG",
      "scale": "1/144",
      "machineCode": "ZGMF-X20A",
      "productNo": "2211988",
      "version": "通常版",
      "englishName": "Strike Freedom Gundam",
      "aliases": "强自 强袭自由 敢达 BANDAI",
      "jan": "4543112851390",
      "releaseDate": "2013-11-21",
      "priceJpy": "3850",
      "sourceUrl": "https://www.bandaispirits.co.jp/products/search/detail.php?grp_id=5325&prd_id=4543112851390000",
      "manualUrl": "https://manual.bandai-hobby.net/menus/detail/950",
      "janUrl": "https://www.sofmap.com/product_detail.aspx?sku=12172247"
    },
    {
      "id": "bandai002000728",
      "name": "MG 强袭自由高达",
      "brand": "万代",
      "grade": "MG",
      "scale": "1/100",
      "machineCode": "ZGMF-X20A",
      "productNo": "2000728",
      "version": "通常版",
      "englishName": "Strike Freedom Gundam",
      "aliases": "强自 强袭自由 敢达 BANDAI",
      "jan": "4543112480835",
      "releaseDate": "2006-12-23",
      "priceJpy": "5720",
      "sourceUrl": "https://www.bandaispirits.co.jp/products/search/detail.php?grp_id=5325&prd_id=4543112480835000",
      "manualUrl": "https://manual.bandai-hobby.net/menus/detail/545",
      "janUrl": "https://www.amiami.jp/top/detail/detail?gcode=GDS-5529A-R"
    }
  ];
  for (const data of products) {
    const seeded = app.findRecordsByFilter("kits", "id={:id}", "", 1, 0, {id:data.id})[0];
    if (seeded && !seeded.getString("productNo") && seeded.getString("name") === data.name) {
      for (const key of Object.keys(data)) seeded.set(key, data[key]);
      app.save(seeded);
      continue;
    }
    if (app.findRecordsByFilter("kits", "name={:title} || (brand={:brand} && productNo={:code}) || jan={:jan}", "", 1, 0,
      {title:data.name, brand:data.brand, code:data.productNo, jan:data.jan}).length) continue;
    const record = new Record(kits);
    for (const key of Object.keys(data)) record.set(key, data[key]);
    app.save(record);
  }

  for (const name of ["owned_models", "posts"]) {
    const col = app.findCollectionByNameOrId(name);
    if (!col.fields.getByName("kitId")) col.fields.add(new RelationField({ name:"kitId", collectionId:kits.id, maxSelect:1 }));
    col.addIndex("idx_" + name + "_kit", false, "kitId", "");
    app.save(col);
  }

  // 申请仅管理员能读。用户只能提交自己的新申请，不能直接写入公开资料。
  const admin = "@request.auth.isAdmin = true";
  const requests = new Collection({
    type:"base", name:"kit_requests", listRule:admin, viewRule:admin,
    createRule:'@request.auth.id != "" && @request.auth.isBanned != true && ownerId = @request.auth.id && status = "pending"',
    updateRule:admin, deleteRule:admin,
    fields:[
      {name:"ownerId", type:"relation", collectionId:app.findCollectionByNameOrId("users").id, maxSelect:1, required:true, cascadeDelete:true},
      {name:"title", type:"text", required:true, min:2, max:80},
      {name:"status", type:"select", maxSelect:1, values:["pending","accepted","rejected"], required:true},
    ],
  });
  requests.addIndex("idx_kit_request", true, "ownerId,title", "status = 'pending'");
  app.save(requests);
}, (app) => {
  // 有业务数据时禁止直接回退，先备份并迁移关联。
  for (const name of ["owned_models", "posts"]) {
    if (app.findRecordsByFilter(name, "kitId != ''", "", 1, 0).length) throw new Error("请先归档模型关联");
  }
  if (app.findRecordsByFilter("kit_requests", "id != ''", "", 1, 0).length) throw new Error("请先归档收录申请");
  app.delete(app.findCollectionByNameOrId("kit_requests"));
  for (const name of ["owned_models", "posts"]) {
    const col = app.findCollectionByNameOrId(name);
    col.removeIndex("idx_" + name + "_kit");
    col.fields.removeByName("kitId");
    app.save(col);
  }
  const kits = app.findCollectionByNameOrId("kits");
  for (const index of ["idx_kit_product","idx_kit_jan","idx_kit_machine"]) kits.removeIndex(index);
  // 保留机体行和既有 mod_part_kits 引用。
  for (const name of ["machineCode","productNo","version","englishName","aliases","jan","releaseDate","priceJpy","sourceUrl","manualUrl","janUrl","photo"]) kits.fields.removeByName(name);
  app.save(kits);
});
