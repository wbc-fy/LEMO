/// <reference path="../pb_data/types.d.ts" />
/**
 * 安全整改 R-02/R-03/R-04：历史内容集合的「创建归属」服务端收口。
 *
 * 背景（第一轮红队报告）：
 *   posts / owned_models / virtual_collectibles / collection_sets / build_sessions /
 *   user_interactions 六个集合的 createRule 仍只有 `@request.auth.id != ''`，
 *   归属字段（authorId/ownerId）是普通 text，客户端可自带别人的 id 建行。
 *   规则只决定"谁能写"，不决定"他声称自己是谁"（LESSONS §八.27 同源）。
 *
 * 本迁移只收紧规则层；Request 钩子/触发器在后续迁移与 pb_hooks 中做纵深防御：
 *   - posts：authorId = 当前用户（更新侧保留管理员分支，供 /admin 处置）
 *   - user_interactions：ownerId = 当前用户；update 关闭（互动归属不可变）
 *   - owned_models / virtual_collectibles / collection_sets / build_sessions：
 *     ownerId = 当前用户
 *
 * 说明：PocketBase 超管不受集合规则限制，setup.mjs / 运营后台代建不受影响；
 *   普通管理员仍可按 updateRule 的 isAdmin 分支处置内容。
 *
 * down 精确还原到 1792229127/1792343522 的旧规则（仅回滚用；生产勿回滚）。
 */
migrate((app) => {
  const setRules = (name, rules) => {
    let col;
    try {
      col = app.findCollectionByNameOrId(name);
    } catch (e) {
      return;
    }
    for (const key of Object.keys(rules)) col[key] = rules[key];
    app.save(col);
  };

  setRules("posts", {
    createRule: "@request.auth.id != '' && authorId = @request.auth.id",
    updateRule: "authorId = @request.auth.id || @request.auth.isAdmin = true",
    deleteRule: "authorId = @request.auth.id || @request.auth.isAdmin = true",
  });

  setRules("user_interactions", {
    createRule: "@request.auth.id != '' && ownerId = @request.auth.id",
    updateRule: null,
    deleteRule: "@request.auth.id != '' && ownerId = @request.auth.id",
  });

  for (const name of ["owned_models", "virtual_collectibles", "collection_sets", "build_sessions"]) {
    setRules(name, {
      createRule: "@request.auth.id != '' && ownerId = @request.auth.id",
    });
  }
}, (app) => {
  const restore = (name) => {
    let col;
    try {
      col = app.findCollectionByNameOrId(name);
    } catch (e) {
      return;
    }
    col.createRule = "@request.auth.id != ''";
    if (name === "posts") {
      col.updateRule = "authorId = @request.auth.id || @request.auth.isAdmin = true";
      col.deleteRule = "authorId = @request.auth.id || @request.auth.isAdmin = true";
    }
    if (name === "user_interactions") {
      col.updateRule = "ownerId = @request.auth.id";
      col.deleteRule = "ownerId = @request.auth.id";
    }
    app.save(col);
  };
  for (const name of ["posts", "user_interactions", "owned_models", "virtual_collectibles", "collection_sets", "build_sessions"]) {
    restore(name);
  }
});
