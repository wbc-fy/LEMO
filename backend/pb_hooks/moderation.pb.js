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
  return require(__hooks + "/_contentCreate.js").review(e);
}, "posts", "comments", "private_messages");

/* ---------- 更新拦截：posts + comments（防"编辑改成违规"绕过） ---------- */
onRecordUpdateRequest((e) => {
  return require(__hooks + "/_contentUpdate.js").review(e);
}, "posts", "comments");
