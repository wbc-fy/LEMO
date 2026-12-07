/// <reference path="../pb_data/types.d.ts" />
/**
 * 安全整改 R-14（2026-12-07 二轮复核）：shops.url 协议白名单的配套复核位。
 *
 * 背景：shops.url 由店主自维（迁移 1796100000 放开本人 update），前端此前没有任何
 * 协议校验，最终直接进 `<a href>`。`javascript:` / `data:` 直写 = 点开执行；
 * `http:` / 带 userinfo 的链 = 明文与钓鱼面。
 *
 * 两层落地：
 *   ① shopsguard.pb.js：create/update 校验 https 前缀 + 非空 host + 无 userinfo，
 *      非法 400 中文提示不续链；改链的店铺回「待复核」；
 *   ② 本迁移：新增布尔列 needsReview（= 该外链尚未经运营复核，消费端不渲染可点击
 *      外链），并把**存量非 https 脏链**回填成待复核（失败关闭：先不展示，等运营处置）。
 *
 * 幂等：字段 getByName 判重；回填 UPDATE 可重复执行。幂等与落库都靠**回读断言**兜底
 * （1798600000/1798700000 同款 fail-closed 教义，不吞异常）。
 */
migrate((app) => {
  const shops = app.findCollectionByNameOrId("shops");
  if (!shops.fields.getByName("needsReview")) {
    shops.fields.add(new BoolField({ name: "needsReview" }));
    app.save(shops);
  }

  /* 存量脏链回填（可重复执行）：非 https 开头（含 NULL/空串）一律先标待复核。
     SQLite 的 LIKE 对 ASCII 大小写不敏感，HTTPS:// 大写形态不会被误标。 */
  app.db().newQuery(
    "UPDATE shops SET needsReview = 1 WHERE (url IS NULL OR url NOT LIKE 'https://%')"
  ).execute();

  /* 回读验证①：列真的落库（内存对象改过不等于落库成功，PB 字段是活视图）。
     ⚠️ JSVM 形状（2026-12-07 临时实例探针）：字段的 `type` 是**方法**不是属性——
     `field.type()` → "bool"；直接读 `field.type` 得到函数、JSON.stringify 又不含
     type 键，照属性写会误判「迁移失败」。 */
  const fresh = app.findCollectionByNameOrId("shops").fields.getByName("needsReview");
  let typeName = "";
  try {
    typeName = fresh ? String(fresh.type()) : "";
  } catch (err) {
    typeName = "";
  }
  if (!fresh || String(fresh.name) !== "needsReview" || typeName !== "bool") {
    throw new Error(
      "shops.needsReview 未落库: name=" + (fresh ? String(fresh.name) : "<missing>") +
        " type=" + typeName
    );
  }

  /* 回读验证②：脏链没有漏标（漏一行 = 一条可点击的伪协议外链继续对外） */
  const left = new DynamicModel({ c: 0 });
  app.db()
    .newQuery(
      "SELECT COUNT(*) AS c FROM shops WHERE (url IS NULL OR url NOT LIKE 'https://%') AND needsReview != 1"
    )
    .one(left);
  if (Number(left.c || 0) !== 0) {
    throw new Error("shops 存量非 https 外链仍有 " + left.c + " 行未标记待复核");
  }
}, (app) => {
  /* down：**保留列**（PB 删字段会掉列 = 存量复核标记丢失；先例 1796100000 同款：
     安全状态列回滚不撤销）。恢复旧展示口径需由代码侧读取端忽略该列。 */
});
