/// <reference path="../pb_data/types.d.ts" />
/**
 * ============================================================
 * 乐模 LEMO —— 内容安全钩子（批次6②：敏感词过滤，发布侧拦截）
 *   批次11② 扩职：+ posts 特权/计数字段守卫（置顶·加精·计数越权回滚）
 *   批次12③ 扩职：+ 私信拦截（拉黑双向校验先于敏感词，仅 CreateRequest）
 *   批次13② 扩职：+ 封禁写拦截（isBanned 用户 create 一律拒绝，判定位分支链最前）
 *   R-12 复审：业务限流改独立原子计数表 rate_counters（不再数业务记录；删记录不能重置）
 * ============================================================
 * 职责一（批次6②）：帖子（posts）与评论（comments）的 create/update **请求级**拦截——
 *   命中 sensitive_words 词表即拒绝发布（用户拍板"直接拒绝"而非"先审后发"），
 *   返回 400 + 中文提示；前端 addComment/savePost 的 catch 会把 message 原样
 *   toast 给用户（ClientResponseError.message = 服务端 response.message）。
 * 职责二（批次11②）：posts 特权/计数字段守卫——updateRule 已放宽给管理员
 *   （迁移 1792873600，/admin 置顶/加精通道），作者本人 PATCH 整行随之可自带
 *   pinned/essence 提权或 likes/views/repliesCount 刷数。PB 无字段级写权限
 *   （guard.pb.js 职责一同款前提），本钩子在请求级对比 record.original()：
 *   - create：非超管非管理员一律压默认值（pinned/essence=false、likes/views/repliesCount=0，
 *     注册压特权字段同款语义；serializePost 白名单本就不含五字段，此处堵 API 直造）；
 *   - update：非超管非管理员五字段**改值续行静默回滚**（可用性优先：请求成功、
 *     正文编辑照常生效，恒 e.next()——顺带堵上存量的作者直 PATCH 计数洞）；
 *   - **R-20/R-21（2026-12-07 二轮复核追加四字段）**：time/lastReplyTime 是列表排序键
 *     （SORT_MAP "-pinned,-time"/"-pinned,-lastReplyTime"，自带 2099=置顶刷量）；
 *     isAd/adLabel 决定论坛流 isAd!=true 过滤与「广告/赞助」徽标（伪装官方广告/自隐身）。
 *     create 非管理员一律盖服务端当前时刻 + false/""；update 回滚成 original() 原值。
 *   - 管理员（e.auth.getBool("isAdmin") 实时读 DB，撤权即时生效）与超管放行
 *     （置顶/加精是其职能；官方广告帖也由运营直造）；钩子内部 app.save（notifier 顶帖
 *     计数/counters 浏览数）不走 API 请求链，天然不经本钩子，计数维护零互踩。
 * 职责三（批次12③）：私信（private_messages）create 拦截——拉黑校验**先于**敏感词：
 *   - user_blocks 双向单查（复合索引一次命中 (A拉黑B)||(B拉黑A)），比全表读词轻；
 *     被拉黑者不应再收到内容级反馈（词名泄露拦截逻辑给骚扰者）；
 *   - 命中文案区分两类（刻意选择：用户有权知道发不出去的原因，贴吧同语义）：
 *     被对方拉黑 →「对方拒收你的私信」/ 自己拉黑了对方 →「你已将对方加入黑名单，
 *     移除后才能发送」；查询自身异常一律放行 + 日志（可用性优先既有教义）；
 *   - 敏感词检查（text 列，max 500 由迁移字段约束服务端兜底）；
 *   - **UpdateRequest 不加 private_messages**——私信写入即终态不可编辑（无更新通道）。
 * 职责四（批次13②）：封禁写拦截——isBanned 用户的 posts/comments/私信 create 一律拒绝：
 *   - 为什么服务端也要拦（前端 BanKickListener realtime 踢出已做 UI 层）：PB JWT
 *     无状态，authRule 只拦登录/refresh——被踢用户的旧 token 到期前仍能 API 直写，
 *     本判定是数据面对偶兜底（用户拍板 Q4：两层都做）；
 *   - 判定放分支链**最前**（先于拉黑与敏感词）：封禁是最粗粒度闸门，被封禁者不应
 *     再收到内容级反馈（批次12 拉黑先于敏感词同款排序逻辑）；
 *   - bannedUntil 到期自动放行：PB UTC "YYYY-MM-DD HH:MM:SS…" 形字符串字典序=时间序，
 *     与 authRule `bannedUntil < @now` 同语义（空 bannedUntil 视同永久；解封=只清
 *     isBanned bool，红线10 既有约定）；
 *   - 超管/isAdmin 豁免（敏感词同款判定，e.auth.getBool 实时读 DB 撤权即时生效）；
 *     e.auth 为空=匿名（Request 钩子先于 API 规则执行）跳过——create 规则自会拒；
 *   - **update 不加**（编辑旧内容拦截=次生面记 backlog：本钩子 update 已担特权回滚
 *     职责，authRule+前端踢出已断新会话主路径）；
 *   - 拒绝分支 throw 不 next = §八.20 例外同款；客户端匹配一律 includes（§八.36 尾点坑）。
 *
 * 为什么用 onRecordCreateRequest/onRecordUpdateRequest（请求级钩子）：
 *   - After 系钩子（onRecordAfterCreateSuccess）触发时已持久化，只能"删了再说"，
 *     且 Create×comments 的 After 已被 notifier.pb.js 占用（铁律②同(事件,集合tag)
 *     全局仅第一注册生效）；
 *   - 请求级钩子在核心持久化 handler **之前**执行：拒绝 = throw ApiError（源请求
 *     400 整体回滚，LESSONS §八.8 实证）；放行 = e.next() 续链。
 *   - onRecordCreateRequest/onRecordUpdateRequest 在本文件之前全仓零注册（grep 实证），
 *     与现有 After 系事件名不同，无单注册冲突。
 *
 * ⚠️ 本文件 handler 与既有三文件（notifier/interactions/counters）的关键差异：
 *   **不是 finally{e.next()} 模板**——拒绝分支绝不能调 e.next()（调了 = 链继续 =
 *   内容照样入库）；只有放行分支才 next。词表异常时返回 503。
 *
 * 匹配语义：待检文本与词条都 toLowerCase 后**子串包含**，命中任一词即拒。
 *   - posts 检查 title + excerpt + tags（tags 来自正文 #话题，也是用户输入）；
 *   - comments 检查 text；
 *   - update 同样全量检查（e.record 为合并请求体后的终态，防"编辑改成违规"绕过）。
 * 性能：每请求 findAllRecords("sensitive_words") 全表读（几十行 SQLite，代价可忽略），
 *   **不做 store 缓存**——运营在 /_/ 后台改词即时生效，无缓存失效一致性问题；
 *   词表涨到千级再考虑 $app.store() 懒加载 + After×sensitive_words 失效钩子。
 * 豁免：超管（e.auth.isSuperuser()）不检查——管理端在 /_/ 后台修种子/处置内容
 *   不应被词表锁死；钩子/服务端内部 e.app.save() 不走 API 请求链，天然不经本钩子。
 *
 * JSVM API 依据 backend/pb_data/types.d.ts（红线5，别凭记忆写）：
 *   onRecordCreateRequest L1331 / onRecordUpdateRequest L1342（...tags 多集合注册）；
 *   RecordRequestEvent L9919-9922（record?/collection?/auth + 全部响应方法）；
 *   BadRequestError L1096-1098（构造 400 + 自定义 message）；
 *   findAllRecords L6750；Record.getString / Record.isSuperuser L13545；
 *   Record.original() L13137（ORIGINAL db 状态浅拷贝）/ Record.getBool（guard.pb.js
 *   同款管理员判定：e.auth 非超管 token 时 = 服务端实时加载的 users 行）；
 *   handler 必须自包含内联（顶层函数在 handler 内 ReferenceError，LESSONS §八.8）。
 * 铁律提醒：改本文件必须重启 serve（pb:serve 窗口 Ctrl+C 重开）才生效。
 */

/* ---------- 创建拦截：posts + comments ---------- */
onRecordCreateRequest((e) => {
  const shared = typeof $os !== "undefined" && $os.getenv("LEMO_SHARED_ACCOUNT") === "1" &&
    $os.getenv("LEMO_EDITION") === "legacy" && e.auth && !e.auth.isSuperuser();
  require(__hooks + "/_edition.js").guardWrite(e, false);
  // 超管豁免（管理端处置/修种子不被词表锁死）。置于 try 之外：e.next() 的下游
  // 错误须原样上抛，不能被检查 catch 吞掉后二次 next（双 next = 链错乱）。
  const superuser = !!(e.auth && e.auth.isSuperuser());
  if (e.collection.name !== "posts" || e.record.getString("status") !== "draft")
    require(__hooks + "/_phoneGate.js").check(e.auth);
  if (superuser && e.collection?.name !== "comments") {
    /* R-11：超管/运营代发帖子不拦配额，但带图时照常结算入账（comments 无媒体字段）。 */
    require(__hooks + "/_mediaquota.js").commit(e, "create");
    return;
  }
  // 批次11②：posts 特权/计数字段压制——非管理员创建一律压默认值（guard 注册压制同款；
  // 管理员放行：置顶/加精帖可由 /admin 直造。独立 try：压制异常不连累敏感词检查）
  let admin = false;
  try { admin = !!(e.auth && e.auth.getBool("isAdmin")); } catch (err) { admin = false; }
  // 批次13② 职责四：封禁写拦截（分支链最前——被封禁者不应再收到内容级反馈）。
  // e.auth 判空：Request 钩子先于 API 规则执行，匿名请求也会进 handler（规则自会拒，
  // 此处跳过）；admin/超管豁免同上。bannedUntil 字符串字典序比较（PB UTC 定长格式，
  // 字典序=时间序；空串视同永久）。判定自身异常放行+日志（可用性优先既有教义）。
  let banMsg = "";
  try {
    if (e.auth && !admin && e.auth.getBool("isBanned")) {
      const until = e.auth.getString("bannedUntil") || "";
      const nowPB = new Date().toISOString().slice(0, 19).replace("T", " ");
      if (!until || until >= nowPB) banMsg = "账号已被封禁";
    }
  } catch (err) {
    /* R-05 复审：封禁是权限边界，判定异常不得放行。 */
    console.log("[moderation] 封禁判定异常，拒绝: " + err);
    throw new ApiError(503, "暂时无法校验账号状态，请稍后重试");
  }
  if (banMsg && !superuser) {
    throw new BadRequestError(banMsg, null);
  }
  /* R-12 复审：账号级 + 目标级业务限流（封禁之后、内容校验之前）。
     计数落在独立原子表 rate_counters（迁移 1798800000）：每条判定 = 单条
     `INSERT … ON CONFLICT(bucket,windowStart) DO UPDATE SET count=count+1
      WHERE count < {:limit}`，rowsAffected=0 即超额 → 429。**不再按 comments /
     private_messages 业务记录计数**——用户或管理员删除记录后计数会归零，
     「删了再发」可无限绕过（本批复审的缺陷本体）。
     窗口由服务端按固定长度向下取整，不接受客户端输入；阈值 LEMO_LIMIT_* 可覆盖。
     SQL/查询异常按 fail-closed 503 拒绝（限流层故障不退化为无限流）。
     超管豁免；isAdmin 与既有语义保持一致——不豁免业务限流。 */
  try {
    const rrec = e.record;
    const rcol = e.collection ? String(e.collection.name) : "";
    if (e.auth && !superuser && rrec) {
      const rates = require(__hooks + "/_ratecounters.js");
      const risk = require(__hooks + "/_communitylimits.js");
      if (rcol === "posts") {
        rates.enforce(e, [{
          bucket: "post:user:" + e.auth.id, windowSeconds: 600, limitEnv: "LEMO_LIMIT_POST_PER_10MIN",
          fallback: 15, message: "创建笔记太频繁，请稍后再试",
        }].concat(risk.duplicate(e, rcol)));
      } else if (rcol === "comments") {
        const entries = [{
          bucket: "comment:user:" + e.auth.id,
          windowSeconds: 60,
          limitEnv: "LEMO_LIMIT_COMMENT_PER_MIN",
          fallback: 10,
          message: "评论太频繁，请稍后再试",
        }];
        /* 目标桶只在 postId 可解析时占位：空目标随后会以 400 拒绝，
           不该把无效请求计进公共的 "comment:target:" 桶 */
        const postId = rrec.getString("postId") || "";
        if (postId) {
          entries.push({
            bucket: "comment:target:" + postId,
            windowSeconds: 60 * 60,
            limitEnv: "LEMO_LIMIT_COMMENT_TARGET_PER_HOUR",
            fallback: 60,
            message: "这个作品的评论太频繁，请稍后再试",
          });
        }
        rates.enforce(e, entries.concat(risk.duplicate(e, rcol)));
      } else if (rcol === "private_messages") {
        require(__hooks+"/_dm.js").enforce(e,rrec);
      }
    }
  } catch (err) {
    if (err && err.status === 429) {
      require(__hooks + "/_communitylimits.js").noteBlock(e);
      throw err;
    }
    console.log("[moderation] 业务限流检查异常，拒绝: " + err);
    throw new ApiError(503, "暂时无法校验操作频率，请稍后重试");
  }
  try {
    const prec = e.record;
    const pcol = e.collection ? String(e.collection.name) : "";
    if (prec && pcol === "posts" && !admin && e.auth) {
      prec.set("pinned", false);
      prec.set("essence", false);
      prec.set("likes", 0);
      prec.set("views", 0);
      prec.set("repliesCount", 0);
      /* R-20/R-21（2026-12-07 复核）：排序键与广告标识也是客户端可自带字段。
         time/lastReplyTime 是列表排序键（SORT_MAP："-pinned,-time" /
         "-pinned,-lastReplyTime"），自带 2099 年 = 置顶刷量；isAd/adLabel 决定
         论坛流 isAd!=true 过滤与「广告/赞助」徽标 = 可伪装官方广告或自隐身。
         非管理员一律由服务端写当前时刻与安全默认值（管理员直造官方广告需保留）。 */
      const nowIso = new Date().toISOString();
      prec.set("time", nowIso);
      prec.set("lastReplyTime", nowIso);
      prec.set("isAd", false);
      prec.set("adLabel", "");
      /* R-02：作者身份由服务端钉死；客户端自带的 authorId/authorName/authorAvatar/
         authorHandle 一律覆盖。overlayAuthors 只在 authorId 命中真实用户时覆盖快照，
         所以这里必须同时写快照，才能堵住“不存在的 authorId + 官方昵称”的冒名。 */
      prec.set("authorId", e.auth.id);
      prec.set("authorName", e.auth.getString("name") || e.auth.getString("handle") || "乐模用户");
      prec.set("authorHandle", e.auth.getString("handle"));
      prec.set("authorAvatar", e.auth.publicExport().avatarStyle || null);
    }
  } catch (err) {
    /* R-02 复审：作者/运营字段压制失败不得带着客户端值落库。 */
    console.log("[moderation] posts create 特权压制异常，拒绝: " + err);
    throw new ApiError(503, "暂时无法校验帖子权限，请稍后重试");
  }
  // 批次12③ 职责三：私信拉黑双向校验（先于敏感词）。findFirstRecordByFilter 一次
  // 命中双向（blockerId/blockedId 两个析取支都走 idx_ub_blocker_blocked 复合索引），
  // 无行放行，查询异常拒绝；命中按 blockerId 归属区分文案。
  // 拒绝分支 throw 不 next = §八.20 例外同款（Request 链拒绝无广播义务）。
  if(e.collection.name==="private_messages"&&require(__hooks+"/_youth.js").blocked(e.app,e.record.getString("recipientId")))throw new ForbiddenError("对方拒收你的私信");
  let blockMsg = "";
  try {
    const brec = e.record;
    const bcol = e.collection ? String(e.collection.name) : "";
    if (brec && bcol === "private_messages") {
      const a = brec.getString("senderId") || "";
      const b = brec.getString("recipientId") || "";
      if (a && b) {
        const blk=e.app.findRecordsByFilter("user_blocks",
          "(blockerId={:a} && blockedId={:b}) || (blockerId={:b} && blockedId={:a})","",1,0,{a:e.auth.id,b})[0];
        if (blk) {
          blockMsg = (blk.getString("blockerId") || "") === a
            ? "你已将对方加入黑名单，移除后才能发送"
            : "对方拒收你的私信";
        }
      }
    }
  } catch (err) {
    throw new ApiError(503,"暂时无法校验私信权限");
  }
  if (blockMsg) {
    throw new BadRequestError(blockMsg, null);
  }
  let hitWord = "";
  try {
    const rec = e.record;
    const colName = e.collection ? String(e.collection.name) : "";
    let text = "";
    if (rec && colName === "posts") {
      text = (rec.getString("title") || "") + "\n" + (rec.getString("excerpt") || "");
      const tags = rec.get("tags"); // json 列：数组或 null
      text += "\n" + (Array.isArray(tags) ? tags.join("\n") : rec.getString("tags"));
    } else if (rec && colName === "comments") {
      text = rec.getString("text") || "";
    } else if (rec && colName === "private_messages") {
      // 批次12③：私信正文（拉黑校验已在上方先行，此处只查内容词）
      text = rec.getString("text") || "";
    }
    if (text) {
      hitWord = require(__hooks + "/_wordFilter.js").match(e.app, text);
    }
  } catch (err) {
    // 词表异常时阻止写入。
    throw new ApiError(503, "暂时无法审核，请稍后重试");
  }
  if (hitWord && !superuser) {
    // 拒绝分支：不调 e.next()（链截断=核心持久化不执行），throw → 源请求 400
    throw new BadRequestError("内容包含违规词「" + hitWord + "」，请修改后重试", null);
  }
  if (e.collection && e.collection.name === "comments") {
    if (!e.auth || (!superuser && e.auth.collection().name !== "users")) {
      throw new BadRequestError("请登录后发表评论");
    }
    const rec = e.record;
    let actor = e.auth;
    if (superuser) {
      const authors = e.app.findRecordsByFilter("users", "id={:id}", "", 1, 0, { id: rec.getString("authorId") });
      if (!authors.length) throw new BadRequestError("评论作者不存在");
      actor = authors[0];
    }
    const submittedKind = rec.getString("targetType");
    const kind = submittedKind || "post";
    const targetId = rec.getString("postId");
    if (kind !== "post" && kind !== "mod_part" && kind !== "kit" && kind !== "owned") throw new BadRequestError("评论目标类型无效");
    let target;
    try {
      if (kind === "post") {
        const posts = e.app.findRecordsByFilter("posts", "legacyId={:id}", "", 2, 0, { id: targetId });
        if (posts.length !== 1) throw new Error("帖子编号不可解析");
        target = posts[0];
      } else {
        // 共享型号在下方真正保存前向公开工具库核对，和评论一起提交。
        target = shared && (kind === "kit" || kind === "owned") ? { id: targetId } :
          e.app.findRecordById(kind === "owned" ? "owned_models" : kind === "kit" ? "kits" : "mod_parts", targetId);
      }
    } catch (err) {
      throw new BadRequestError("评论目标不存在或不可见");
    }
    if (!shared && kind === "owned" && (!target.getBool("isPublic") || target.getString("reviewKey") || target.getBool("commentsClosed") || !e.app.canAccessRecord(target, e.requestInfo(), target.collection().viewRule))) throw new BadRequestError("藏品不可见或已关闭留言");
    if (kind !== "kit" && kind !== "owned" && target.getString("status") !== "published" &&
        (kind === "mod_part" || (target.getString("authorId") !== e.auth.id && !admin && !superuser))) {
      throw new BadRequestError("评论目标不存在或不可见");
    }
    const youth=require(__hooks+"/_youth.js");
    if(kind!=="kit" && !(shared && kind==="owned") && youth.blocked(e.app,target.getString(kind==="owned"?"ownerId":"authorId")))throw new ForbiddenError("评论已关闭");
    if (submittedKind || !superuser) rec.set("targetType", kind);
    rec.set("postRecord", kind === "post" ? target.id : "");
    rec.set("ownedRecord", kind === "owned" ? target.id : "");
    rec.set("kitRecord", kind === "kit" ? target.id : "");
    rec.set("partRecord", kind === "mod_part" ? target.id : "");
    rec.set("authorId", actor.id);
    rec.set("authorName", actor.getString("name") || actor.getString("handle") || "乐模用户");
    rec.set("authorHandle", actor.getString("handle"));
    rec.set("authorAvatar", actor.publicExport().avatarStyle || null);
    if (!rec.getString("legacyId")) rec.set("legacyId", $security.randomString(24));
    const parentId = rec.getString("parentId");
    const targetFilter = kind === "post" ? "(targetType='' || targetType='post')" : "targetType='" + kind + "'";
    if (parentId) {
      let parent;
      try {
        parent = e.app.findFirstRecordByFilter("comments", "legacyId={:parent} && postId={:id} && " + targetFilter, { parent: parentId, id: targetId });
      } catch (err) {
        throw new BadRequestError("父评论不属于当前作品");
      }
      if (parent.getString("parentId") || parentId === rec.getString("legacyId")) {
        throw new BadRequestError("请回复当前作品的顶层评论");
      }
      if(youth.blocked(e.app,parent.getString("authorId")))throw new ForbiddenError("回复已关闭");
      const handle = rec.getString("replyToHandle");
      if (handle && handle !== parent.getString("authorHandle")) {
        const participants = e.app.findRecordsByFilter(
          "comments", "parentId={:parent} && postId={:id} && authorHandle={:handle} && " + targetFilter,
          "", 1, 0, { parent: parentId, id: targetId, handle }
        );
        if (!participants.length) rec.set("replyToHandle", "");
        else if(youth.blocked(e.app,participants[0].getString("authorId")))throw new ForbiddenError("回复已关闭");
      }
    } else {
      rec.set("replyToHandle", "");
    }
  }
  /* R-11：帖子配图计入用户媒体总容量（create/update 同一入口：原子预留 → 放行 → 结算）。
     comments/private_messages 无媒体字段，commit 内部直接续链。 */
  if (e.auth && !e.auth.isSuperuser() && e.collection.name === "posts") require(__hooks + "/_copyright.js").guard(e, false, false);
  if (!superuser) require(__hooks + "/_patrol.js").content(e, false);
  const owned = shared && e.collection.name === "comments" && e.record.getString("targetType") === "owned";
  const kit = shared && (e.collection.name === "posts" ? e.record.getString("kitId") :
    e.collection.name === "comments" && e.record.getString("targetType") === "kit" && e.record.getString("postId"));
  const write = owned ? () => require(__hooks + "/_sharedOwned.js").withOwned(e,e.record.getString("postId")) :
    kit ? () => require(__hooks + "/_sharedAccount.js").withKit(e,kit) : undefined;
  require(__hooks + "/_mediaquota.js").commit(e, "create", write);
  if (!superuser && e.collection.name !== "private_messages") require(__hooks + "/_ipRegion.js").remember(e);
}, "posts", "comments", "private_messages");

/* ---------- 更新拦截：posts + comments（防"编辑改成违规"绕过） ---------- */
onRecordUpdateRequest((e) => {
  require(__hooks + "/_edition.js").guardWrite(e, true);
  // 超管豁免（同 create：置于 try 外，下游错误不被吞、不二次 next）
  if (e.auth && e.auth.isSuperuser()) {
    /* R-11：超管/运营改帖不拦配额，但换图时照常结算入账。 */
    require(__hooks + "/_mediaquota.js").commit(e, "update");
    return;
  }
  // 批次11②：posts 特权/计数字段越权静默回滚（updateRule 放宽后作者可 PATCH 整行）。
  // 改值续行语义（guard 职责一同款）：set 回 record.original() 原值后照常 e.next()——
  // 请求成功、正文编辑照常生效、前端无需区分错误形状（R6 缓解）。
  // 管理员放行（置顶/加精职能）；回滚基准是 original() 不是 originalCopy（红线5）。
  let admin = false;
  try { admin = !!(e.auth && e.auth.getBool("isAdmin")); } catch (err) { admin = false; }
  try {
    const rec0 = e.record;
    const col0 = e.collection ? String(e.collection.name) : "";
    if (rec0 && col0 === "posts" && !admin) {
      const orig0 = rec0.original();
      if (orig0) {
        rec0.set("pinned", orig0.get("pinned"));
        rec0.set("essence", orig0.get("essence"));
        rec0.set("likes", orig0.get("likes"));
        rec0.set("views", orig0.get("views"));
        rec0.set("repliesCount", orig0.get("repliesCount"));
        /* R-20/R-21（2026-12-07 复核）：排序键 time/lastReplyTime 与广告标识
           isAd/adLabel 同属客户端可 PATCH 的字段——改链（改值续行静默回滚）以库中原
           值为准，不抛错、正文编辑照常生效。lastReplyTime 由 notifier 用 e.app.save
           维护（不经 API 请求链），本回滚不与其互踩。 */
        rec0.set("time", orig0.get("time"));
        rec0.set("lastReplyTime", orig0.get("lastReplyTime"));
        rec0.set("isAd", orig0.get("isAd"));
        rec0.set("adLabel", orig0.get("adLabel"));
        /* R-02：作者/快照不可经更新体过户或改写；非管理员一律还原为库中原值，
           昵称/头像从当前 auth 行刷新（本人改名后编辑帖子仍然正确）。 */
        rec0.set("authorId", orig0.get("authorId"));
        if (e.auth) {
          rec0.set("authorName", e.auth.getString("name") || e.auth.getString("handle") || "乐模用户");
          rec0.set("authorHandle", e.auth.getString("handle"));
          rec0.set("authorAvatar", e.auth.publicExport().avatarStyle || null);
        }
        // 生命周期三列（迁移 1793132800）：removedAt / modNote 是管理员专属处置痕迹，
        // 作者一律还原原值。status 只放行**一个**转移 = 作者把自己的草稿重新发布
        // （draft → pending）；其余全部还原，否则 removed→published（自恢复）、
        // published→draft（自隐身）、draft→published（跳过复审）都能一键绕过
        // 回收站与退回闸门（红线5 提权面同源）。
        rec0.set("removedAt", orig0.get("removedAt"));
        rec0.set("modNote", orig0.get("modNote"));
        let self = false;
        try {
          self = !!(e.auth && rec0.getString("authorId") === String(e.auth.id));
        } catch (errSelf) { self = false; }
        const canRepublish =
          self &&
          orig0.getString("status") === "draft" &&
          rec0.getString("status") === "pending";
        if (!canRepublish) rec0.set("status", orig0.get("status"));
      }
    }
  } catch (err) {
    /* R-02 复审：特权字段回滚失败不得放行。 */
    console.log("[moderation] posts update 特权回滚异常，拒绝: " + err);
    throw new ApiError(503, "暂时无法校验帖子权限，请稍后重试");
  }
  let hitWord = "";
  try {
    const rec = e.record;
    const colName = e.collection ? String(e.collection.name) : "";
    let text = "";
    if (rec && colName === "posts" && !(admin && rec.getString("status") === "removed")) {
      text = (rec.getString("title") || "") + "\n" + (rec.getString("excerpt") || "");
      const tags = rec.get("tags");
      text += "\n" + (Array.isArray(tags) ? tags.join("\n") : rec.getString("tags"));
    } else if (rec && colName === "comments") {
      text = rec.getString("text") || "";
    }
    if (text) {
      hitWord = require(__hooks + "/_wordFilter.js").match(e.app, text);
    }
  } catch (err) {
    throw new ApiError(503, "暂时无法审核，请稍后重试");
  }
  if (hitWord) {
    throw new BadRequestError("内容包含违规词「" + hitWord + "」，请修改后重试", null);
  }
  if (e.collection && e.collection.name === "comments") {
    if (!e.auth || e.auth.collection().name !== "users") throw new BadRequestError("请登录后编辑评论");
    const rec = e.record;
    const original = rec.original();
    for (const field of ["authorId", "legacyId", "postId", "targetType", "postRecord", "partRecord", "kitRecord", "ownedRecord", "parentId", "replyToHandle", "authorName", "authorHandle", "time"]) {
      if (rec.getString(field) !== original.getString(field)) throw new BadRequestError("评论归属和作者信息不可修改");
    }
    if (original.getString("authorId") !== e.auth.id) throw new BadRequestError("只能编辑自己的评论");
    rec.set("authorAvatar", e.auth.publicExport().avatarStyle || null);
    const kind = original.getString("targetType") || "post";
    if (kind === "owned" && typeof $os !== "undefined" && $os.getenv("LEMO_SHARED_ACCOUNT") === "1")
      require(__hooks + "/_sharedOwned.js").check(e.app,original);
    let target;
    try {
      if (kind !== "post" && kind !== "mod_part" && kind !== "kit" && kind !== "owned") throw new Error("未知评论类型");
      target = kind === "post"
        ? e.app.findRecordById("posts", original.getString("postRecord"))
        : kind === "owned" ? e.app.findRecordById("owned_models", original.getString("ownedRecord"))
        : kind === "kit" ? e.app.findRecordById("kits", original.getString("kitRecord"))
        : e.app.findRecordById("mod_parts", original.getString("partRecord"));
    } catch (err) {
      throw new BadRequestError("评论目标不存在或不可见");
    }
    if (kind === "owned" && (!target.getBool("isPublic") || target.getString("reviewKey") || target.getBool("commentsClosed") || !e.app.canAccessRecord(target, e.requestInfo(), target.collection().viewRule))) throw new BadRequestError("藏品不可见或已关闭留言");
    if (kind !== "kit" && kind !== "owned" && target.getString("status") !== "published" &&
        target.getString("authorId") !== e.auth.id && !e.auth.getBool("isAdmin")) {
      throw new BadRequestError("评论目标不存在或不可见");
    }
  }
  /* R-11：改帖换图同样计入配额（旧实现只在 create 检查，先建无图帖再 PATCH 加图可绕过）。 */
  // 必须在作者状态回滚后判断，防止伪造 draft 编辑已公开的帖子。
  if (e.collection.name === "comments" || !["draft", "removed"].includes(e.record.getString("status")))
    require(__hooks + "/_phoneGate.js").check(e.auth);
  // 只从当前上传批次取服务端最终文件名。与照片一起落库，防止封面二次 PATCH 令机审重复预扣。
  if (e.collection.name === "posts") {
    const index = e.requestInfo().query?.postCoverIndex;
    if (index != null) {
      const files = e.record.getUnsavedFiles("photo");
      if (!/^[0-8]$/.test(index) || !files[Number(index)]?.name)
        throw new BadRequestError("封面照片已变更，请重新选择");
      const covers = JSON.parse(e.record.getString("covers") || "[]");
      if (Array.isArray(covers) && covers[0] && typeof covers[0] === "object") {
        covers[0].photo = files[Number(index)].name;
        e.record.set("covers", covers);
      }
    }
  }
  if (e.auth && !e.auth.isSuperuser() && e.collection.name === "posts") require(__hooks + "/_copyright.js").guard(e, true, false);
  require(__hooks + "/_patrol.js").content(e, true);
  const kit = typeof $os !== "undefined" && $os.getenv("LEMO_SHARED_ACCOUNT") === "1" &&
    $os.getenv("LEMO_EDITION") === "legacy" && e.collection.name === "posts" &&
    e.record.getString("kitId") !== e.record.original().getString("kitId") && e.record.getString("kitId");
  require(__hooks + "/_mediaquota.js").commit(e, "update", kit ?
    () => require(__hooks + "/_sharedAccount.js").withKit(e,kit) : undefined);
  require(__hooks + "/_ipRegion.js").remember(e);
}, "posts", "comments");
