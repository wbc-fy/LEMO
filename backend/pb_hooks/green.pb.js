/// <reference path="../pb_data/types.d.ts" />
// 仅供隔离的审核进程使用。无客户端开关，无指定目标查询，无私信接口。
routerAdd(
  "POST",
  "/api/lemo/internal/green",
  (e) => {
    e.response.header().set("Cache-Control", "private, no-store");
    if ($os.getenv("LEMO_AI_REVIEW") !== "relaxed") throw new NotFoundError();
    if (["Origin", "Forwarded", "X-Forwarded-For", "X-Real-IP"].some((h) => e.request.header.get(h)))
      throw new NotFoundError();
    const key = $os.getenv("LEMO_GREEN_WORKER_TOKEN") || "";
    const supplied = e.request.header.get("X-Lemo-Green") || "";
    if (key.trim().length < 32 || $security.sha256(key) !== $security.sha256(supplied))
      throw new NotFoundError();
    const b = e.requestInfo().body || {},
      api = require(__hooks + "/_green.js");
    if (b.action !== "claim" && (typeof b.ticket !== "string" || typeof b.nonce !== "string"))
      throw new BadRequestError();
    try {
      if (b.action === "image") return api.image(e, b);
      let result;
      e.app.runInTransaction((tx) => {
        if (b.action === "claim") result = api.claim(tx);
        else if (b.action === "finish") result = api.finish(tx, b);
        else throw new BadRequestError();
      });
      return e.json(200, { result });
    } catch (err) {
      return e.json(409, { ok: false });
    }
  },
  $apis.bodyLimit(4096),
);

// 只保留去重标记，清理过期租约和不再需要的明细。回滚时不清理本月账本。
cronAdd("lemo_green_cleanup", "16 4 * * *", () => {
  if ($os.getenv("LEMO_AI_REVIEW") !== "relaxed") return;
  $app
    .db()
    .newQuery("UPDATE lemo_green_jobs SET state='expired',nonce='' WHERE state='claimed' AND at < {:cut}")
    .bind({ cut: Date.now() - 90000 })
    .execute();
  $app
    .db()
    .newQuery("UPDATE lemo_green_jobs SET record='',version='',nonce='' WHERE record!='' AND at < {:cut}")
    .bind({ cut: Date.now() - 200 * 86400000 })
    .execute();
});
