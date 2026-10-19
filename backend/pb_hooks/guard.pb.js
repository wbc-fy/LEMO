/// <reference path="../pb_data/types.d.ts" />
/**
 * ============================================================
 * 乐模 LEMO —— users 特权字段守卫（批次7：/admin 运营后台配套）
 * ============================================================
 * 职责：PB **无字段级写权限**（1792528005/008 注释在案）——users updateRule 放宽为
 *   `id = @request.auth.id || @request.auth.isAdmin = true`（1792614401）后，普通用户
 *   能 PATCH 自己整行，理论上可自带 isAdmin/official/verified/isBanned 提权或自我解封。
 *   本钩子在**请求级**对比 record.original()（DB 原值），把越权的特权字段静默回滚。
 *
 * 特权字段判定矩阵（谁是请求者 → 可改哪些特权字段）：
 *   - 超管（e.auth.isSuperuser()）：全部放行（setup.mjs 建 demo、/_/ 运营、步骤6 标记）
 *   - 管理员（e.auth.getBool("isAdmin")）：isAdmin/official/verified/isBanned/bannedUntil
 *     全放行——用户管理面板职能（手动置 verified、official 徽章、封禁、**指认其他管理员**）
 *   - 普通用户：五个特权字段**全部回滚**为原值（改自己的 name/bio/handle 等普通字段不受影响）
 *   - 匿名（注册，e.auth undefined）：create 时五字段一律压默认值（false/空）
 *
 * ⚠️ 与 moderation.pb.js 的关键差异：**本文件无拒绝分支**——越权不 throw（可用性优先，
 *   请求成功、其余字段照常生效、前端无需区分错误形状），只回滚特权字段后**恒 e.next()**。
 *   回滚语义 = record.set(特权字段, original().get(同字段))，再续链由核心持久化合并后的值。
 *
 * ⚠️ 高危关注点（探针必验）：verified 回滚**不能误伤邮箱验证确认流**。confirmVerification
 *   走 PB 独立 auth 路由（非 record update 请求），理论上不触发 onRecordUpdateRequest；
 *   若探针发现验证流被本钩子回滚 verified → 从 update 守卫移除 verified（保留 create 守卫，
 *   注册自带 verified 仍被压），登录门槛由 authRule 兜底。
 *
 * 事件占用：Create/Update Request × users 此前全仓零注册（moderation 占 posts/comments，
 *   tag 不同无撞单，铁律②按 (事件,tag) 判）。handler 自包含内联（顶层函数在 handler 内
 *   ReferenceError，LESSONS §八.8）。改本文件必须重启 serve 才生效（铁律①）。
 *
 * JSVM API 依据 backend/pb_data/types.d.ts（红线5）：
 *   onRecordCreateRequest L1331 / onRecordUpdateRequest L1342；
 *   RecordRequestEvent.record L9919 / RequestEvent.auth L9595（非超管 token 时 auth =
 *     服务端从 DB 实时加载的 users 行 → getBool("isAdmin") 读库值非 token 快照，撤权即时生效）；
 *   Record.original() L13137（ORIGINAL db 状态浅拷贝）/ get / getBool / set / isSuperuser L13545。
 */

/* ---------- 创建守卫：堵注册自带特权字段提权/自验证/预封禁 ---------- */
onRecordCreateRequest((e) => {
  // 超管豁免（置于 try 外：下游错误须原样上抛，不被 catch 吞后二次 next）：
  // setup.mjs 以超管 token 建 demo（verified:true/official:true 必须保留）
  if (e.auth && e.auth.isSuperuser()) {
    e.next();
    return;
  }
  try {
    const rec = e.record;
    if (rec) {
      rec.set("isAdmin", false);
      rec.set("official", false);
      rec.set("verified", false);   // verified 只经邮件确认流/超管手勾，不由注册请求自带
      rec.set("isBanned", false);   // 新用户不预封禁；bannedUntil 默认空不动
    }
  } catch (err) {
    console.log("[guard] users create 保护异常（放行，注册可用性优先）: " + err);
  }
  e.next(); // 本文件无拒绝分支：恒续行
}, "users");

/* ---------- 更新守卫：特权字段越权静默回滚 ---------- */
onRecordUpdateRequest((e) => {
  // 超管豁免（同 create：置于 try 外）
  if (e.auth && e.auth.isSuperuser()) {
    e.next();
    return;
  }
  let admin = false;
  try { admin = !!(e.auth && e.auth.getBool("isAdmin")); } catch (err) { admin = false; }
  if (admin) {
    // 管理员：五特权字段全放行（含指认其他管理员 isAdmin、封禁 isBanned/bannedUntil）
    e.next();
    return;
  }
  // 普通用户：特权字段全部回滚为 DB 原值（普通资料字段 name/bio/handle 不受影响）
  try {
    const rec = e.record;
    if (rec) {
      const orig = rec.original();
      if (orig) {
        rec.set("isAdmin", orig.get("isAdmin"));
        rec.set("official", orig.get("official"));
        rec.set("verified", orig.get("verified"));
        rec.set("isBanned", orig.get("isBanned"));
        rec.set("bannedUntil", orig.get("bannedUntil"));
      }
    }
  } catch (err) {
    console.log("[guard] users update 保护异常（放行）: " + err);
  }
  e.next();
}, "users");
