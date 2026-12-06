/// <reference path="../pb_data/types.d.ts" />
/**
 * ============================================================
 * 乐模 LEMO —— users 特权字段守卫（批次7：/admin 运营后台配套）
 *   批次10③ 扩职：+ 资料敏感词拦截（name/bio）+ handle 强制不可改（D4）
 * ============================================================
 * 职责一（批次7）：PB **无字段级写权限**（1792528005/008 注释在案）——users updateRule
 *   放宽为 `id = @request.auth.id || @request.auth.isAdmin = true`（1792614401）后，
 *   普通用户能 PATCH 自己整行，理论上可自带 isAdmin/official/verified/isBanned 提权
 *   或自我解封。本钩子在**请求级**对比 record.original()（DB 原值），把越权的特权
 *   字段静默回滚。
 * 职责二（批次10③）：name/bio 敏感词检查——users 的 Request 钩子已被本文件独占
 *   （铁律②同(事件,tag)单注册），故敏感词并入此处而非 moderation.pb.js。
 *   语义与 moderation 同款（词表 toLowerCase 子串包含，命中即 400 拒绝），差异：
 *   **update 只检查相对 original() 变化的字段**——存量违规词（词表后补/历史数据）
 *   不阻塞用户改 bio 以外的字段，也不阻塞任何正常编辑（R4 缓解）。
 * 职责三（批次10 D4）：handle 强制不可改——URL /u/[handle] 永久稳定 + 批次9
 *   authorHandle 快照/@提及 `_m<handle>` 全依赖 handle 不变；只约束 UI 挡不住
 *   API 直改，故 update 分支对**除超管外所有人**（含管理员）回滚 handle。
 *   超管是身份重建的唯一逃生口（/_/ 后台，运维留痕场景）。注册首写走 create 不受影响。
 *
 * 特权字段判定矩阵（谁是请求者 → 可改什么）：
 *   - 超管（e.auth.isSuperuser()）：全部放行（setup.mjs 建 demo、/_/ 运营、步骤6 标记）
 *   - 管理员（e.auth.getBool("isAdmin")）：isAdmin/official/verified/isBanned/bannedUntil
 *     全放行——用户管理面板职能（手动置 verified、official 徽章、封禁、**指认其他管理员**）；
 *     **handle 仍回滚**（职能是运营 flag 不是身份重建）；敏感词豁免（运营处置不被词表锁死）
 *   - 普通用户：五个特权字段 + handle **全部回滚**为原值；name/bio 改值过敏感词检查
 *   - 匿名（注册，e.auth undefined）：create 时特权字段一律压默认值（false/空）；
 *     name/bio 过敏感词检查（handle 有前端 zod 正则 + 注册后不可改，无需入检）
 *
 * ⚠️ 与 moderation.pb.js 的分支结构已同款（批次10 起）：本文件**有一个拒绝分支**
 *   ——敏感词命中 throw BadRequestError 且**不调 e.next()**（Request 链拒绝无广播
 *   义务，铁律④例外条款，§八.20）。特权/handle 越权仍是「改值续行」静默回滚
 *   （请求 200、其余字段照常生效、前端无需区分错误形状），但**回滚自身失败一律 503 拒绝**
 *   （V3.1.1：取不到 original / set 抛错时不能"照常放行"，那正好是提权落库的窗口）；
 *   回滚语义 = record.set(字段, original().get(同字段))，再续链由核心持久化合并后的值。
 *
 * ⚠️ 高危关注点（探针必验）：verified 回滚**不能误伤邮箱验证确认流**。confirmVerification
 *   走 PB 独立 auth 路由（非 record update 请求），理论上不触发 onRecordUpdateRequest；
 *   若探针发现验证流被本钩子回滚 verified → 从 update 守卫移除 verified（保留 create 守卫，
 *   注册自带 verified 仍被压），登录门槛由 authRule 兜底。
 *   authRefresh / confirmPasswordReset 同为独立 auth 路由，不经本钩子（批次10 探针⑥ 覆盖）。
 *
 * 事件占用：Create/Update Request × users 全仓仅本文件注册（moderation 占 posts/comments，
 *   tag 不同无撞单，铁律②按 (事件,tag) 判）。handler 自包含内联（顶层函数在 handler 内
 *   ReferenceError，LESSONS §八.8）。改本文件必须重启 serve 才生效（铁律①）。
 *
 * JSVM API 依据 backend/pb_data/types.d.ts（红线5）：
 *   onRecordCreateRequest L1331 / onRecordUpdateRequest L1342；
 *   RecordRequestEvent.record L9919 / RequestEvent.auth L9595（非超管 token 时 auth =
 *     服务端从 DB 实时加载的 users 行 → getBool("isAdmin") 读库值非 token 快照，撤权即时生效）；
 *   Record.original() L13137（ORIGINAL db 状态浅拷贝）/ get / getBool / getString / set / isSuperuser L13545；
 *   BadRequestError L1096-1098 / findAllRecords L6750（moderation 同款词表全读，几十行代价可忽略）。
 */

/* ---------- 创建守卫：压特权字段 + 注册资料敏感词 ---------- */
onRecordCreateRequest((e) => {
  // 超管豁免（置于 try 外：下游错误须原样上抛，不被 catch 吞后二次 next）：
  // setup.mjs 以超管 token 建 demo（verified:true/official:true 必须保留）
  if (e.auth && e.auth.isSuperuser()) {
    e.next();
    return;
  }
  const strict = $os.getenv("LEMO_SECURITY_STRICT") === "1";
  const secret = $os.getenv("TURNSTILE_SECRET") || "";
  /* R-06/R-25：生产严格模式下，验证码未配置 = 注册闸门不存在，必须 fail-closed。
     本地/测试仍允许 secret 为空（LEMO_SECURITY_STRICT!=1）。 */
  if (strict && (!secret || secret.startsWith("<"))) {
    throw new ApiError(503, "人机验证未配置，暂时无法注册");
  }
  if (secret && !secret.startsWith("<")) {
    const token = e.requestInfo().body.turnstileToken;
    if (typeof token !== "string" || !token || token.length > 2048) throw new BadRequestError("请先完成人机验证");
    let result;
    try { result = $http.send({
      url: $os.getenv("LEMO_VERIFY_URL") || "http://127.0.0.1:3000/api/turnstile/verify",
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }), timeout: 12,
    }); } catch { throw new ApiError(503, "人机验证暂不可用"); }
    if (result.statusCode >= 500) throw new ApiError(503, "人机验证暂不可用");
    if (result.statusCode !== 200 || !result.json || result.json.verified !== true) throw new BadRequestError("请重新完成人机验证");
  }
  let admin = false;
  try { admin = !!(e.auth && e.auth.getBool("isAdmin")); } catch (err) { admin = false; }
  const rec = e.record;
  if (!rec) {
    console.log("[guard] users create 事件缺少记录，拒绝");
    throw new ApiError(503, "暂时无法校验账号权限，请稍后重试");
  }
  // 特权字段压默认值是防提权的底线，**失败即拒**（不能"设不上就算了"）：
  // 之前整段包在 try 里，set 抛错就带着请求自带的 isAdmin/verified 落库。
  try {
    rec.set("isAdmin", false);
    rec.set("official", false);
    rec.set("verified", false);   // verified 只经邮件确认流/超管手勾，不由注册请求自带
    rec.set("isBanned", false);   // 新用户不预封禁；bannedUntil 默认空不动
  } catch (err) {
    console.log("[guard] users create 特权字段压制失败，拒绝: " + err);
    throw new ApiError(503, "暂时无法校验账号权限，请稍后重试");
  }
  /* R-05：处罚记录与账号分离——被处罚过的 handle 不能靠重新注册复活。
     处罚表读不到时：严格模式拒绝；非严格模式放行并留日志（与历史可用性口径兼容）。 */
  try {
    const handle = rec.getString("handle").trim();
    if (handle) {
      const hits = e.app.findRecordsByFilter(
        "user_sanctions",
        "active = true && handle = {:h}",
        "", 1, 0, { h: handle }
      );
      if (hits.length) throw new BadRequestError("该用户名已被封禁，请更换用户名");
    }
  } catch (err) {
    if (err instanceof BadRequestError) throw err;
    if (strict) {
      console.log("[guard] 处罚记录读取失败，严格模式拒绝注册: " + err);
      throw new ApiError(503, "暂时无法校验账号状态，请稍后重试");
    }
    console.log("[guard] 处罚记录读取失败，非严格模式放行: " + err);
  }
  // 敏感词：独立 try，词表读不到=全站已瘫，按可用性优先放行（与 moderation 同口径）
  let hitWord = "";
  try {
    // 批次10③：注册资料敏感词（name 主要来自注册表单；bio 注册不写、防御性同检）。
    // 管理员豁免（同 update 语义；超管已在顶部 early-return）
    if (!admin) {
      const text = (rec.getString("name") || "") + "\n" + (rec.getString("bio") || "");
      if (text.trim()) {
        const lower = text.toLowerCase();
        const words = e.app.findAllRecords("sensitive_words");
        for (let i = 0; i < words.length; i++) {
          const w = words[i];
          if (!w) continue;
          const word = (w.getString("word") || "").trim().toLowerCase();
          if (word && lower.indexOf(word) !== -1) {
            hitWord = w.getString("word") || word;
            break;
          }
        }
      }
    }
  } catch (err) {
    console.log("[guard] users create 敏感词检查异常，放行（可用性优先）: " + err);
  }
  if (hitWord) {
    // 拒绝分支：不调 e.next()（moderation 例外条款同款，§八.20），throw → 源请求 400
    throw new BadRequestError("资料包含违规词「" + hitWord + "」，请修改后重试", null);
  }
  e.next();
}, "users");

/* ---------- 更新守卫：特权字段/handle 越权静默回滚 + 改值敏感词 ---------- */
onRecordUpdateRequest((e) => {
  // 超管豁免（同 create：置于 try 外）
  if (e.auth && e.auth.isSuperuser()) {
    e.next();
    return;
  }
  let admin = false;
  try { admin = !!(e.auth && e.auth.getBool("isAdmin")); } catch (err) { admin = false; }
  const rec = e.record;
  let orig = null;
  try { orig = rec ? rec.original() : null; } catch (err) { orig = null; }
  if (!rec || !orig) {
    // 取不到 DB 原值 = 无法判断这行原来是什么，回滚无从下手；放行等于把提权原样落库。
    console.log("[guard] users update 取不到原值，拒绝");
    throw new ApiError(503, "暂时无法校验账号权限，请稍后重试");
  }
  /* R-05：管理员经 REST 封禁时也必须轮换 tokenKey + 写处罚记录（set-user-flag 路由
     同样是主通道；这里覆盖 /_/ 后台与任何直连 PATCH）。非管理员无法改 isBanned，不进入。 */
  if (admin) {
    const wasBanned = orig.getBool("isBanned");
    const nowBanned = rec.getBool("isBanned");
    if (!wasBanned && nowBanned) {
      try {
        rec.set("tokenKey", $security.randomString(50));
      } catch (err) {
        console.log("[guard] 封禁 tokenKey 轮换失败，拒绝: " + err);
        throw new ApiError(503, "暂时无法完成封禁，请稍后重试");
      }
      try {
        const until = rec.getString("bannedUntil") || "";
        let existing = null;
        try {
          existing = e.app.findFirstRecordByFilter(
            "user_sanctions", "userId = {:u} && active = true", { u: rec.id }
          );
        } catch (err) { existing = null; }
        if (existing) {
          existing.set("active", true);
          existing.set("handle", rec.getString("handle") || "");
          existing.set("until", until);
          e.app.save(existing);
        } else {
          const col = e.app.findCollectionByNameOrId("user_sanctions");
          e.app.save(new Record(col, {
            userId: rec.id,
            handle: rec.getString("handle") || "",
            reason: "管理员封禁",
            until: until,
            active: true,
            createdBy: e.auth.id,
          }));
        }
      } catch (err) {
        console.log("[guard] 封禁处罚记录写入失败: " + err);
        throw new ApiError(503, "暂时无法完成封禁，请稍后重试");
      }
    } else if (wasBanned && !nowBanned) {
      try {
        const rows = e.app.findRecordsByFilter(
          "user_sanctions", "userId = {:u} && active = true", "", 100, 0, { u: rec.id }
        );
        for (const row of rows) {
          row.set("active", false);
          e.app.save(row);
        }
      } catch (err) {
        console.log("[guard] 解封处罚记录更新失败（不阻断解封）: " + err);
      }
    }
  }
  // 前特权/handle 回滚：**失败即拒**。之前与敏感词共用一个 try，set 抛错就整段放行，
  // 正好是提权探针最想构造的窗口（改 isAdmin 的同时让回滚失败）。
  try {
    // 批次10 D4：handle 强制不可改——除超管外**含管理员**一律回滚
    rec.set("handle", orig.get("handle"));
    if (!admin) {
      // 普通用户：特权字段全部回滚为 DB 原值（资料字段 name/bio/gender/region/avatar 不受影响）
      rec.set("isAdmin", orig.get("isAdmin"));
      rec.set("official", orig.get("official"));
      rec.set("verified", orig.get("verified"));
      rec.set("isBanned", orig.get("isBanned"));
      rec.set("bannedUntil", orig.get("bannedUntil"));
    }
  } catch (err) {
    console.log("[guard] users update 特权字段回滚失败，拒绝: " + err);
    throw new ApiError(503, "暂时无法校验账号权限，请稍后重试");
  }
  // 敏感词：独立 try，读不到词表按可用性优先放行（内容审核，不是权限边界）
  let hitWord = "";
  try {
    if (!admin) {
      // 批次10③：敏感词只查**改值字段**（存量违规词不阻塞无关编辑，R4）
      const nameNow = rec.getString("name") || "";
      const bioNow = rec.getString("bio") || "";
      let text = "";
      if (nameNow !== (orig.getString("name") || "")) text += nameNow + "\n";
      if (bioNow !== (orig.getString("bio") || "")) text += bioNow;
      if (text.trim()) {
        const lower = text.toLowerCase();
        const words = e.app.findAllRecords("sensitive_words");
        for (let i = 0; i < words.length; i++) {
          const w = words[i];
          if (!w) continue;
          const word = (w.getString("word") || "").trim().toLowerCase();
          if (word && lower.indexOf(word) !== -1) {
            hitWord = w.getString("word") || word;
            break;
          }
        }
      }
    }
  } catch (err) {
    console.log("[guard] users update 敏感词检查异常，放行（可用性优先）: " + err);
  }
  if (hitWord) {
    // 拒绝分支：不调 e.next()（同上），throw → 源请求 400 + 中文提示（前端 toast 原样展示）
    throw new BadRequestError("资料包含违规词「" + hitWord + "」，请修改后重试", null);
  }
  e.next();
}, "users");

/* R-05：封禁记录与账号注销分离——封禁期内禁止自删跑路；管理员/超管仍可处置。
   非封禁用户的自删流程不变。处罚记录本身不随账号删除消失（user_sanctions 独立保留）。 */
onRecordDeleteRequest((e) => {
  if (!e.auth || e.auth.isSuperuser()) {
    e.next();
    return;
  }
  let admin = false;
  try { admin = !!e.auth.getBool("isAdmin"); } catch (err) { admin = false; }
  if (!admin && e.record && e.record.getBool("isBanned")) {
    throw new BadRequestError("封禁账号不能自行注销，请联系管理员", null);
  }
  e.next();
}, "users");

// 用户硬删时撤掉本人点赞与收藏。作品、评论和审计记录沿用原有保留语义。
onRecordAfterDeleteSuccess((e) => {
  try {
    for (const name of ["mod_part_likes", "mod_part_favorites", "comment_reactions"]) {
      const rows = e.app.findRecordsByFilter(name, "ownerId={:id}", "", 0, 0, { id: e.record.id });
      for (const row of rows) {
        try {
          e.app.delete(row);
        } catch (err) {
          console.log("[guard] 删除用户后的改件互动清理失败: " + row.id + " " + err);
        }
      }
    }
  } catch (err) {
    console.log("[guard] 删除用户后的关联查询失败: " + err);
  } finally {
    e.next();
  }
}, "users");
