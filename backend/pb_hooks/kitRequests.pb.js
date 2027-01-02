/// <reference path="../pb_data/types.d.ts" />

// 核对与更新在同一事务内完成。只认当前库的在架记录，匹配信息不写入申请。
onRecordUpdateRequest(e => {
  const app = e.app;
  const body = e.requestInfo().body;
  try {
    app.runInTransaction(tx => {
      const current = tx.findRecordById("kit_requests", e.record.id);
      const status = e.record.getString("status");
      if (current.getString("status") !== "pending" ||
          current.getString("ownerId") !== e.record.getString("ownerId") ||
          current.getString("title") !== e.record.getString("title") ||
          !["accepted","rejected"].includes(status)) throw new BadRequestError("请重新核对申请");
      if (status === "accepted") {
        const site = $os.getenv("LEMO_SHARED_ACCOUNT") === "1" && $os.getenv("LEMO_EDITION") === "legacy";
        const rows = tx.findRecordsByFilter("kits","id={:id}","",1,0,{id:body.matchedKit || ""});
        const kit = rows[0];
        if (!kit || kit.getString("name") !== body.matchedName ||
            kit.getBool("siteRetired") || kit.getBool("siteCatalog") !== site)
          throw new BadRequestError("请重新核对在架型号");
      }
      e.app = tx;
      e.next();
    });
  } finally { e.app = app; }
}, "kit_requests");
