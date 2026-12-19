/// <reference path="../pb_data/types.d.ts" />
/**
 * posts.views 服务端计数（浏览上报路由）。批次4 首创（仅登录），批次5⑥ 放开匿名。
 *
 * likes 计数与点赞/收藏通知在 interactions.pb.js（user_interactions 事件被本文件
 * 与其分家注册会触发 JSVM 同 (事件,tag) 单注册坑，LESSONS §八.8——本文件不再
 * 注册任何 user_interactions 处理器）。
 *
 * POST /api/lemo/posts/view {legacyId} → posts.views +1，返回 {ok, views, deduped?}。
 *   - 匿名可上报（批次5⑥）：viewerKey = 登录用户 id，匿名 = "ip:" + e.realIP()；
 *   - 防刷 = post_views 集合 UNIQUE(postId,viewerKey,day)（迁移 1792528002）：
 *     同人同帖同日（UTC 日）只计一次，insert 冲突即 deduped 返回、不加计数。
 *     并发双请求由唯一索引兜底（输家冲突）。为什么不用内存/缓存：JSVM handler
 *     隔离作用域拿不到顶层变量、无 $app.cache/store 全局绑定（types.d.ts 查证）；
 *   - 行体积控制：cronAdd 每日清理 2 天前的 post_views 行（去重只需当日+昨日）；
 *   - P0-3 原子化（2026-10-22）：去重行写入与 views 自增包进 runInTransaction，
 *     自增改 raw UPDATE（views = COALESCE(views,0)+1）——旧路径两个独立 save 之间
 *     失败会留下"去重行已提交、计数未加"的静默永久少 1，且 getInt()+1 有并发丢更新；
 *     提交后回读 findRecordById 取真值再返回（自增前的 post 快照不可直接回给前端）；
 *   - 前端 PostViewTracker fire-and-forget 上报（sessionStorage 每帖一次去重是第一道，
 *     服务端 UNIQUE 是权威道），展示值不乐观 +1（刷新见真值）；
 *   - 整体 try/catch，错误详情只进服务端日志（R-23）；响应体固定中文文案；
 *   - 未知 legacyId → 404（批次5 种子迁移后 mock 帖 p1 等也有服务端行，正常都命中）。
 *
 * JSVM API 依据 backend/pb_data/types.d.ts（红线5）：routerAdd L67、e.realIP() L9611
 *   （信任代理头配置时取真实 IP，否则回落 RemoteIP——本地直连即对端地址）、
 *   e.auth 可选字段 L9597（无有效 token 时不载）、cronAdd L27（handler 无参无事件，
 *   不存在钩子链，无需 e.next()；$app 是全局绑定）、e.requestInfo().body、
 *   findFirstRecordByFilter L6801、record.getInt/set（⚠️ 没有 getNumber）。
 *
 * 终端路由 handler（return e.json(...)）无需 e.next()——四铁律④只约束 record 钩子链。
 */

routerAdd("POST", "/api/lemo/posts/view", (e) => {
  try {
    let legacyId = "";
    try {
      const info = e.requestInfo();
      if (info && info.body && info.body.legacyId) legacyId = String(info.body.legacyId);
    } catch (err) { /* 解析失败按缺参处理 */ }
    if (!legacyId) return e.json(400, { ok: false, error: "缺少 legacyId" });

    let post = null;
    try {
      post = e.app.findFirstRecordByFilter("posts", "legacyId={:id}", { id: legacyId });
    } catch (err) {
      post = null;
    }
    if (!post) return e.json(404, { ok: false, error: "帖子不存在" });

    // 去重键：登录用户跨设备同日合并；匿名按 IP（NAT 共享出口同日合并，演示级可接受）
    let viewerKey = "";
    try {
      viewerKey = e.auth && e.auth.id ? String(e.auth.id) : "ip:" + e.realIP();
    } catch (err) {
      viewerKey = "ip:unknown"; // realIP 异常兜底：宁可合并计数也不 500
    }
    const day = new Date().toISOString().slice(0, 10); // UTC 日，跨日再访重新计数

    // P0-3 原子化：去重行 + 计数自增同事务，自增走 SQL 表达式。
    //   旧路径两个独立 save 之间有失败间隙——去重行提交成功而计数没加，该访客
    //   该帖当天永不再计入（下次上报直接 deduped 返回）= 静默永久少 1；
    //   且 getInt("views")+1 的读与写之间有并发窗口，多人同日首访会丢更新。
    let deduped = false;
    e.app.runInTransaction((tx) => {
      try {
        const viewsCol = tx.findCollectionByNameOrId("post_views");
        tx.save(new Record(viewsCol, { postId: legacyId, viewerKey: viewerKey, day: day }));
      } catch (err) {
        deduped = true; // UNIQUE(postId,viewerKey,day) 冲突 = 同人同日重复浏览
        return; // 本事务无写入，提交即空操作
      }
      tx.db()
        .newQuery("UPDATE `posts` SET `views` = COALESCE(`views`, 0) + 1 WHERE `legacyId` = {:lid}")
        .bind({ lid: legacyId })
        .execute();
    });

    if (deduped) return e.json(200, { ok: true, deduped: true, views: post.getInt("views") });

    // 事务已提交，回读真值（post 是自增前的快照，不能直接回给前端）
    let viewsNow = post.getInt("views");
    try {
      const fresh = e.app.findRecordById("posts", post.id);
      if (fresh) viewsNow = fresh.getInt("views");
    } catch (err) { /* 帖刚被删：回落快照值 */ }
    return e.json(200, { ok: true, views: viewsNow });
  } catch (err) {
    console.log("[counters] view 路由异常: " + err);
    /* R-23：内部错误只进服务端日志，响应体给固定中文文案（不回传 String(err)）。 */
    return e.json(500, { ok: false, error: "操作失败，请稍后重试" });
  }
});

/* 每日 03:17（错峰整点）清理 2 天前的浏览去重行——去重只需当日+昨日窗口。
   cron handler 无事件参数（types.d.ts L27-31），$app 全局绑定取应用实例；
   全表遍历 + JS 比较 day 串（YYYY-MM-DD 字典序=时间序）：表被本 cron 自身封顶
   在 ~2 天行数，演示规模无压力（findAllRecords 只吃 dbx 表达式，JSVM 层最省事
   的过滤就是遍历，1792441602 同款用法）。整体 try/catch：清理失败只记日志，
   次日 cron 重试，绝不影响主服务。 */
/* PB 容器时区为 UTC：19:17 UTC = 北京时间次日 03:17（夜间窗口）。 */
cronAdd("post_views_cleanup", "17 19 * * *", () => {
  try {
    const cutoffDay = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000)
      .toISOString().slice(0, 10);
    const rows = $app.findAllRecords("post_views");
    let removed = 0;
    for (const r of rows) {
      if (!r) continue;
      if (r.getString("day") < cutoffDay) {
        try { $app.delete(r); removed++; } catch (err) { /* 已被删忽略 */ }
      }
    }
    if (removed > 0) console.log("[counters] post_views 清理 " + removed + " 行（day < " + cutoffDay + "）");
  } catch (err) {
    console.log("[counters] post_views 清理任务异常: " + err);
  }
});
