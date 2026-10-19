/// <reference path="../pb_data/types.d.ts" />
/**
 * 批次2 数据迁移：把批次2 之前写入的"演示归属"存量行 ownerId/authorId 从 mock 常量
 * "u1" 重映射到演示账号的真实 PB id（按 email 动态查得，绝不硬编码——真实 id 因库而异）。
 *
 * 为什么需要：批次2 起 currentOwnerId() = 会话真实 id（演示账号 = gvxy… 之类），
 * 而 v0.2/v0.3 开发期序列化器用 CURRENT_USER_ID="u1" 落库。收紧写规则为
 * ownerId=@request.auth.id 后，ownerId="u1" 的旧行将无人可改删（无 id 为 "u1" 的用户），
 * 且演示账号按真实 id 查询也读不到它们。重映射后旧行归演示账号，隔离规则正常生效。
 *
 * 幂等：跑完后无 ownerId="u1" 残留 → 再跑为空操作；全新克隆（setup 前无 demo 用户 /
 * 无 u1 行）→ findAuthRecordByEmail 抛错或查无行，安全跳过。
 * 不可逆：down 无法区分"本就是 demo 的行"与"重映射来的行"，故 down 为空操作。
 *
 * 涉及集合：owned_models / virtual_collectibles / collection_sets / build_sessions /
 * user_interactions（ownerId）+ posts（authorId）。notifications 无 ownerId（全局通知，
 * 服务端按用户生成属批次4），不在此列。
 */
migrate((app) => {
  // 演示账号真实 id（按配置 email 动态查；查不到 = 全新库未 setup，直接跳过）
  let demoId = "";
  try {
    const demo = app.findAuthRecordByEmail("users", "demo@lemo.local");
    demoId = demo.id;
  } catch (e) {
    return; // 无演示账号 → 无可重映射目标
  }
  if (!demoId) return;

  // ① 五个含 ownerId 的业务集合：ownerId "u1" → demoId
  const ownerColls = [
    "owned_models",
    "virtual_collectibles",
    "collection_sets",
    "build_sessions",
    "user_interactions",
  ];
  for (const name of ownerColls) {
    let rows = [];
    try {
      rows = app.findRecordsByFilter(name, "ownerId = 'u1'", "", 1000, 0);
    } catch (e) {
      continue; // 集合不存在/无该字段 → 跳过
    }
    for (const r of rows) {
      if (!r) continue;
      r.set("ownerId", demoId);
      app.save(r);
    }
  }

  // ② posts 用 authorId：authorId "u1" → demoId
  let posts = [];
  try {
    posts = app.findRecordsByFilter("posts", "authorId = 'u1'", "", 1000, 0);
  } catch (e) {
    posts = [];
  }
  for (const p of posts) {
    if (!p) continue;
    p.set("authorId", demoId);
    app.save(p);
  }
}, (app) => {
  // 数据重映射不可逆（无法区分原生 demo 行与被重映射行）→ down 空操作
});
