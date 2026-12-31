// modparts.pb.js 负责注册。请求状态只在调用期间持有。
// 创建时检查所有商品链接，编辑只重验有变动的链接，保留旧投稿兼容性。
function validateShop(e, editing) {
  const buyUrl = (e.record.getString("buyUrl") || "").trim();
  const prevBuy = editing ? (e.record.original().getString("buyUrl") || "").trim() : "";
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
  if (editing ? buyChanged : buyUrl && e.record.getString("buyUrl") !== buyUrl) e.record.set("buyUrl", buyUrl);
  const buyLabel = (e.record.getString("buyLabel") || "").trim();
  if (buyLabel.length > 40) throw new BadRequestError("商品链接说明最多 40 个字", null);
  if (e.record.getString("buyLabel") !== buyLabel) e.record.set("buyLabel", buyLabel);
}

function checkAuthor(e) {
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
}

function checkSource(e, key) {
  const own = "mod-parts/" + e.auth.id + "/";
  if (key && (!key.startsWith(own) || !/^ticket-[a-z0-9]{15}\.(glb|stl)$/.test(key.slice(own.length)))) {
    throw new BadRequestError("请使用本人作品的上传票据");
  }
}

function create(e) {
  validateShop(e, false);
  // 超管豁免：setup.mjs 与运营后台可代他人建行（唯一身份重建通道）
  // 匿名（e.auth 为空）不改写不校验——Request 钩子先于 API 规则执行，随后 createRule 自会拒
  if (e.auth && !e.auth.isSuperuser()) {
    checkAuthor(e);
    const key = e.record.getString("glbKey");
    checkSource(e, key);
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
}

function update(e) {
  validateShop(e, true);
  if (e.auth && !e.auth.isSuperuser()) {
    checkAuthor(e);
    const key = e.record.getString("glbKey");
    const original = e.record.original();
    const sameSource = original.getString("glbKey") === key;
    if (!sameSource) checkSource(e, key);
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
}

module.exports = { create, update };
