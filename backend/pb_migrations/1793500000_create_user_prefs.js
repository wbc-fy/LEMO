/// <reference path="../pb_data/types.d.ts" />
/**
 * 批次14（通知已读游标上服务端）：新集合 **user_prefs** = 每用户一行的私有偏好表。
 *
 * 起因（用户口述「现在每换一个设备消息就会重新弹出」）：批次14 铃铛徽标的「已读基线」
 *   落在 localStorage（键 `lemo.notifications.seen.<uid>`）。换设备 = 本机没有基线 =
 *   把全部历史通知当"新未读"重报一遍。零迁移方案当初登记过这条代价，现在到期兑现。
 *
 * 为什么不放 `users.notificationsReadAt`：users 的 list/view 是**公开读**（1792343522
 *   `up` 段刻意放开——官方主页要按 handle 查人、评论作者名覆盖要查 users 行），
 *   把游标挂上去等于公开「任意用户上次看消息的时间」。已读到哪一刻属本人私事 →
 *   单独一张私有表，本人可读写、别人一律读不到。
 *
 * 规则：list/view/create/update/delete 全 = `登录 && ownerId = 本人`。
 *   客户端可直接写（不必 pb_hooks 开路由，也不碰 guard.pb.js 的特权回滚名单——
 *   本表字段无任何权限语义，不存在提权面）；匿名/他人按 listRule 得 **200-空**
 *   （规则拒绝在 PB list 上是 200-空而非 403，§八.26 纪律，判权别靠状态码）。
 *
 * UNIQUE(ownerId)：一人一行，是「首次懒建 + 之后更新」的幂等前置——没有它，
 *   两端同时首写会留下多行，之后读到哪一行不确定（游标来回跳 = 徽标忽亮忽灭）。
 *
 * `notifReadAt` 用 text 存 PB 空格形 UTC 串（`YYYY-MM-DD HH:mm:ss`），与
 *   notifications.created 的过滤界同型（`notifications.ts` 里那张实测四值表：
 *   带毫秒/带 T/脏值三种写法全都 HTTP 200 但静默少算）。刻意不用 date 类型：
 *   这里要的只是一个写读两端都归一、可直接比较的单调字符串。
 *
 * REQUIRED_COLLECTIONS（setup.mjs）保持不动——闸门文案「✓ 14 个业务集合齐备」钦定，
 *   本集合不入清单（private_messages/reports/sensitive_words 同款处理）。
 * down：删整个集合。后果 = 所有人游标丢失、下次进消息页各重报一轮未读（可接受，
 *   留痕在此行）。
 */

const UNIQUE_MARKER = "idx_user_prefs_owner_unique";

migrate(
  (app) => {
    let col;
    try {
      col = app.findCollectionByNameOrId("user_prefs");
    } catch (e) {
      col = null;
    }
    if (col) return; // 已存在：幂等跳过（字段与规则以本迁移为首版真相，不再原地改）

    const SELF = "@request.auth.id != '' && ownerId = @request.auth.id";
    const created = new Collection({
      type: "base",
      name: "user_prefs",
      listRule: SELF,
      viewRule: SELF,
      createRule: SELF,
      updateRule: SELF,
      deleteRule: SELF,
      fields: [
        { name: "ownerId", type: "text", required: true },
        { name: "notifReadAt", type: "text", max: 30 },
      ],
      indexes: [
        "CREATE UNIQUE INDEX `" + UNIQUE_MARKER + "` ON `user_prefs` (`ownerId`)",
      ],
    });
    // 最小建表范式不自动补 created/updated（LESSONS §八.1）；后台排查"这人什么时候
    // 读的"要用得到，显式加（AutodateField 构造后 .add()，§八.11 实证写法）
    created.fields.add(new AutodateField({ name: "created", onCreate: true, onUpdate: false }));
    created.fields.add(new AutodateField({ name: "updated", onCreate: true, onUpdate: true }));
    app.save(created);
    console.log("[migrate user_prefs] user_prefs 就绪（ownerId UNIQUE + notifReadAt，规则=本人读写）");
  },
  (app) => {
    let col;
    try {
      col = app.findCollectionByNameOrId("user_prefs");
    } catch (e) {
      return; // 已不存在
    }
    app.delete(col);
  }
);
