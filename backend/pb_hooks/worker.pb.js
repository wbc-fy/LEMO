/// <reference path="../pb_data/types.d.ts" />
// 清理只需要“是否仍被引用”这一位。集合 listRule 的空页不能作为不存在的证据。
routerAdd("GET", "/api/lemo/worker/asset-reference", (e) => {
  if (!e.auth || (!e.auth.isSuperuser() && e.auth.collection().name !== "processing_workers")) {
    return e.json(403, { error: "需要加工服务身份" });
  }
  const job = e.app.findRecordById("upload_jobs", String(e.requestInfo().query.jobId || ""));
  const input = job.getString("inputKey");
  const output = job.getString("outputKey");
  const refs = e.app.findRecordsByFilter("mod_parts",
    "(glbKey != '' && glbKey = {:input}) || (processedKey != '' && processedKey = {:output})",
    "", 1, 0, { input, output });
  return e.json(200, { referenced: !!refs.length || !job.getString("partDeletedAt") });
});
