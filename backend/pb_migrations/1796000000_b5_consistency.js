/// <reference path="../pb_data/types.d.ts" />
/**
 * 2026-11-23 ROADMAP 批 3 B5：一致性三件。
 *  ① private_messages + clientToken（text）+ 部分唯一索引 (senderId, clientToken)
 *    WHERE clientToken != ''：可重发消息的客户端请求标识，服务端去重账本
 *    （send 路由先查后建；双击/超时重发同 token 只产生一条）。
 *  ② collection_sets 规则收口（侦察实锤两缺陷）：
 *    - 旧 updateRule = 任意登录用户 → 任何人可改他人收藏集（归属缺陷）；
 *    - 旧 list/viewRule = 空串 → isPublic=false 的私密集公开可读（可见性缺陷）。
 *    新：list/view = isPublic=true || ownerId=本人；update/delete = ownerId=本人。
 *    公开收藏集/公开展柜消费面不受影响（公开集仍游客可读）；主人登录读自己全量。
 * 幂等：字段判重；规则按值覆写（重跑无副作用）。down 回旧规则（留痕可回退）。
 */
migrate((app) => {
  let pm;
  try { pm = app.findCollectionByNameOrId("private_messages"); } catch (e) { pm = null; }
  if (pm) {
    if (!pm.fields.getByName("clientToken")) {
      pm.fields.add(new TextField({ name: "clientToken" }));
      app.save(pm);
    }
    const arr = [];
    for (let i = 0; i < pm.indexes.length; i++) arr.push(String(pm.indexes[i]));
    const marker = "idx_private_messages_sender_client";
    if (!arr.some((sql) => sql.indexOf(marker) !== -1)) {
      arr.push("CREATE UNIQUE INDEX `" + marker + "` ON `private_messages` (`senderId`, `clientToken`) WHERE `clientToken` != ''");
      pm.indexes = arr;
      app.save(pm);
    }
  }
  let sets;
  try { sets = app.findCollectionByNameOrId("collection_sets"); } catch (e) { sets = null; }
  if (sets) {
    const READ = "isPublic = true || ownerId = @request.auth.id";
    const OWN = "ownerId = @request.auth.id";
    sets.listRule = READ;
    sets.viewRule = READ;
    sets.updateRule = OWN;
    sets.deleteRule = OWN;
    app.save(sets);
  }
}, (app) => {
  let sets;
  try { sets = app.findCollectionByNameOrId("collection_sets"); } catch (e) { sets = null; }
  if (sets) {
    sets.listRule = "";
    sets.viewRule = "";
    sets.updateRule = "@request.auth.id != ''";
    sets.deleteRule = null;
    app.save(sets);
  }
  // clientToken 列与索引保留（去重账本是数据，回滚规则不该丢消息标识）
});