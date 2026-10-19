/// <reference path="../pb_data/types.d.ts" />
/**
 * ============================================================
 * 乐模 LEMO —— 内容安全钩子（批次6②：敏感词过滤，发布侧拦截）
 * ============================================================
 * 职责：帖子（posts）与评论（comments）的 create/update **请求级**拦截——
 *   命中 sensitive_words 词表即拒绝发布（用户拍板"直接拒绝"而非"先审后发"），
 *   返回 400 + 中文提示；前端 addComment/savePost 的 catch 会把 message 原样
 *   toast 给用户（ClientResponseError.message = 服务端 response.message）。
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
 *   内容照样入库）；只有放行分支才 next。检查自身异常（词表缺失/读行失败）按
 *   "可用性优先"放行并打日志（词表由迁移 1792528006 建出，正常不会缺）。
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
 *   handler 必须自包含内联（顶层函数在 handler 内 ReferenceError，LESSONS §八.8）。
 * 铁律提醒：改本文件必须重启 serve（pb:serve 窗口 Ctrl+C 重开）才生效。
 */

/* ---------- 创建拦截：posts + comments ---------- */
onRecordCreateRequest((e) => {
  // 超管豁免（管理端处置/修种子不被词表锁死）。置于 try 之外：e.next() 的下游
  // 错误须原样上抛，不能被检查 catch 吞掉后二次 next（双 next = 链错乱）。
  if (e.auth && e.auth.isSuperuser()) {
    e.next();
    return;
  }
  let hitWord = "";
  try {
    const rec = e.record;
    const colName = e.collection ? String(e.collection.name) : "";
    let text = "";
    if (rec && colName === "posts") {
      text = (rec.getString("title") || "") + "\n" + (rec.getString("excerpt") || "");
      const tags = rec.get("tags"); // json 列：数组或 null
      if (Array.isArray(tags)) text += "\n" + tags.join("\n");
    } else if (rec && colName === "comments") {
      text = rec.getString("text") || "";
    }
    if (text) {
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
  } catch (err) {
    // 检查自身异常不拦发布（可用性优先）：放行 + 日志留痕
    console.log("[moderation] create 敏感词检查异常，放行: " + err);
  }
  if (hitWord) {
    // 拒绝分支：不调 e.next()（链截断=核心持久化不执行），throw → 源请求 400
    throw new BadRequestError("内容包含违规词「" + hitWord + "」，请修改后重试", null);
  }
  e.next(); // 放行分支：续链（核心 create handler 与 realtime 广播在后）
}, "posts", "comments");

/* ---------- 更新拦截：posts + comments（防"编辑改成违规"绕过） ---------- */
onRecordUpdateRequest((e) => {
  // 超管豁免（同 create：置于 try 外，下游错误不被吞、不二次 next）
  if (e.auth && e.auth.isSuperuser()) {
    e.next();
    return;
  }
  let hitWord = "";
  try {
    const rec = e.record;
    const colName = e.collection ? String(e.collection.name) : "";
    let text = "";
    if (rec && colName === "posts") {
      text = (rec.getString("title") || "") + "\n" + (rec.getString("excerpt") || "");
      const tags = rec.get("tags");
      if (Array.isArray(tags)) text += "\n" + tags.join("\n");
    } else if (rec && colName === "comments") {
      text = rec.getString("text") || "";
    }
    if (text) {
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
  } catch (err) {
    console.log("[moderation] update 敏感词检查异常，放行: " + err);
  }
  if (hitWord) {
    throw new BadRequestError("内容包含违规词「" + hitWord + "」，请修改后重试", null);
  }
  e.next();
}, "posts", "comments");
