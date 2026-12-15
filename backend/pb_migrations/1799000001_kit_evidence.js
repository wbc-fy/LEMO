/// <reference path="../pb_data/types.d.ts" />
// 复用改件与机体唯一关联。旧行保持空白，不能由历史关联推断已实测。
// updated 由 1793600000 创建。确认主体和实测结论仅由后台维护。
migrate((app) => {
  const links = app.findCollectionByNameOrId("mod_part_kits");
  const fields = { claim: 20, conditions: 240, evidence: 320, verifiedBy: 80,
    verifiedOn: 10, testedEvidence: 320, testedStatus: 20 };
  for (const name of Object.keys(fields)) {
    if (!links.fields.getByName(name)) links.fields.add(new TextField({ name, max: fields[name] }));
  }
  // 每次读取关联时复核父项和机体，避免孤儿行、草稿与下架数据泄露。
  //
  // ⚠ 这里必须用 `?=`（any/at-least-one-of），不能写 `=`：`partId`/`kitId` 是本仓约定的
  //   text-ID 列，不是 RelationField，规则里写 `partId.status` 会被 PB 直接判非法
  //   （0.40.5 实测原文：Invalid rule. Raw error: invalid left operand "partId.status" -
  //   field "partId" is not a valid relation）；只能用 `@collection` 子查询。
  //   而 `@collection.mod_parts.id = partId` 在目标集合有多行时是 **match-all**——要求
  //   所有 mod_parts 行的 id 都等于这一条的 partId，恒 false，导致作者/游客/反查全空
  //   （0.40.5 实测：2 kit + 2 part 时客与作者 list 均 200-空；旧集成夹具 1 kit + 1 part
  //   恰好测不出来）。`?=` 才是"存在一行 id 等于本行 partId"。
  //   条件仍合并在同一子查询里：草稿 part 的关联不会因库里另有 published part 而泄露
  //   （2 个 published + 1 draft 关联实测：游客只回 2、作者回自己的 3、非作者回 2）。
  //   kits 子查询同时挡住已删机体的孤儿关联；管理员分支保留后台读回（isAdmin 非超管）。
  const visible = "@collection.mod_parts.id ?= partId && @collection.kits.id ?= kitId && " +
    "(@collection.mod_parts.status ?= 'published' || " +
    "(@request.auth.id != '' && @collection.mod_parts.authorId ?= @request.auth.id) || " +
    "@request.auth.isAdmin = true)";
  links.listRule = visible;
  links.viewRule = visible;
  app.save(links);
}, (app) => {
  const links = app.findCollectionByNameOrId("mod_part_kits");
  for (const name of ["claim", "conditions", "evidence", "verifiedBy", "verifiedOn", "testedEvidence", "testedStatus"]) {
    links.fields.removeByName(name);
  }
  links.listRule = "";
  links.viewRule = "";
  app.save(links);
});
