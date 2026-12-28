import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import { startPocketBase } from "./instance.mjs";
test("标签提议隔离、事务核验、并发保护和撤销", async (t) => {
  const { api, superuser, logs } = await startPocketBase(t);
  const sign = async (handle, isAdmin) => {
    const password = randomBytes(18).toString("hex");
    const user = await superuser.create("users", {
      handle,
      name: handle,
      password,
      passwordConfirm: password,
      verified: true,
      isAdmin,
    });
    if (isAdmin) await superuser.update("users", user.id, { isAdmin: true });
    return api.signIn("users", handle, password);
  };
  const player = await sign("tag_player", false),
    admin = await sign("tag_admin", true);
  const kit = "bandai002316367";
  const original = (
    await api.request("GET", "/api/collections/kits/records/" + kit)
  ).body;
  const edition = createHash("sha256")
    .update(
      JSON.stringify([
        kit,
        original.name,
        original.brand,
        original.productNo || "",
        original.version || "",
      ]),
    )
    .digest("hex");
  const changes = [
    { tagId: "hair.white", scope: "intrinsic", polarity: "absent" },
  ];
  const send = (c, action, body = {}) =>
    c.request("POST", "/api/lemo/kit-tags", {
      kit,
      edition,
      changes,
      head: "",
      action,
      ...body,
    });
  const ok = async (r) => {
    const result = await r;
    assert.equal(
      result.status,
      200,
      JSON.stringify(result.body) + logs().slice(-500),
    );
    return result.body;
  };
  assert.notEqual((await send(api, "submit")).status, 200);
  assert.notEqual((await send(player, "apply")).status, 200);
  assert.notEqual(
    (await player.tryCreate("kit_tag_decisions", { kit, edition })).status,
    200,
  );
  await ok(send(player, "submit"));
  assert.notEqual((await send(player, "submit")).status, 200);
  assert.deepEqual(await api.list("kit_tag_proposals", ""), []);
  const proposal = (await player.list("kit_tag_proposals", ""))[0].id;
  const { head } = await ok(send(admin, "approve", { proposal }));
  assert.equal(
    JSON.parse((await api.list("kit_tag_decisions", ""))[0].payload)[0]
      .polarity,
    "absent",
  );
  assert.notEqual((await send(admin, "apply")).status, 200);
  assert.notEqual(
    (await send(admin, "apply", { head, edition: "old" })).status,
    200,
  );
  await ok(send(admin, "undo", { head }));
  assert.equal(
    (await player.list("kit_tag_proposals", ""))[0].status,
    "pending",
  );
  assert.equal((await api.list("kit_tag_decisions", ""))[0].payload, "[]");
  assert.equal((await admin.list("kit_tag_audits", "")).length, 2);
});

test("撤下资料站链接后，原型号仍可在展柜中关联和读取", async t => {
  const {api, superuser} = await startPocketBase(t);
  const password = randomBytes(18).toString("hex");
  const handle = "catalog_owner";
  await superuser.create("users", {handle, name:handle, password, passwordConfirm:password, verified:true});
  const player = await api.signIn("users", handle, password);
  assert.deepEqual(await api.list("kits", 'sourceUrl ~ "hpoi.net"'), []);
  for (const [id, source] of [
    ["cnmodel00000011", ""],
    ["cnmodel00000013", "https://www.sina.cn/news/detail/5359869781084051.html"],
  ]) {
    const kit = await api.get("kits", id);
    assert.equal(kit.sourceUrl, source);
    const item = await player.create("owned_models", {
      ownerId:player.user.id, legacyId:"om_" + id, modelName:kit.name, kitId:id, status:"done",
      addedAt:new Date().toISOString(), cover:{gradient:["#112233","#223344"]},
    });
    const saved = await player.get("owned_models", item.id);
    assert.equal(saved.kitId, id);
    assert.equal((await api.get("kits", saved.kitId)).name, saved.modelName);
  }
  assert.equal((await api.get("kits", "auto87159e12d09")).productType, "拼装");
});
