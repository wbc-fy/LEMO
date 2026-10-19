/// <reference path="../pb_data/types.d.ts" />
/**
 * 批次2 权限迁移：把"任意登录用户可改删任意行"收紧为"仅本人可改删自己的行"，
 * 并放开 users 的公开读（公开主页 /u/[handle] 需按 handle 查任意用户）。
 *
 * 收紧（update/delete）：
 *   - 含 ownerId 的业务集合（owned_models/virtual_collectibles/collection_sets/
 *     build_sessions/user_interactions）→ ownerId = @request.auth.id；
 *   - posts → authorId = @request.auth.id。
 *   读（list/view）保持公开 ""（展柜分享、广场、论坛本就公开浏览）；
 *   create 保持 @request.auth.id != ''（任意登录用户可建，归属由前端序列化器盖会话 id）。
 *
 * users（auth 集合）：
 *   - list/view 由 id=@request.auth.id 放开为 ""（公开资料：handle/name/bio/avatarStyle/verified）；
 *     email 仍受 emailVisibility=false 保护（PB 默认，非本人/非管理员不可见）——放开后由 REST 实证；
 *   - update/delete 保持 id=@request.auth.id（仅本人改删自己资料）；
 *   - create 保持 ""（注册需匿名建号）。
 *
 * notifications 不在此列：它无 ownerId 字段（全局演示通知），服务端按用户生成属批次4。
 * down 完整还原为收紧前规则（写=@request.auth.id != ''，users list/view=id=@request.auth.id）。
 */
migrate((app) => {
  const ownerRule = "ownerId = @request.auth.id";

  // ① 含 ownerId 的业务集合：update/delete 收紧为本人归属
  const ownerColls = [
    "owned_models",
    "virtual_collectibles",
    "collection_sets",
    "build_sessions",
    "user_interactions",
  ];
  for (const name of ownerColls) {
    let col;
    try {
      col = app.findCollectionByNameOrId(name);
    } catch (e) {
      continue;
    }
    col.updateRule = ownerRule;
    col.deleteRule = ownerRule;
    app.save(col);
  }

  // ② posts：按 authorId 隔离
  try {
    const posts = app.findCollectionByNameOrId("posts");
    posts.updateRule = "authorId = @request.auth.id";
    posts.deleteRule = "authorId = @request.auth.id";
    app.save(posts);
  } catch (e) {
    /* 集合缺失则跳过 */
  }

  // ③ users：放开公开读，update/delete 仍限本人（email 由 emailVisibility=false 隐藏）
  try {
    const users = app.findCollectionByNameOrId("users");
    users.listRule = "";
    users.viewRule = "";
    users.updateRule = "id = @request.auth.id";
    users.deleteRule = "id = @request.auth.id";
    // createRule 保持 ""（注册需匿名建号）
    app.save(users);
  } catch (e) {
    /* 集合缺失则跳过 */
  }
}, (app) => {
  const anyAuth = "@request.auth.id != ''";

  // 还原业务集合 + posts 的写规则
  const bizColls = [
    "owned_models",
    "virtual_collectibles",
    "collection_sets",
    "build_sessions",
    "user_interactions",
    "posts",
  ];
  for (const name of bizColls) {
    let col;
    try {
      col = app.findCollectionByNameOrId(name);
    } catch (e) {
      continue;
    }
    col.updateRule = anyAuth;
    col.deleteRule = anyAuth;
    app.save(col);
  }

  // 还原 users：list/view 收回本人
  try {
    const users = app.findCollectionByNameOrId("users");
    users.listRule = "id = @request.auth.id";
    users.viewRule = "id = @request.auth.id";
    users.updateRule = "id = @request.auth.id";
    users.deleteRule = "id = @request.auth.id";
    app.save(users);
  } catch (e) {
    /* 跳过 */
  }
});
