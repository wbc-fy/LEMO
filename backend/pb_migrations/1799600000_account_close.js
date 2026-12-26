/// <reference path="../pb_data/types.d.ts" />
// 普通账号统一从校验当前密码的注销接口进入，禁止凭登录令牌直接删除。
migrate((app) => {
  const users = app.findCollectionByNameOrId("users");
  users.deleteRule = null;
  app.save(users);
}, (app) => {
  const users = app.findCollectionByNameOrId("users");
  users.deleteRule = "id = @request.auth.id";
  app.save(users);
});
