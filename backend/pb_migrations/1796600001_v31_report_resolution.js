/// <reference path="../pb_data/types.d.ts" />
// 前端运营动作通过原子事务处理，避免旧 REST 更新跨过并发状态检查。
migrate((app) => {
  const reports = app.findCollectionByNameOrId("reports");
  reports.updateRule = null;
  app.save(reports);
}, (app) => {
  const reports = app.findCollectionByNameOrId("reports");
  reports.updateRule = "@request.auth.isAdmin = true";
  app.save(reports);
});
