/// <reference path="../pb_data/types.d.ts" />
/**
 * ============================================================
 * 乐模 LEMO —— 改件（mod_parts）写入守卫（M1-b/M1-c 配套）
 * ============================================================
 * 职责一（M1-b）：**authorId 的服务端真相**。
 *   迁移 1793770001 把 createRule 放宽成「任意登录用户」（王睿决策 1：设计师不设
 *   上传门槛），而 authorId 只是普通 text 字段、客户端可自带——**规则只决定谁能写，
 *   不决定他声称自己是谁**。没有这一层，放宽等于开放冒名投稿：任何人可 POST 一行
 *   authorId=别人的 users id，条目页署名与「我的投稿」列表都会指向错的人。
 *   - create：非超管一律 record.set("authorId", e.auth.id)，自带值直接覆盖；
 *   - update：非超管一律回滚成 e.record.original() 的 authorId（改值续行、不报错），
 *     与 guard.pb.js 职责三（handle 强制不可改）同款判定：**连 isAdmin 也回滚**，
 *     超管是身份重建的唯一逃生口（/_/ 后台留痕）。
 *
 * 职责二（M1-c）：**glbKey 必须落在申请人自己的 OSS 前缀下**。
 *   签发路由（/api/mod-parts/upload-ticket）只会给 `mod-parts/<本人uid>/…` 的键签名，
 *   但 glbKey 本身是个可直写的 text 列——不校验的话，登录用户可把键写成别人的前缀，
 *   借后续"给键签发限时可读 URL"那条通道读走他人的原始文件（私有桶的隔离就只剩键名
 *   不可猜，而键名会出现在日志、Referer 与浏览器历史里）。
 *   - 新源文件必须使用本人票据键，事务触发器验票并入队；历史源文件原值可沿用。
 *   - 空值放行（草稿可以先不带文件）；
 *   - 非超管改别人的键 → **400 拒绝**而非静默清空：这是调用方写错（或心怀不轨），
 *     静默清空会让用户看到"我传的文件怎么没了"，把服务端判定伪装成 UI 故障。
 *     拒绝分支 throw 不 next = §八.20 铁律④的既有例外（Request 链拒绝无广播义务）。
 *   - ⚠ 前缀字面量与 src/lib/config.ts 的 `modGlbConfig.keyPrefix` **两处同步**
 *     （JSVM 不能 import 前端常量，与枚举值两处同步同款纪律）。
 *
 * 事件占用（铁律②按 (事件,tag) 判，grep 实证）：
 *   onRecordCreateRequest 现占 users（guard）+ posts/comments/private_messages（moderation）；
 *   onRecordUpdateRequest 同上。两者均无 mod_parts/mod_part_kits → 本文件是全仓唯一注册方。
 *   onRecordDeleteRequest 本文件是**全仓第一个**（此前三个钩子文件都只占 Create/Update/After 系）。
 *   onRecordAfterCreateSuccess 现占 user_interactions（interactions）+ comments/follows（notifier）；
 *   onRecordAfterDeleteSuccess 现占 user_interactions + comments/follows。均无 mod_parts →
 *   职责四/五的两个 After 注册同样不与任何文件抢单。
 *   onRecordAfterUpdateSuccess 现占 posts（lifecycle）；无 upload_jobs → 职责六不抢单。
 *   顶层不定义任何函数、也不定义任何常量：§八.8 实证 handler 内会 ReferenceError
 *   （顶层 const 同罪，lifecycle.pb.js:73 生产日志实证），判定逻辑与字面量一律内联。
 *
 * 铁律：改本文件必须重启 serve 才生效（①）；handler 自包含内联，顶层函数在 handler
 *   内 ReferenceError（§八.8）；放行分支恒 e.next()（④），否则核心 realtime 广播被截断。
 *
 * JSVM API 依据 backend/pb_data/types.d.ts：onRecordCreateRequest / onRecordUpdateRequest；
 *   RecordRequestEvent.record / .auth；Record.original() / getString() / set() / isSuperuser()；
 *   BadRequestError。
 */

/* ---------- 创建：盖身份 + 校验键前缀 ---------- */
onRecordCreateRequest(
  (e) => {
    /* 单挂商品链接（迁移 1800012000）：只收 https + 可解析 authority，create 恒校验
       （超管也校验，脏链不该新入库）。按产品口径「立即可点」，不设人工复核位。 */
    const buyUrl = (e.record.getString("buyUrl") || "").trim();
    if (buyUrl.length > 500) throw new BadRequestError("商品链接过长（最多 500 个字符）", null);
    if (buyUrl) {
      const schemeOk = /^https:\/\//i.test(buyUrl);
      let hostOk = false;
      if (schemeOk) {
        const rest = buyUrl.slice(8);
        const cut = rest.search(/[\/?#]/);
        const authority = cut === -1 ? rest : rest.slice(0, cut);
        hostOk = /^[^\/?#@\\\s]+$/.test(authority);
        if (hostOk) {
          const colon = authority.lastIndexOf(":");
          const host = colon === -1 ? authority : authority.slice(0, colon);
          const port = colon === -1 ? "" : authority.slice(colon + 1);
          hostOk = host.length > 0 &&
            (port === "" || /^[0-9]{1,5}$/.test(port)) &&
            (colon === -1 || authority.indexOf(":") === colon);
        }
      }
      if (!schemeOk || !hostOk) {
        throw new BadRequestError("商品链接必须是以 https:// 开头的完整网址", null);
      }
      if (e.record.getString("buyUrl") !== buyUrl) e.record.set("buyUrl", buyUrl);
    }
    const buyLabel = (e.record.getString("buyLabel") || "").trim();
    if (buyLabel.length > 40) throw new BadRequestError("商品链接说明最多 40 个字", null);
    if (e.record.getString("buyLabel") !== buyLabel) e.record.set("buyLabel", buyLabel);
    // 超管豁免：setup.mjs 与运营后台可代他人建行（唯一身份重建通道）
    // 匿名（e.auth 为空）不改写不校验——Request 钩子先于 API 规则执行，随后 createRule 自会拒
    if (e.auth && !e.auth.isSuperuser()) {
      let banned = false;
      try {
        if (e.auth.getBool("isBanned")) {
          const until = e.auth.getString("bannedUntil") || "";
          const now = new Date().toISOString().slice(0, 19).replace("T", " ");
          banned = !until || until >= now;
        }
      } catch (err) {
        console.log("[security] 封禁判定异常，拒绝: " + err);
        throw new ApiError(503, "暂时无法校验账号状态，请稍后重试");
      }
      if (banned) throw new BadRequestError("账号已被封禁", null);
      const own = "mod-parts/" + e.auth.id + "/";
      const key = e.record.getString("glbKey");
      if (key && (!key.startsWith(own) || !/^ticket-[a-z0-9]{15}\.(glb|stl)$/.test(key.slice(own.length)))) {
        throw new BadRequestError("请使用本人作品的上传票据");
      }
      // 配额闸二（M1-h，2026-11-11 王睿拍板；与 src/lib/config.ts modQuota 两处同步）：
      // 闸一在签发路由拦"索取票据"，这里拦"绕路由直接建行"——少任何一道，
      // 登录用户都能把桶当免费网盘（费用面无上限，CHANGELOG 11-07 未修项①收口）。
      // 件数含草稿；请求层先给具体提示，迁移的 INSERT 触发器再原子检查。
      const mine = e.app.findRecordsByFilter("mod_parts", "authorId = {:u}", "", 21, 0, { u: e.auth.id });
      if (mine.length >= 20) {
        throw new BadRequestError("已达每人 20 件投稿上限，先删旧件再传新件");
      }
      if (key) {
        const jobs = e.app.findRecordsByFilter("upload_jobs", "ownerId = {:u} && status = 'succeeded'", "", 500, 0, { u: e.auth.id });
        let bytes = 0;
        for (let i = 0; i < jobs.length; i++) {
          if (jobs[i]) bytes += jobs[i].getInt("originalBytes");
        }
        if (bytes >= 671088640) {
          throw new BadRequestError("已达每人 640MB 容量上限，先删旧件再传新件");
        }
      }
      if (e.record.getString("processedKey")) e.record.set("processedKey", "");
      if (e.record.getInt("pieceCount")) e.record.set("pieceCount", 0);
      e.record.set("authorId", e.auth.id);
      for (const field of ["likeCount", "favoriteCount", "commentCount"]) e.record.set(field, 0);
    }
    /* R-11：效果图计入用户媒体总容量（原子预留 → 放行 → 结算），失败关闭。 */
    if (["pending", "published"].includes(e.record.getString("status"))) {
      require(__hooks + "/_phoneGate.js").check(e.auth);
      require(__hooks + "/_wordFilter.js").checkPart(e);
    }
    if (e.auth && !e.auth.isSuperuser()) require(__hooks + "/_copyright.js").guard(e, false, true);
    if (!e.auth || !e.auth.isSuperuser()) require(__hooks + "/_patrol.js").content(e, false, "mod_parts");
    require(__hooks + "/_mediaquota.js").commit(e, "create");
    require(__hooks + "/_ipRegion.js").remember(e);
  },
  "mod_parts"
);

/* ---------- 更新：authorId 不可改 + 键前缀复校 ---------- */
onRecordUpdateRequest(
  (e) => {
    /* 单挂商品链接（迁移 1800012000）：只在 buyUrl 真被改动时校验（立即可点，无复核位）。 */
    const buyUrl = (e.record.getString("buyUrl") || "").trim();
    const prevBuy = (e.record.original().getString("buyUrl") || "").trim();
    const buyChanged = buyUrl !== prevBuy;
    if (buyUrl.length > 500) throw new BadRequestError("商品链接过长（最多 500 个字符）", null);
    if (buyChanged && buyUrl) {
      const schemeOk = /^https:\/\//i.test(buyUrl);
      let hostOk = false;
      if (schemeOk) {
        const rest = buyUrl.slice(8);
        const cut = rest.search(/[\/?#]/);
        const authority = cut === -1 ? rest : rest.slice(0, cut);
        hostOk = /^[^\/?#@\\\s]+$/.test(authority);
        if (hostOk) {
          const colon = authority.lastIndexOf(":");
          const host = colon === -1 ? authority : authority.slice(0, colon);
          const port = colon === -1 ? "" : authority.slice(colon + 1);
          hostOk = host.length > 0 &&
            (port === "" || /^[0-9]{1,5}$/.test(port)) &&
            (colon === -1 || authority.indexOf(":") === colon);
        }
      }
      if (!schemeOk || !hostOk) {
        throw new BadRequestError("商品链接必须是以 https:// 开头的完整网址", null);
      }
    }
    if (buyChanged) e.record.set("buyUrl", buyUrl);
    const buyLabel = (e.record.getString("buyLabel") || "").trim();
    if (buyLabel.length > 40) throw new BadRequestError("商品链接说明最多 40 个字", null);
    if (e.record.getString("buyLabel") !== buyLabel) e.record.set("buyLabel", buyLabel);
    if (e.auth && !e.auth.isSuperuser()) {
      let banned = false;
      try {
        if (e.auth.getBool("isBanned")) {
          const until = e.auth.getString("bannedUntil") || "";
          const now = new Date().toISOString().slice(0, 19).replace("T", " ");
          banned = !until || until >= now;
        }
      } catch (err) {
        console.log("[security] 封禁判定异常，拒绝: " + err);
        throw new ApiError(503, "暂时无法校验账号状态，请稍后重试");
      }
      if (banned) throw new BadRequestError("账号已被封禁", null);
      const own = "mod-parts/" + e.auth.id + "/";
      const key = e.record.getString("glbKey");
      const original = e.record.original();
      const sameSource = original.getString("glbKey") === key;
      if (key && !sameSource && (!key.startsWith(own) || !/^ticket-[a-z0-9]{15}\.(glb|stl)$/.test(key.slice(own.length)))) {
        throw new BadRequestError("请使用本人作品的上传票据");
      }
      const processed = sameSource ? original.getString("processedKey") : "";
      const pieces = sameSource ? original.getInt("pieceCount") : 0;
      if (e.record.getString("processedKey") !== processed) e.record.set("processedKey", processed);
      if (e.record.getInt("pieceCount") !== pieces) e.record.set("pieceCount", pieces);
      e.record.set("authorId", original.getString("authorId"));
      for (const field of ["likeCount", "favoriteCount", "commentCount"]) {
        if (e.record.get(field) !== original.get(field)) e.record.set(field, original.get(field));
      }
      // B1 并发保存：rev 由钩子自增；客户端回传读到的 rev，不符 = 别窗口先保存 → 400。
      // 不带 rev 的旧前端 PATCH（状态切换/补图）record 保持原值，自然通过。
      const origRev = original.getInt("rev");
      if (e.record.getInt("rev") !== origRev) {
        throw new BadRequestError("这件作品已在别的窗口保存过，请刷新获取最新内容再编辑");
      }
      e.record.set("rev", origRev + 1);
      // 下架是运营处置：作者本人不能把 hidden 改回任何其他状态（其余字段编辑不受影响）
      if (original.getString("status") === "hidden" && e.record.getString("status") !== "hidden") {
        throw new BadRequestError("下架状态需运营复核，不能自行重新上架");
      }
    }
    // B3 旧名搜索：title 变更把旧值追加进 titleHistory（换行累积、留最近 8 条）。
    // 作者与超管改名都留痕；连续重复不叠（同值连改只留一条）。旧行空列天然兼容。
    const prevTitle = e.record.original().getString("title");
    const nextTitle = e.record.getString("title");
    if (prevTitle && nextTitle !== prevTitle) {
      const hist = e.record.original().getString("titleHistory");
      const lines = hist ? hist.split("\n") : [];
      if (lines[lines.length - 1] !== prevTitle) lines.push(prevTitle);
      e.record.set("titleHistory", lines.slice(-8).join("\n"));
    }
    /* R-11：补/换效果图同样计入配额（旧实现只在 create 检查，PATCH 加图可绕过）。 */
    if (["pending", "published"].includes(e.record.getString("status"))) {
      require(__hooks + "/_phoneGate.js").check(e.auth);
      require(__hooks + "/_wordFilter.js").checkPart(e);
    }
    if (e.auth && !e.auth.isSuperuser()) require(__hooks + "/_copyright.js").guard(e, true, true);
    if (!e.auth || !e.auth.isSuperuser()) require(__hooks + "/_patrol.js").content(e, true, "mod_parts");
    require(__hooks + "/_mediaquota.js").commit(e, "update");
    require(__hooks + "/_ipRegion.js").remember(e);
  },
  "mod_parts"
);

/* ============================================================
 * 职责三（M1-e，迁移 1793770003 配套）：mod_part_kits 的父行归属校验
 *   这张表只有 partId/kitId、**没有 authorId**，所以"谁能写"放不开到任意登录用户后
 *   必须由服务端查父行：partId 指向的 mod_parts 是不是请求者的。缺这一层，任何登录
 *   用户都能往别人的改件上挂机体链接，或把别人的链接改到自己名下。
 *   - create：新 partId 必须归本人；
 *   - update：**新旧两个 partId 都要归本人**（否则可以"从别人的行改过来"或"改过去"）；
 *   - delete：该行 partId 必须归本人；
 *   - 父行查不到 = 拒绝（挂到不存在的改件上是垃圾数据，不是自由）。
 *   拒绝分支 throw 不 next（§八.20 既有例外）；放行分支恒 e.next()。
 *   超管豁免（运营可代挂/清理）；匿名不改写——规则先放行到 Request 钩子，随后
 *   `@request.auth.id != ''` 自会拒，这里 e.auth 为空时直接续链避免误报 500。
 * ============================================================ */

/* 归属判定**必须在每个 handler 体内自包含**（§八.8：顶层函数在 handler 里 ReferenceError，
 * 而离线 mock harness 整文件求值能看到顶层绑定，测试全绿也测不出来）。
 * 判定逻辑：partId 指向的 mod_parts 行存在且 authorId === 请求者，否则不通过。 */

onRecordCreateRequest(
  (e) => {
    if (e.auth && !e.auth.isSuperuser()) {
      let ok = false, published = false;
      try {
        const part = e.app.findRecordById("mod_parts", e.record.getString("partId"));
        ok = part.getString("authorId") === e.auth.id;
        published = part.getString("status") === "published";
      } catch (err) {
        ok = false; // 父行查不到 = 不通过（挂到不存在的改件上是垃圾数据）
      }
      if (!ok) throw new BadRequestError("只能给自己的改件挂适配机体");
      if (published) {
        require(__hooks + "/_phoneGate.js").check(e.auth);

      }
    }
    require(__hooks + "/_patrol.js").review(e.app,e.record,"mod_part_kits",false);
    e.next();
  },
  "mod_part_kits"
);

onRecordUpdateRequest(
  (e) => {
    if (e.auth && !e.auth.isSuperuser()) {
      // 新旧两个 partId 都要归本人：否则可以"从别人的行改过来"或"改过去"
      const ids = [e.record.getString("partId"), e.record.original().getString("partId")];
      for (const id of ids) {
        let ok = false, published = false;
        try {
          const part = e.app.findRecordById("mod_parts", id);
          ok = part.getString("authorId") === e.auth.id;
          published = part.getString("status") === "published";
        } catch (err) {
          ok = false;
        }
        if (!ok) throw new BadRequestError("只能迁移自己改件之间的适配机体链接");
        if (published) {
          require(__hooks + "/_phoneGate.js").check(e.auth);

        }
      }
    }
    require(__hooks + "/_patrol.js").review(e.app,e.record,"mod_part_kits",true);
    e.next();
  },
  "mod_part_kits"
);

onRecordDeleteRequest(
  (e) => {
    if (e.auth && !e.auth.isSuperuser()) {
      let ok = false;
      try {
        const part = e.app.findRecordById("mod_parts", e.record.getString("partId"));
        ok = part.getString("authorId") === e.auth.id;
      } catch (err) {
        ok = false;
      }
      if (!ok) throw new BadRequestError("只能删除自己改件的适配机体链接");
    }
    e.next();
  },
  "mod_part_kits"
);

/* ============================================================
 * 职责四（M1-e 收口）：**建改件行 = 给加工队列入队**
 *   没有这一段，整条加工链在生产上永远不会被触发：upload_jobs 的 createRule 是
 *   null（仅超管），浏览器建不了任务行，而 worker 只 PATCH 不 CREATE——设计师传完
 *   文件、建了草稿，桶里躺着对象、库里躺着 glbKey，**没有任何一行任务**，worker
 *   空转，M1-f 也就没有 .processed 产物可播。
 *   为什么落在钩子而不是 Next 路由：web 容器没有超管凭据（只有 worker 有），
 *   而 e.app.save 直写**不走 API 规则链**，天生绕开 createRule=null——
 *   与 lifecycle.pb.js:50 写 notifications 同款权限路径（本仓既有先例）。
 *   为什么是 AfterCreateSuccess 而不是 Request：入队是"行已经真的建出来了"之后
 *   的副作用，放在 Request 里会在建行失败时留下一条指向不存在改件的任务。
 *   失败只记日志不上抛：改件行已入库，加工可以人工补任务，不能因为入队失败
 *   让用户的投稿凭空消失。
 * ============================================================ */
onRecordAfterCreateSuccess(
  (e) => {
    try {
      // ⚠ 常量必须在 handler 体内（LESSONS §八.8：顶层 const 在 handler 里同样
      //   ReferenceError，而离线 harness 整文件求值拿得到 → npm test 恒绿抓不到）
      const PREFIX = "mod-parts/";
      const key = e.record.getString("glbKey");
      const owner = e.record.getString("authorId");
      // 只给「本人前缀下的真上传件」入队。运营/种子行的 glbKey 可能指向别的路径
      // （如 lm01/parts.glb 随镜像分发、不在业务桶里），拿它去取件必然失败，
      // 只会造出一条注定 failed 的任务行污染队列与转化率分母。
      if (!key || key.indexOf(PREFIX) !== 0 || !owner) return;
      // 新票据已在绑定作品的同一数据库事务内入队；保留旧客户端的入队路径。
      if (key.startsWith(PREFIX + owner + "/ticket-")) return;
      const col = e.app.findCollectionByNameOrId("upload_jobs");
      e.app.save(
        new Record(col, {
          partId: e.record.id,
          ownerId: owner,
          status: "pending",
          stage: "download",
          inputKey: key,
          attempts: 0,
        })
      );
    } catch (err) {
      console.log("[modparts] 入队失败（改件行已建，加工需人工补任务）: " + err);
    } finally {
      e.next(); // 续钩子链（realtime 广播在后），覆盖上面的早退路径
    }
  },
  "mod_parts"
);

/* ============================================================
 * 职责五：删改件行 → 清适配机体链接和赞藏。评论沿 1797500000 新关系级联。
 *   mod_part_kits 是"指着父行活"的纯链接行，父行没了它就是永远匹配不上任何改件的
 *   脏数据（读路径不会因此出错——getModPartCatalog 只对存在的 part 取 kitIds——
 *   但会一直堆积）。
 *   ⚠ **upload_jobs 刻意不跟着删**：它是 PLAN §6「上传→发布转化率」的分母真相源
 *   （迁移 1793770000 头注：要能区分「传了没发」和「传了但没跑成」）。删掉父行
 *   的任务史等于把"传了又撤稿"这一段供给数据抹掉，正是那个指标最想看的一段。
 *   ⚠ 桶里的对象也不删（deleteModPart 注释同口径）：撤稿后原始件留多久是运营口径，
 *   归 M1-h 一并定。
 *   用 findRecordsByFilter + app.delete 而不是裸 SQL DELETE：走 PB 的删除路径才会
 *   触发 mod_part_kits 自己的 After 钩子与 realtime 广播（lifecycle.pb.js:83 范式）。
 * ============================================================ */
onRecordAfterDeleteSuccess(
  (e) => {
    try {
      const pid = e.record.id;
      for (const name of ["mod_part_kits", "mod_part_likes", "mod_part_favorites"]) {
        for (const record of e.app.findRecordsByFilter(name, "partId = {:pid}", "", 0, 0, { pid })) {
          try {
            e.app.delete(record);
          } catch (err) {
            console.log("[modparts] 改件关联清理失败 " + name + " " + pid + ": " + err);
          }
        }
      }
    } catch (err) {
      console.log("[modparts] 级联清理失败（父行已删，链接行成孤儿）: " + err);
    } finally {
      e.next();
    }
  },
  "mod_parts"
);

/* ---------- 职责六：任务 succeeded → 产物键 + 分件数回写 mod_parts ----------
 * 为什么在钩子里而不在 worker 里：播放端含游客，而 upload_jobs 读规则是
 *   ownerId=本人||超管——游客选不出产物键；web 容器没有也不该有超管凭据代查。
 *   After 系钩子 e.app.save 直写绕规则（职责四入队同款权限路径），于是 worker
 *   依旧只写 upload_jobs、业务行写权为零，游客却能从 mod_parts 行上直接读到产物键。
 * 只认 status=succeeded：failed/running 不动旧值（重跑成功才覆盖）。
 * 产物键需要 outputKey 非空；分件数 pieces>0 即写（STL 直播件 outputKey 空但 pieces=1，
 *   2026-11-16 改件 PC 展示批：卡片「N 分件」读 mod_parts.pieceCount）。
 * 值没变不 save：worker 回写 stage 也会触发本事件，别为无关 PATCH 产生空写。
 * 父行已删（findRecordById 抛错）只记日志：任务行刻意比改件行活得久（职责五注释）。
 * ============================================================ */
onRecordAfterUpdateSuccess(
  (e) => {
    try {
      const rec = e.record;
      if (rec.getString("status") !== "succeeded") return;
      const pid = rec.getString("partId");
      if (!pid) return;
      const out = rec.getString("outputKey");
      const pieces = rec.getInt("pieces");
      const part = e.app.findRecordById("mod_parts", pid);
      if (part.getString("authorId") !== rec.getString("ownerId") ||
          part.getString("glbKey") !== rec.getString("inputKey")) return;
      let changed = false;
      if (out && part.getString("processedKey") !== out) {
        part.set("processedKey", out);
        changed = true;
      }
      if (pieces > 0 && part.getInt("pieceCount") !== pieces) {
        part.set("pieceCount", pieces);
        changed = true;
      }
      if (!changed) return;
      e.app.save(part);
      console.log("[modparts] 改件 " + pid + " 产物键/分件数已回写（播放端可播加工件、卡片显分件数）");
    } catch (err) {
      console.log("[modparts] 产物键/分件数回写失败（播放端将回落原始件）: " + err);
    } finally {
      e.next();
    }
  },
  "upload_jobs"
);

// 对账只修派生计数，避免改动作品或互动历史。每条 UPDATE 自带差异条件与事务快照。
/* PB 容器时区为 UTC：11 20 UTC = 北京时间次日 04:11（夜间窗口）。 */
cronAdd("mod_part_counts_reconcile", "11 20 * * *", () => {
  for (const [field, query] of [
    ["likeCount", "SELECT COUNT(*) FROM mod_part_likes WHERE partId = mod_parts.id"],
    ["favoriteCount", "SELECT COUNT(*) FROM mod_part_favorites WHERE partId = mod_parts.id"],
    ["commentCount", "SELECT COUNT(*) FROM comments WHERE targetType = 'mod_part' AND postId = mod_parts.id"],
  ]) {
    try {
      const result = $app.db().newQuery("UPDATE mod_parts SET " + field + " = (" + query + ") WHERE " + field + " IS NOT (" + query + ")").execute();
      const corrected = result.rowsAffected();
      if (corrected) console.log("[modparts] 对账修正 " + field + " " + corrected + " 条作品");
    } catch (err) {
      console.log("[modparts] 对账失败 " + field + ": " + err);
    }
  }
});
