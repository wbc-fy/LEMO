# 安全风险登记表（LEMO）

> **编号唯一依据**：《LEMO 独立红队安全审查报告（第一轮 · 只读）》，2026-12-07。
> 本表按该报告第 1 节风险总表（R-01 … R-25）与第 2 节详细发现登记，**编号、原始含义、
> 严重程度、置信度均沿用报告原文**，不重新编号、不合并、不拆分、不改写含义。
>
> **原始报告不入库**：报告含安全审计敏感细节（具体利用请求、隔离实例端口、绕过步骤），
> 按仓库文档手则只登记「风险定义摘要 + 可核对的整改依据」，报告全文按私有归档处理。
>
> **状态口径（只许用这四个词）**
>
> - **已关闭**：代码/机制已合并进 `main`，且有真实测试（`tests/hooks/` 钩子契约、`tests/pocketbase/` 真实 PocketBase 集成、`tests/lib|ui|worker|scripts` 行为回归）或人工验收回执支撑。
> - **部分关闭**：主体机制已落地且有测试，但生产配置、人工验收或存量数据处置未完成。
> - **未关闭**：缺口仍在，或只有设计/文档、没有可执行验证。
> - **非缺口**：复核后确认不构成本报告所描述的风险（须写证据与结论边界）。
>
> **维护规则**
>
> 1. 编号只在本表定义。历史 PR/文档里编号引用错误的，在 §3 登记对应关系，**不修改历史提交**。
> 2. 只靠 CI 全绿不得写成「已关闭」：CI 证明本仓代码行为，不证明生产配置、凭据状态、第三方控制台。
> 3. 关闭依据必须可点开：PR 号 + 测试路径 + 文档路径，至少两项。
> 4. 移动端/Android 侧新增风险用 `MOBILE-R-xx` 独立编号（§5），不占用 R-01…R-25。
> 5. 状态变更留痕（§6），不得只在对话里口头宣布关闭。

## 1. 风险台账（R-01 … R-25，编号与含义以第一轮红队报告为准）

| ID | 原始含义（报告摘要） | 级别 | 置信度 | 状态 | 整改依据（PR / 测试 / 文档） | 剩余事项 |
|---|---|---|---|---|---|---|
| R-01 | 生产 demo 账号使用**固定明文口令**，且每次容器启动重建；该账号 `verified + official` | 严重 | 已证实（代码 + 仓内生产闸门记录） | **部分关闭** | ① 生产不创建：`backend/setup.mjs` 按 `LEMO_ALLOW_DEMO` 门控（未显式设置时「严格模式默认不建 demo」），且 `LEMO_SECURITY_STRICT=1 && LEMO_ALLOW_DEMO=1` 直接 `exit 1`；② 生产主动禁用既有 demo 行：封禁 + **改随机口令**（不删行、口令不落日志），故管理员解封后固定口令也不会复活；③ 前端口令改**构建期注入** `NEXT_PUBLIC_LEMO_DEMO_PASSWORD`（生产构建为空串 → 前端不携带固定口令、演示按钮停用），`src/lib/config.ts` 注释记录该口径；④ `#101` 同时把部署检查接入 `scripts/lib/deploy-checks.mjs`；测试 `tests/scripts/deploy-preflight.test.ts`、`tests/scripts/deploy-shell.test.ts`（严格模式 demo 关闭/口令轮换断言）；文档 [SECURITY-MANUAL-ACCEPTANCE.md](SECURITY-MANUAL-ACCEPTANCE.md) §1 | **`demoEmail` 仍硬编码**（`demo@lemo.local`）、非生产构建仍有开发默认口令；**生产是否已禁用该行、重启后是否不再可登录，未由本轮复核**（需所有者受控只读检查 + 重启回归） |
| R-02 | `posts` 创建/更新不强制 `authorId`：冒名发帖、帖子过户、用不存在的 authorId 伪造官方 | 严重/高 | 已证实（隔离 PB 动态） | **已关闭** | PR #99/#100：`backend/pb_hooks/moderation.pb.js` create 强制 `authorId/authorName/authorHandle/authorAvatar` 取 `e.auth`（R-02 段注释）、update 对归属字段静默回滚；迁移 `1792343522_tighten_access_rules.js`；测试 `tests/hooks/moderation.test.ts`（作者字段压制/回滚）、`tests/pocketbase/community.integration.mjs`（真实 PB：A 发 B 的帖被覆盖、A 过户被回滚） | 无（`overlayAuthors` 对不存在 authorId 的客户端快照已有服务端兜底） |
| R-03 | `user_interactions` 创建不强制 `ownerId`：伪造点赞/收藏、刷计数、造通知、占唯一键 | 高 | 已证实（隔离 PB 动态） | **已关闭** | `backend/pb_hooks/interactions.pb.js` 强制 `ownerId = e.auth.id` 且只允许 `published` 目标、update 不可变；计数服务端原子 SQL；测试 `tests/hooks/interactions.test.ts`、`tests/hooks/events.test.ts`、`tests/pocketbase/community.integration.mjs`（伪造 ownerId 被回滚/拒绝、likes 不增长） | 无 |
| R-04 | 4 个集合（owned_models / virtual_collectibles / collection_sets / build_sessions）`ownerId`（及 `collection_sets.ownerHandle`）未绑定，可往他人展柜注入 | 高 | 已证实（动态 + 代码） | **已关闭** | `backend/pb_hooks/cabinetprivacy.pb.js`（create 归属绑定 + 私密字段压制）、`backend/pb_hooks/cabinetrev.pb.js`（update 三个集合归属不可改）、`backend/pb_hooks/cabinetrev.pb.js` 的 `collection_sets` 版本基线；测试 `tests/hooks/cabinetprivacy.test.ts`、`tests/hooks/cabinetrev.test.ts`、`tests/pocketbase/community.integration.mjs`（跨用户提交被拒、ownerId/ownerHandle 改动被回滚） | 无 |
| R-05 | 封禁不覆盖全站写路径，且可 refresh token、自删后重新注册 | 高 | 已证实（隔离 PB 动态） | **已关闭** | PR #100：`backend/pb_migrations/1798500001_user_sanctions.js`（封禁/解封副作用原子触发器 + 20 张内容表 INSERT 触发器 + `tokenKey` 轮换）、`backend/pb_hooks/userflags.pb.js`（到期解封不轮换 token、独立处罚清理、管理员补扫路由）、`backend/pb_hooks/guard.pb.js`/`moderation.pb.js`/`follows.pb.js` 全站写路径 fail-closed 判禁；文档 [SECURITY-BAN-MATRIX.md](SECURITY-BAN-MATRIX.md)；测试 `tests/hooks/userflags.test.ts`、`tests/hooks/identityguard.test.ts`、`tests/hooks/moderation.test.ts`、`tests/pocketbase/community.integration.mjs`（触发器 20 表、旧 token 失效、到期解封、删号后处罚关闭） | 被封禁者换 handle 重注册需邮箱/IP/设备限制（与 R-24、R-06 同源），当前仅靠 handle 归一 + 处罚表缓解 |
| R-06 | **全站默认无速率限制**；注册仅 Turnstile，邮箱选填 | 高 | 已证实（默认配置） | **部分关闭** | PB 限流随严格模式开启：`backend/setup.mjs` 直接写 `settings.rateLimits`（`*:auth` 用 `audience: "@guest"`）；应用层限流 `src/lib/server/rateLimit.ts`（play-url 等）；业务限流 R-12（PR #107/#113）；**边缘（Caddy）未单独配置限速**（`proxy/Caddyfile` 无限速指令，依赖 PB `rateLimits` + 应用层）；测试 `tests/lib/rate-limit.test.ts`、`tests/lib/turnstile-route.test.ts`、`tests/scripts/deploy-shell.test.ts`、`tests/pocketbase/limits.integration.mjs`；验收 `scripts/verify-security-docker.mjs`（认证接口 429 实测、已认证读接口全 200） | 生产 PB `rateLimits` 实际生效值、边缘限速阈值未在生产复核；**邮箱验证仍选填**（`authRule = verified = true`，未验证用户由超管手动勾选，见 DEPLOY §8）——属产品策略，未关闭 |
| R-07 | 管理端 `/_/` 公网可达，无 IP 白名单 / 2FA / 限速 | 高 | 已证实（暴露） | **部分关闭** | `proxy/Caddyfile` 对 `/_/` 与超管 API 按 `LEMO_ADMIN_ALLOW_IPS` 做来源白名单（非白名单 404）；`scripts/lib/deploy-checks.mjs` 强制该键；测试 `tests/scripts/deploy-shell.test.ts`、`tests/scripts/deploy-preflight.test.ts`；`scripts/verify-security-docker.mjs`（非白名单 `/_/` 404、白名单 CIDR 内 200、普通 `/api/*` 不受影响）；文档 [SECURITY-MANUAL-ACCEPTANCE.md](SECURITY-MANUAL-ACCEPTANCE.md) §2 | **MFA/Passkey 未实现**（转人工验收）；限速未在边缘单独加；白名单 CIDR 需生产按实际出口配置 |
| R-08 | `ADMIN_USER_EMAIL` 按邮箱盲标 `isAdmin`，邮箱未验证 | 高（条件性） | 条件性 | **部分关闭** | `backend/setup.mjs` 改为**按 `users.id` 绑定**（`ADMIN_USER_ID`，严格模式缺失/查询失败即 `exit 1`）；`ADMIN_USER_EMAIL` 仅作兼容回退且要求 `verified === true`；测试 `tests/scripts/deploy-preflight.test.ts`（compose 环境校验 `ADMIN_USER_ID`）、本地手测（缺失 id → exit 1）；文档 [SECURITY-MANUAL-ACCEPTANCE.md](SECURITY-MANUAL-ACCEPTANCE.md) §1 | 生产 `ADMIN_USER_ID` 未配置/未验收；管理员指认仍无一次性 token 流程（转人工） |
| R-09 | `play-url?prefer=original` 无视 license 下载原始件 | 高/中 | 已证实（代码） | **已关闭** | PR #102：`src/app/api/mod-parts/play-url/route.ts` 三档（online/display/original）按 license 与角色判定，original 仅授权方；`src/lib/modDelivery.ts` 签名；`src/features/modparts/ModPartActions.tsx` 前端联动；测试 `tests/lib/play-url-route.test.ts`（三档 × 角色矩阵）、`tests/ui/modpart-download-license.test.tsx`、`tests/pocketbase/community.integration.mjs`（原始件授权） | 无 |
| R-10 | 公开页 `getFullList` 无界 + 无用户配额 | 高（可用性） | 已证实（代码） | **已关闭**（配额部分见 R-11） | PR #106 分页化 + PR #115 语义修正：`src/lib/api/cabinet.ts` 三个 `*Page()` 走服务端 `getList`（filter/sort 白名单）、`src/lib/api/posts/comments.ts` 的 `getCommentsPage`、`src/features/cabinet/useCabinetData.ts`（防抖/条件指纹/请求代次/总数语义）、收藏集详情按引用 id 取；静态守卫 `tests/lib/pagination-static-guard.test.ts`（禁止无 filter 的 `getFullList`）；测试 `tests/lib/pagination-public.test.ts`、`tests/lib/pagination-semantics.test.ts`、`tests/ui/cabinet-search.test.tsx` | 公开路径允许按 `price` 排序 → 相对价格顺序可被访客观察；`totalBoxes` 在真分页时退化为行数 |
| R-11 | 图片/帖子/展柜无总量配额（仅 GLB 有） | 高（可用性/成本） | 已证实（代码） | **部分关闭** | PR #108 建配额 + PR #116 账本化 + PR #119 对账/版本 CAS；本轮 **V3.0 第一批** 新增 `LEMO_MEDIA_MAX_ROWS`（默认 2000）：create 时按 owner 分页统计 `posts/owned_models/virtual_collectibles/mod_parts` 行数，纯文字帖子与空展柜行同样计入，超限 429；测试 `tests/hooks/mediaquota.test.ts` 新增 2 例。**未关闭子项**：① 行数检查是 create 前读计数，并发下可能略超上限；② 落盘与账本结算非同一事务，持续并发下同一账号可能连续多轮被 CAS 跳过，10 分钟只是理想上界；③ `e.app.delete()` 直删绕过删除钩子；④ 崩溃窗口少记一次落盘量、S3 部署 `$os.stat` 不可用按 fail closed。 |
| R-12 | 通知/举报/评论/私信垃圾与队列淹没：无频率、无每目标上限 | 中高 | 已证实（代码） | **已关闭** | PR #107 建限流 + PR #113 改独立原子计数：迁移 `1798800000_rate_counters.js`、`backend/pb_hooks/_ratecounters.js`（单条 `INSERT … ON CONFLICT … WHERE count < limit`）、`moderation.pb.js`（评论/私信）/`follows.pb.js`/`limits.pb.js`（举报）、清理 cron `ratecounters.pb.js`；阈值 `LEMO_LIMIT_*` 可调并经 compose 透传；测试 `tests/hooks/limits.test.ts`（16 例）、`tests/pocketbase/limits.integration.mjs`（40 并发恰好等于上限 / 多账号 / 删光业务行后仍 429 / 窗口恢复 / 21 人同报一目标均成功）、`tests/scripts/deploy-compose-env.test.ts` | 「计数写入 → 后续校验失败」是否随事务回滚未单独写真库用例；举报「查重→计数」非原子；目标级举报不再是硬闸（兜底=账号级 10/日 + 唯一索引） |
| R-13 | 停用店铺仍在用户主页展示；店铺 URL 可在审核后更换 | 中 | 已证实（代码） | **部分关闭** | 读取端过滤：`src/lib/api/modparts/catalog.ts` 过滤 `status="disabled"`（PR #112）；URL 变更回待复核：`backend/pb_hooks/shopsguard.pb.js` + 迁移 `1798800002_shops_url_review.js` + 管理端 `src/features/admin/ShopsPanel.tsx` 核准通道（PR #117）；测试 `tests/ui/profile-shops.test.tsx`、`tests/hooks/shopsguard.test.ts`（30 例）、`tests/pocketbase/community.integration.mjs` | 存量店铺外链人工复核未做（迁移只标 `needsReview`）；复核 SOP（谁核、时效）未定 |
| R-14 | `time`/`isAd` 客户端可写：自助置顶、伪造广告标（`featured` 属产品语义，报告明确不计入） | 中 | 已证实（代码） | **已关闭** | PR #117：`backend/pb_hooks/moderation.pb.js` posts create 非管理员强制 `time`/`lastReplyTime`=服务端时刻、`isAd=false`、`adLabel=""`；update 对四字段改值续行静默回滚；管理员/超管保留；测试 `tests/hooks/moderation.test.ts`（+4 例，修复前 2 红）、`tests/pocketbase/community.integration.mjs`（真实 PB：2099 被覆盖、PATCH 回滚、管理员保留、未带 time 落服务端时刻） | 存量被伪造的排序值无法批量区分（合法历史帖同样带 `time`）→ 需运营按异常时间抽查 |
| R-15 | `posts.legacyId` 非唯一：评论 DoS（目标帖评论 400）与详情遮蔽 | 中（已知取舍） | 已证实（被测试锁定） | **部分关闭** | PR #102：迁移 `1798600000_posts_legacy_unique.js`（五张业务表 legacyId 非空 + 不可改，posts 额外唯一触发器）；`scripts/lib/legacyid-core.mjs` 只读诊断（分页完整性、items 类型、id 唯一）；测试 `tests/scripts/legacyid-core.test.ts`、`tests/pocketbase/community.integration.mjs`（新写入重复被触发器拒绝、分页诊断）、CLI 多页集成用例 | **存量重复未清理**（只读诊断可出报告，canonical 行与关联重映射需所有者决策，不盲删）；历史「重复→评论 400」测试预期随唯一触发器改为新写入即拒 |
| R-16 | Worker GLB 解析无超时，单件可长时间占用串行 Worker；容器隔离不足 | 中（条件性） | 条件性 | **部分关闭** |**【2026-12-08 生产运行态已验证】**：`readonly=true`、`capdrop=[ALL]`、`pids=128`、`no-new-privileges`、`init=true`、uid 1000、写根文件系统 DENIED、`/tmp` tmpfs 可写； PR #109 硬超时/复杂度闸门 + PR #114 单任务 fork 隔离 + `SIGKILL`；本轮 **V3.0 第一批** 补容器纵深：`read_only: true`、`cap_drop: ALL`、`no-new-privileges:true`、`pids_limit: 128`、`/tmp` tmpfs（64m, noexec/nosuid）、`init: true`，Dockerfile 固定 `NODE_ENV=production`/`TMPDIR=/tmp` 且非 root；测试 `tests/scripts/production-security-config.test.ts`。**未关闭子项**：seccomp 自定义 profile、user namespace、每用户队列配额仍未做；worker 仍持有 PB/OSS 凭据与网络。 |
| R-17 | 主应用无 CSP/frame-ancestors/HSTS/nosniff，`/admin` 可被 iframe | 中 | 已证实（配置缺失） | **部分关闭** | `proxy/Caddyfile` 主站块增加基线安全头：`X-Content-Type-Options: nosniff`、`X-Frame-Options: DENY`、`Content-Security-Policy: frame-ancestors 'none'; base-uri 'self'; object-src 'none'`、`Referrer-Policy: strict-origin-when-cross-origin`、`Permissions-Policy: camera=(), microphone=(), geolocation=()`、`Strict-Transport-Security`（注释明确「完整脚本 CSP 需 nonce 另批做」） | **没有自动化断言**（`verify-security-docker` 未查响应头）→ 需人工 `curl -I` 验收；完整脚本 CSP（nonce）未做；`/admin` 关键操作**二次确认未做**（当前多数开关单击生效） |
| R-18 | 生产 Caddy 解析到 2.4.6（2021） | 中 | 已证实（版本） | **未关闭** | 现状：`docker-compose.yml` 仍 `image: caddy:2`（未 pin 新版）；本仓已固化「升级需先验证 SSE 不压缩 / 日志 filter 语法 / `/_/` 反代」的注意事项（`proxy/Caddyfile` 注释） | 版本核查与升级**转入人工验收清单**（§2） |
| R-19 | 备份/密钥：OSS 备份 ACL/SSE 未在代码中保证；cast 生产口令落盘 | 中（条件性） | 条件性 | **部分关闭** | 回执闸门：`scripts/lib/deploy-checks.mjs` 的 `LEMO_BACKUP_ACL_VERIFIED` + `scripts/preflight.mjs`（未回执则 FAIL）；测试 `tests/scripts/deploy-preflight.test.ts`；文档 [OPERATIONS.md](OPERATIONS.md)、[SECURITY-MANUAL-ACCEPTANCE.md](SECURITY-MANUAL-ACCEPTANCE.md) §4 | 备份桶 ACL/SSE **未核查**、AK/SK 未轮换、恢复演练未执行、cast 账号凭据未处置 → 转人工验收（§2） |
| R-20 | `avatarStyle.url` 可让**管理员浏览器**加载任意第三方图片（IP/UA 泄露、`data:` 内存消耗） | 低 | 已证实（代码） | **已关闭** | PR #112（当时标题写作「R-21」，见 §3 纠正）：`src/lib/api/core/media.ts` 读取端剥离 `avatarStyle.url`；`backend/pb_hooks/guard.pb.js` create/update 落库前剥离（JSON 列按 `.string()+JSON.parse` 处理）；`src/components/ui/Cover.tsx` 加 `referrerPolicy="no-referrer"`；测试 `tests/lib/avatar-cover.test.ts`、`tests/hooks/guard.test.ts`、`tests/pocketbase/community.integration.mjs`（真实 PB：url 被剥离、gradient/emoji 保留） | 存量行里的 `url` 键仍在数据库（读取端已剥离，不构成渲染面），清理非必需 |
| R-21 | `shops.url` 无 scheme 白名单（`javascript:` 已被 React 19 拦截，主要是钓鱼/开放外链） | 低 | 已证实（代码） | **已关闭** | PR #117（当时标题写作「R-20」，见 §3 纠正）：`backend/pb_hooks/shopsguard.pb.js` create/update 校验 https + host 非空 + 无 userinfo + 无空白/反斜杠 + 端口纯数字；改链回「待复核」；消费端待复核不渲染可点击外链；迁移 `1798800002_shops_url_review.js`；测试 `tests/hooks/shopsguard.test.ts`（30 例）、`tests/ui/profile-shops.test.tsx`、`tests/pocketbase/community.integration.mjs` | 存量脏链未清理（只标记）；前端仍无建店 UI，未来开放须复用同一校验与复核位 |
| R-22 | AI 提示词注入：页面标题可进 system prompt，但工具无站内数据权限 | 低/理论 | 理论 | **部分关闭** | 有效防御（报告已确认）：`src/lib/agent/registry.ts` 工具白名单仅纯计算；`src/lib/agent/prompts.ts` 明确不执行用户内容中的指令；经济面上限（全局 100/日、个人 20/次、并发 2）见 `backend/pb_hooks/agent.pb.js`；测试 `tests/lib/agent-*.test.ts`（工具白名单/预算） | `src/lib/agent/context.ts` 的 `resourceName` **仍未做长度/字符定界**；未做真实模型注入测试（不访问付费通道） |
| R-23 | 部分 PB 路由把内部错误文本 `String(err)` 回给客户端 | 低 | 已证实（代码） | **已关闭** | PR #112：`counters/events/messages/userflags/worker` 共 10 处 JSON 500 改为固定中文文案，`String(err)` 只进 `console.log`，状态码不变；测试 `tests/hooks/counters.test.ts`、`events.test.ts`、`messages.test.ts`、`userflags.test.ts`、`workerretry.test.ts`（断言响应体不含内部串） | Next 路由侧为独立面（已抽查无 `String(err)` 进响应体）；新增路由须复用固定文案 |
| R-24 | handle 格式只在前端 zod，服务端只有唯一索引 | 低 | 已证实（代码） | **已关闭** | PR #112：`backend/pb_hooks/guard.pb.js` create 校验 `^[a-z0-9_]{3,20}$` + 保留名黑名单；迁移 `1798700000_users_handle_format.js` 加 min/max/pattern 并回读断言；处罚表查询小写归一（堵大小写变体）；`scripts/verify-security-docker.mjs` 的测试账号改用合规 handle；测试 `tests/hooks/guard.test.ts`、`tests/pocketbase/community.integration.mjs` | 存量非法/空 handle 未清理（迁移刻意不设 `required`）→ 需单独数据处置（§2） |
| R-25 | `TURNSTILE_SECRET` 为空/占位符时 Turnstile **静默放行**（注册闸门失效） | 条件性高 | 条件性 | **部分关闭** | `backend/pb_hooks/guard.pb.js`：严格模式（`LEMO_SECURITY_STRICT=1`）下 secret 为空或 `<…>` 占位符 → `503 拒绝注册`（fail closed）；`src/app/api/turnstile/verify/route.ts` 同样严格模式 503、缺 token 400、上游不可达 502；部署检查 `scripts/lib/deploy-checks.mjs` 校验 compose 解析后的 `TURNSTILE_SECRET`；测试 `tests/lib/turnstile-route.test.ts`（4 例）、`tests/hooks/guard.test.ts`、`tests/scripts/deploy-shell.test.ts` | 生产 `TURNSTILE_SECRET` 真实值未配置/未验收（`LEMO_SECURITY_STRICT` 需生产为 1）→ 转人工验收（§2） |

**图例**：级别/置信度逐字沿用报告；状态见文首口径。

## 2. 生产上线验收清单（0/10，代码/CI 不能替代）

以下事项**不由本表关闭**，由所有者/运维按回执逐项验收；详细步骤与回执字段同步维护在
[SECURITY-MANUAL-ACCEPTANCE.md](SECURITY-MANUAL-ACCEPTANCE.md)。**当前进度 0/10。**

| # | 级别 | 验收项 | 关联编号 | 通过判据（回执） |
|---|---|---|---|---|
| 1 | P0 | 轮换历史超管口令及泄露凭据（含备份 AK/SK） | R-01 / R-19 | 新口令外部超管登录 200、旧口令 400、`.env` 已同步；轮换记录（不回显口令） |
| 2 | P0 | 确认生产 demo 账号已禁用 | R-01 | `email=demo@lemo.local` 行不存在，或存在但 `isBanned=true` 且口令非固定值；PB 容器重启后复查仍不重建/不复活 |
| 3 | P0 | 核查 OSS 备份桶 ACL/SSE 与 RAM 权限 | R-19 | 控制台确认 private + SSE-KMS/SSE-OSS + RAM 仅该桶；`.env` 置 `LEMO_BACKUP_ACL_VERIFIED=1` 后 `npm run preflight -- --prod` PASS |
| 4 | P0 | 核查严格模式、管理员绑定、限流及 Turnstile | R-06 / R-08 / R-12 / R-25 | `.env` 中 `LEMO_SECURITY_STRICT=1`、`ADMIN_USER_ID` 指向真实 users.id、`TURNSTILE_SECRET` 非空且非占位符；无 token 注册被拒；单次受控 429 验证 |
| 5 | P0 | 完成真实备份恢复演练 | R-19 | 从 OSS 备份恢复到隔离实例：登录/帖子/图片抽查通过；演练时间与结果记录 |
| 6 | P1 | 核查并升级 Caddy | R-18 | 升级到 2.x 新版本并 pin；验证 SSE 不压缩、日志 filter 语法、`/_/` 反代；或书面接受并加边缘缓解 |
| 7 | P1 | 超管 MFA 或受控管理入口验收 | R-07 | MFA 未实现前不得写「已启用」；以 IP 白名单 + SSH 隧道替代并取证非白名单 `/_/` 404 |
| 8 | P1 | 存量数据只读诊断 | R-13 / R-15 / R-21 / R-24 | 存量 legacyId 重复、非法/空 handle、待复核店铺外链的只读报告 + 所有者处置决策（不盲删） |
| 9 | P1 | Android 真机完整回归 | MOBILE-R-05 / MOBILE-R-07 | 按 [mobile/TEST_REPORT.md](mobile/TEST_REPORT.md) §7 清单 A1–A5 逐项执行并留录屏/logcat |
| 10 | P1 | 正式签名 APK 构建 | MOBILE-R-07 | 手动触发 `Production release APK`（keystore secrets 就位），产出已签名 APK 并校验签名 |

**补充核验（随 #1–#10 一并取证，不单独计分）**：生产响应头实际下发（`curl -I /admin`，R-17）、cast 账号凭据处置（R-19）。

## 3. 状态统计（按本表 §1 实际标记，可逐行复算）

| 状态 | 条数 | 占比 | 编号 |
|---|---|---|---|
| 已关闭 | **12** | 48% | R-02、R-03、R-04、R-05、R-09、R-10、R-12、R-14、R-20、R-21、R-23、R-24 |
| 部分关闭 | **12** | 48% | R-01、R-06、R-07、R-08、R-11、R-13、R-15、R-16、R-17、R-19、R-22、R-25 |
| 未关闭 | **1** | 4% | R-18 |
| 合计 | **25** | 100% | — |

**口径说明**

- 本表只按 §1 每行的「状态」列计数；`R-16` 也只有一个状态（部分关闭），不按子项拆分计数。
- **历史口径更正**：上一轮执行报告的叙述写「已关闭 15 / 部分关闭 8 / 未关闭 1」，与台账实际标记不符；
  按当时台账（R-11/R-16 记为已关闭）应为 **14 / 10 / 1（56% / 40% / 4%）**。
  本轮按所有者复审意见把 **R-11、R-16 改判为部分关闭**（R-11 缺「无图片内容的行数总量配额」且结算非原子；
  R-16 容器纵深防御子项未做），故为 **12 / 12 / 1**。此更正属核销口径修正，不涉及代码变更。
- 统计数字**不代表独立生产安全认证**；生产状态以 §2 的 0/10 验收回执为准。

## 4. 历史编号引用纠正（不改历史提交，仅登记对应关系）

旧登记表与历史 PR 描述里存在编号错配。**代码事实不变，只是标签纠正**：

| 历史位置 | 当时写的 | 正确编号 | 说明 |
|---|---|---|---|
| PR #112 标题/描述、CHANGELOG「安全整改 R-13/R-21/R-23/R-24」 | R-21 | **R-20** | 该 PR 修的是 `avatarStyle.url`（报告 R-20），不是 `shops.url`（R-21） |
| PR #117 标题/描述「…店铺外链（R-13/R-14/R-20）」 | R-20 | **R-21** | 该 PR 的店铺 URL 校验属报告 R-21；其中 `posts.time/isAd/adLabel` 部分确为 R-14（正确） |
| 旧登记表（PR #118 版本）编号对照 | R-14 = 链接协议 | **R-14 = `time`/`isAd` 客户端可写** | 报告 R-14 是排序/广告字段；R-21 才是店铺外链 |
| 旧登记表编号对照 | R-20 = 帖子排序字段 | **R-20 = `avatarStyle.url`** | 报告 R-20 是头像样式外链（管理员浏览器） |
| 旧登记表编号对照 | R-21 = 第三方头像 | **R-21 = `shops.url` 无 scheme 白名单** | 同上 |
| 旧登记表编号对照 | R-06 = Turnstile 注册闸门 | **R-06 = 全站无速率限制（含注册仅 Turnstile、邮箱选填）** | Turnstile 空 secret 静默放行是 **R-25**；R-06/R-25 是两个编号，不得合并 |
| 第三/四轮对话与 PR 描述中的「R-06 fail-closed」 | R-06 | **R-25** | 该表述指的是 Turnstile secret 缺失时的 fail-closed，属 R-25 |
| `backend/pb_hooks/moderation.pb.js` 注释「R-20/R-21（2026-12-07 二轮复核追加四字段：time/lastReplyTime/isAd/adLabel）」 | R-20/R-21 | **R-14** | 该四字段可写属报告 R-14（排序/广告字段操纵）；R-20 是 `avatarStyle.url`、R-21 是 `shops.url` |
| [SECURITY-MANUAL-ACCEPTANCE.md](SECURITY-MANUAL-ACCEPTANCE.md) 标题「R-01/R-06/R-07/R-08/R-19」 | R-06 | 保持 | 该文档语境下 R-06 指限流/注册闸门整体（与报告一致），无需改 |

## 5. 移动端风险（MOBILE-R，独立编号，不占用 R-01…R-25）

| ID | 风险 | 状态 | 依据 | 剩余 |
|---|---|---|---|---|
| MOBILE-R-01 | Android WebView 下载桥可被任意页面当下载器（域名/路径/类型无白名单） | **已关闭** | `mobile/android/app/src/main/java/com/lemo67/app/LemoDownloadPolicy.java`（仅 `mods.lemo67.com` + OSS 改件桶、`/mod-parts/` 前缀、`.glb/.stl`）；PR #110 | — |
| MOBILE-R-02 | 外部窗口/`target=_blank` 可被脚本自动弹出、非 https 协议 | **已关闭** | `LemoWebChromeClient.java`（要求用户手势 + https + 无 userInfo + 默认/443 端口）；PR #110 | — |
| MOBILE-R-03 | 下载 URL 端口不受限；重定向可逃逸白名单 | **已关闭** | `LemoDownloadPolicy`（端口约束）+ `LemoDownloadProbe`（逐跳校验，最多 5 跳）；PR #110/#111 | 预检层已关闭；`DownloadManager` 自身跟随重定向见 MOBILE-R-05 |
| MOBILE-R-04 | 旧系统（≤ API 28）授权回调直接入队，**跳过预检** | **已关闭** | `LemoDownloadPolicy.decideStart()` 三态 + `LemoDownloader.resumeAfterPermission()` 只回 `start()`；PR #111 + `LemoDownloadPolicyTest` | — |
| MOBILE-R-05 | 入队后系统 DownloadManager 仍自行跟随重定向（TOCTOU），壳层不可观测 | **未关闭** | 已收窄：`DownloadManager.Request` 使用预检通过的最终 URL；[mobile/TEST_REPORT.md](mobile/TEST_REPORT.md) §4.1 | 彻底消除需自管下载器（V0.1 不做）；真机需覆盖「跳外部域名」负向用例 |
| MOBILE-R-06 | OSS 预签名 GET 与 HEAD 预检方法不兼容（签名按 GET 计算） | **已关闭** | `LemoDownloadProbe`：HEAD 403/405/501 → `Range: bytes=0-0` GET；测试 `LemoDownloadProbeTest`（`ServerSocket` 复现，CI `testDebugUnitTest`）；PR #111 | 等价验证，未打真实 OSS 桶；随真机抽验一次 |
| MOBILE-R-07 | 真机负向回归与正式签名构建未执行 | **未关闭** | [mobile/TEST_REPORT.md](mobile/TEST_REPORT.md) §7 清单（A1–A5 全部待真机；签名构建需 secrets） | 转 §2 #6 人工验收 |
| MOBILE-R-08 | minSdk 23 上使用 Java 9 `Set.of` 导致旧系统 `NoSuchMethodError` | **部分关闭** | 已合并：PR #122（`Collections.unmodifiableSet` 等替换；`tests/scripts/android-api-compat.test.ts` 静态门；`./gradlew lintDebug` 0 error） | Android 6/7 真机启动未验证；由 Alpha A1 覆盖，未验证前不得改判已关闭 |
| MOBILE-R-09 | 主框架 `www` 与 apex 双 origin 都可拿桥，桥边界不唯一 | **部分关闭** | 已合并：PR #122（主框架仅 apex；`www` 在导航/`onPageStarted` 规范化；`allowNavigation` 只留 apex；`LemoSecurityPolicyTest` 8 例） | 真实服务端 30x 跳转与 `www` 入口未在真机验证；由 Alpha A1/A11 覆盖 |
| MOBILE-R-10 | 下载预检队列无界；未知 Content-Length 可绕过 64MB 上限；Range 206 总长解析不全 | **部分关闭** | 已合并：PR #122（1 线程 + 4 容量有界队列；`contentLength<=0` 拒绝；206 缺有效 `Content-Range` 总长拒绝；`LemoDownloadPolicyTest` 8 例 + `LemoDownloadProbeTest` 10 例） | 真实 OSS 预签名大文件/重定向未抽验；由 Alpha A6 覆盖 |
| MOBILE-R-11 | Release URL 只校验 host/path，未精确字符串，`https://lemo67.com//` 等变体可混入 | **已关闭** | 已合并：PR #122（`capacitor.config.ts` 校验 pathname/search/hash/userinfo；`verifyReleaseConfig` 精确等于 `https://lemo67.com/`；`assembleRelease` 通过） | 无真机项；正式签名包仍需按 runbook 复核证书与 versionCode |
| MOBILE-R-12 | 缺少 Android lint、低版本 API 回归、reduced-motion 回归 | **部分关闭** | 已合并：PR #122（`lintDebug` 接入 Android CI；`android-api-compat.test.ts`；`partVisibility.test.ts` 4 例） | 真机「移除动画」下工作台可见性未复验（当前生产站点仍空白，修复需随下一次站点部署生效）；由 Alpha A7 覆盖 |

**MOBILE-R 核销口径（与 §3 同一套四词）**

- 只允许 `已关闭 / 部分关闭 / 未关闭 / 非缺口`；括号限定语一律并入「依据 / 剩余」列。
- `已关闭` 必须同时满足：**已合并进 `main`** + 有可点开的测试或人工验收回执；仅 PR 分支通过 CI 不算。
- 合并后（`main` @ `dba650f`）按证据逐条改判：MOBILE-R-11 关闭；08/09/10/12 因仍需真机验证记 **部分关闭**，
  真机验收回执入库前不得改判已关闭。
- MOBILE-R 是独立副账，不参与 §1 的 25 项计数（§2 统计只算 R-01–R-25）。

## 6. 怎么复核这张表（每项可重跑）

| 想验的东西 | 命令/入口 | 通过判据 |
|---|---|---|
| 钩子契约（拒绝不 next、回滚集、状态流转、原子 SQL） | `npm test`（`tests/hooks/`） | 全绿；新增用例修复前必须先红 |
| 真实 PocketBase（迁移/触发器/真实请求） | `npm run test:pb`（`PB_BINARY` 指向 0.40.5） | 全绿：当前基线 **112 例**（`community` 82 + `limits` 11 + `media-quota` 19） |
| 迁移可升级可幂等 | `node scripts/migration-drill.mjs` | `MIGRATION DRILL PASS（全新库 + 存量升级）` |
| 生产安全环境 | `npm run preflight -- --prod` | PASS；`LEMO_BACKUP_ACL_VERIFIED=1` 回执存在 |
| 生产镜像验收（限流/管理端/Next→PB） | `npm run verify:security-docker` | `SECURITY_DOCKER_PASS`（16 项） |
| 移动端策略 | Android CI `Native tests + debug APK` | `testDebugUnitTest` + `assembleDebug` 成功 |
| 人工项 | [SECURITY-MANUAL-ACCEPTANCE.md](SECURITY-MANUAL-ACCEPTANCE.md) | 逐项勾选并留回执；未勾选不得把对应编号写成已关闭 |

## 7. 变更记录

| 日期 | 变更 | 说明 |
|---|---|---|
| 2026-12-07 | 建立本表（PR #117，合并 `f3e257d`） | 首次固化编号与关闭依据 |
| 2026-12-07 | 第五轮收尾同步（PR #118，合并 `a6cd43d`） | 并入 #111/#113/#114/#115/#116/#117 结果；**但编号对照沿用推断，R-06/R-14/R-20/R-21/R-25 与报告不一致** |
| 2026-12-08 | **生产发版验证（`main` @ `d5ab1f6`）** | worker 容器纵深在生产运行态逐项通过（R-16 仍部分关闭：seccomp/user-namespace/每用户队列未做）；站点 3D reduced-motion 修复已在生产验证 |
| 2026-12-08 | **PR #122 合并后按证据改判（`main` @ `dba650f`）** | MOBILE-R-11 → 已关闭；MOBILE-R-08/09/10/12 → 部分关闭（真机/真实 OSS 未验）；R-11、R-16 维持部分关闭，残余风险不变 |
| 2026-12-08 | **MOBILE-R 状态与 §3 核销口径对齐（PR #122）** | 去掉「已关闭（预检层）/（等价验证）/（代码）/（CI 门禁）」等变体；PR #122 未合并，MOBILE-R-08–12 由「已关闭」改记「未关闭」，合并后凭 PR + 测试改判；补 MOBILE-R 独立副账说明 |
| 2026-12-07 | **按第一轮红队报告原文重写（PR #120，合并 `f88678d`）** | 逐条登记 R-01…R-25，恢复原始含义/级别/置信度；纠正 R-06↔R-25、R-14、R-20↔R-21 的历史错配（§4）；新增 MOBILE-R 编号（§5）与人工验收清单（§2）；补充本轮媒体对账/账本一致性整改（R-11 行） |