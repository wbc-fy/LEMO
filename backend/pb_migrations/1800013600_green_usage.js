// 只存计量数据。与原任务同一事务写入，保留旧版按项计数和回退后的月度预扣。
migrate(
  (app) => {
    app.db().newQuery(`CREATE TABLE IF NOT EXISTS lemo_green_usage (
      ticket TEXT PRIMARY KEY,
      reserved INTEGER NOT NULL CHECK(reserved > 0),
      texts INTEGER NOT NULL CHECK(texts IN (0,1)),
      images INTEGER NOT NULL CHECK(images BETWEEN 0 AND 9),
      completed INTEGER NOT NULL DEFAULT 0 CHECK(completed BETWEEN 0 AND texts + images)
    )`).execute();
  },
  () => {
    // 回退时不退额度。旧钩子只使用原账本，再升级复用明细。
  },
);
