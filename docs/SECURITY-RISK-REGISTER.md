# 安全风险登记表（LEMO）

> 本表是安全整改风险编号的**唯一台账**。它要回答三件事：这个编号原本指什么、现在关到什么程度、
> 凭什么说关（PR / 测试 / 文档的可核对路径）。编号只按本表口径使用，**不同编号不得混用**。
>
> **状态口径（写表前先对齐，写表时只许用这四个词）**
>
> - **已关闭**：代码/机制已合并进 `main`，且有**真实测试**支撑（`tests/hooks/` 钩子契约 +
>   `tests/pocketbase/` 真实 PocketBase 集成，或 `tests/**` 的行为回归），或已有人工验收证据。
> - **部分关闭**：主体机制已落地并有测试，但仍有生产配置、人工验收或存量数据处置未完成。
> - **未关闭**：缺口仍在，或只有设计/文档、没有可执行的验证。
> - **非缺口**：复核后确认不是安全缺口（须写出证据与结论边界，不得用「看起来没事」代替）。
>
> **维护规则**
>
> 1. 新增风险先用临时编号 `新-N` 记在 §4；确认后再分配正式编号并迁入 §2。
> 2. **只靠 CI 全绿不得写成「已关闭」**——CI 证明的是本仓代码行为，不证明生产配置、
>    凭据状态与第三方控制台设置。
> 3. 关闭依据必须能点开看：PR 号 + 测试文件路径 + 文档路径，至少两项。
> 4. 状态变化要更新本表并留痕（§6 变更记录），不得只在对话里口头宣布关闭。

## 1. 编号对照（每个编号的原始含义与留存位置）

| 编号 | 原始含义 | 原始含义的留存位置（可核对） |
| --- | --- | --- |
| R-01 | 生产凭据与人工验收（口令、demo 账号、管理员绑定、外部超管登录） | [SECURITY-MANUAL-ACCEPTANCE.md](SECURITY-MANUAL-ACCEPTANCE.md) §1；PR #101 |
| R-05 | 封禁边界（token 失效 + 数据库触发器 + 请求钩子三层） | [SECURITY-BAN-MATRIX.md](SECURITY-BAN-MATRIX.md)；PR #100 |
| R-06 | Turnstile 注册闸门（严格模式下未配置必须 fail-closed） | `src/app/api/turnstile/verify/route.ts` 头注；CHANGELOG「R-06/R-25 注册闸门 fail-closed」 |
| R-10 | 公开路径分页（公开展柜/收藏集/改件评论不再整表全量拉取） | `tests/lib/pagination-public.test.ts` 的 describe 名；PR #106 |
| R-11 | 媒体配额（用户媒体总容量与文件数上限） | `backend/pb_hooks/_mediaquota.js` 头注；PR #108 |
| R-12 | 业务限流（账号级 + 目标级发布/评论/私信/关注/举报） | `backend/pb_hooks/limits.pb.js`、`backend/pb_hooks/moderation.pb.js`（R-12 段）；PR #107 |
| R-13 | 店铺审核（店铺停用位与「官方认证」徽章门控） | CHANGELOG「安全整改 R-13/R-21/R-23/R-24」；PR #112 |
| R-14 | 链接协议（用户可控外链的协议白名单：店铺 url 等） | **本表首次固化**：仓库历史无该编号的原始定义文本（#99–#112 只落过 R-13/R-21/R-23/R-24），本轮由所有者确认含义后登记 |
| R-16 | Worker 单件硬上限（超时 + GLB 复杂度闸门 + 队列自愈） | `docs/LESSONS.md` §八「加工 worker 的硬超时」条；PR #109 |
| R-19 | 备份与 OSS（备份桶权限/加密、对账回执、恢复演练） | [OPERATIONS.md](OPERATIONS.md) 的「R-19 备份权限 P0 核查」；[SECURITY-MANUAL-ACCEPTANCE.md](SECURITY-MANUAL-ACCEPTANCE.md) §4；PR #101 |
| R-20 | 帖子排序字段（列表排序键可被客户端伪造 → 置顶刷量） | **本表首次固化**：同 R-14，此前仓库无该编号定义文本；本轮由所有者确认含义后登记 |
| R-21 | 第三方头像 URL（`avatarStyle.url` 落库/渲染剥离） | CHANGELOG「安全整改 R-13/R-21/R-23/R-24」；PR #112 |
| R-23 | 内部错误信息（JSON 500 响应不得回传 `String(err)`） | CHANGELOG 同上；`backend/pb_hooks/counters.pb.js` 等 R-23 注释；PR #112 |
| R-24 | handle 服务端校验（格式 + 保留名 + schema 约束） | `backend/pb_migrations/1798700000_users_handle_format.js` 头注；PR #112 |
| R-25 | Turnstile 注册闸门（与 R-06 同一闸门的第二编号，所有者确认成对使用） | 同 R-06 |

## 2. 风险台账

| 编号 | 原始含义 | 状态 | 关闭依据（PR / 测试 / 文档） | 剩余事项 |
| --- | --- | --- | --- | --- |
| R-01 | 生产凭据与人工验收 | **部分关闭** | PR #101（`security/production-hardening`，合并 `1433888`）；门禁 `scripts/preflight.mjs`、`scripts/lib/deploy-checks.mjs`、`scripts/verify-security-docker.mjs`；测试 `tests/scripts/deploy-preflight.test.ts`、`tests/scripts/deploy-shell.test.ts`；文档 [SECURITY-MANUAL-ACCEPTANCE.md](SECURITY-MANUAL-ACCEPTANCE.md)、[DEPLOY.md](DEPLOY.md) | 历史超管口令轮换未执行；demo 账号生产清理待部署后核查；`castseed*` 账号凭据待处置；管理员绑定待配置；MFA 未实现（见 §3） |
| R-05 | 封禁边界 | **已关闭** | PR #100（`security/identity-hardening`，合并 `5dbd269`）；迁移 `backend/pb_migrations/1798500001_user_sanctions.js`（20 表 INSERT 触发器 + tokenKey 轮换 + 处罚表）；测试 `tests/hooks/userflags.test.ts`、`tests/hooks/moderation.test.ts`（封禁写拦截）、`tests/hooks/identityguard.test.ts`、`tests/pocketbase/community.integration.mjs`（六例：触发器/到期解封/删号保留/旧 token）；文档 [SECURITY-BAN-MATRIX.md](SECURITY-BAN-MATRIX.md) | 生产 realtime 踢出的真机体验未人工验收（不改变服务端判定）；封禁换 handle 重注册需邮箱/IP/设备限制，属另一编号（见 §4 新-7） |
| R-06 | Turnstile 注册闸门 | **部分关闭** | PR #100（`guard.pb.js` 注册守卫消费验证结果）+ PR #101（`src/app/api/turnstile/verify/route.ts` 严格模式 503 / 缺 token 400 / 上游不可达 502）；测试 `tests/lib/turnstile-route.test.ts`；文档 [SECURITY-MANUAL-ACCEPTANCE.md](SECURITY-MANUAL-ACCEPTANCE.md) §3 | 生产 `TURNSTILE_SECRET` 真实值未配置验收；「空 secret 拒绝注册/启动」只在 CI 临时实例验过，未在生产部署验证 |
| R-25 | Turnstile 注册闸门（与 R-06 同一闸门） | **部分关闭** | 同 R-06 | 同 R-06 |
| R-10 | 公开路径分页 | **已关闭** | PR #106（`4f6bfa4`）先分页化 + **PR #115（`cb42363`）修正分页后语义**：`src/lib/api/cabinet.ts` 三个 Page 函数支持服务端 `{status,q,sortKey,sortDir}` 白名单 filter/sort、`src/features/cabinet/useCabinetData.ts` 防抖+条件指纹+请求代次、总数改用服务端 `totalItems`、新增静态守卫禁止无 filter 的 `getFullList`。测试 `tests/lib/pagination-public.test.ts`（5 例）、`tests/lib/pagination-semantics.test.ts`（24 例）、`tests/ui/cabinet-search.test.tsx`（7 例）、`tests/lib/pagination-static-guard.test.ts`（5 例） | 公开路径允许 `price` 排序：单值被隐藏字段剥掉，但**相对价格顺序可被访客观察**；真分页时 `totalBoxes` 退化为行数（own 模式不变）；公开展柜工具条仍受 `manage` 门控 |
| R-11 | 媒体配额 | **已关闭** | PR #108（`f0fe13f`）先做配额 + 对账 + **PR #116（`4736dfd`）修正四处真实缺陷**：`missingFiles` 自比较恒 0、用量统计固定 2000 行截断、stat 异常与「文件不存在」不区分、update 路径与未知 Content-Length 未覆盖；并改为**账本化**（迁移 `backend/pb_migrations/1798800001_media_usage.js`，原子预留/结算/释放/恢复 cron `media_usage_recalc`、删除钩子 `mediaquotadelete.pb.js`）。测试 `tests/hooks/mediaquota.test.ts`（7 例）、`tests/pocketbase/media-quota.integration.mjs`（16 例：真实缺失/孤儿/跨页/并发超额/chunked/update 绕过） | `e.app.delete()` 直删绕过 DeleteRequest 钩子 → 账本多记，cron ≤10 分钟纠偏；崩溃落在「核心写入成功」与「结算」之间 → 少记一次落盘量；同记录并发换图可能重复抵扣（偏保守）；非本地存储（S3）时 `$os.stat` 不可用按异常 fail closed |
| R-12 | 业务限流 | **已关闭** | PR #107（`a6192e7`）先建限流 + **PR #113（`1b3dcc6`）改独立原子计数**：迁移 `backend/pb_migrations/1798800000_rate_counters.js`，`_ratecounters.js` 单条 `INSERT … ON CONFLICT … WHERE count < limit` + `rowsAffected`；评论/私信/关注/举报全部改走它（**删业务记录不再重置额度**）；清理 cron `ratecounters.pb.js`；compose 透传 `LEMO_LIMIT_*`/`LEMO_MEDIA_MAX_*`（`tests/scripts/deploy-compose-env.test.ts` 12 例）；举报目标级改为只记观测、不误伤新举报人。测试 `tests/hooks/limits.test.ts`（16 例）、`tests/pocketbase/limits.integration.mjs`（11 例：40 并发恰好等于上限/多账号/删光后仍 429/窗口恢复/21 人同报一目标） | 「计数写入 → 后续校验失败」是否随事务回滚未单独写真库用例（最坏少量额度提前消耗，偏保守）；举报「查重→计数」非原子（同人并发可能各计一次）；目标级举报不再是硬闸，兜底为账号级 10/日 + 唯一索引去重；生产误设 `LEMO_LIMIT_WINDOW_SCALE` 会削弱限流（已由 deploy-checks 拦截） |
| R-13 | 店铺审核 | **部分关闭** | PR #112（`cc716ad`）：`src/lib/api/modparts/catalog.ts` 过滤 `status="disabled"`、`ProfileTabs.tsx` 官方徽章只认 `official`；**PR #117（`f3e257d`）**：改链回「待复核」（迁移 `backend/pb_migrations/1798800002_shops_url_review.js`、`backend/pb_hooks/shopsguard.pb.js`）、运营核准通道 `src/features/admin/ShopsPanel.tsx`。测试 `tests/ui/profile-shops.test.tsx`、`tests/hooks/shopsguard.test.ts`（30 例）、`tests/pocketbase/community.integration.mjs` | 存量店铺外链人工复核未做（迁移只把「非 https」行标 `needsReview=true`，不批量改数据）；复核 SOP（谁核、时效）未定；前端仍无建店入口，开放时须沿用同一复核位 |
| R-14 | 链接协议 | **部分关闭** | **PR #117（`f3e257d`）**：`backend/pb_hooks/shopsguard.pb.js`（create/update 协议白名单：https + host 非空 + 无 userinfo + 无空白/反斜杠 + 端口纯数字，非法 400 不续链）；迁移 `backend/pb_migrations/1798800002_shops_url_review.js`（`needsReview` 列 + 存量脏链回填 + 读回断言）；消费端 `ProfileTabs.tsx`/`ModPartActions.tsx` 待复核不渲染可点击外链。测试 `tests/hooks/shopsguard.test.ts`（30 例）、`tests/pocketbase/community.integration.mjs`、`tests/ui/profile-shops.test.tsx`。另经复核确认**其余用户可控外链不构成缺口**：React 19 对 `href` 做 `javascript:` 消毒；下载 URL 由服务端签名接口产生（`src/lib/modDelivery.ts`），不是用户可填 | 存量脏链未清理（只标记，需运营处置）；校验逻辑按铁律内联在各钩子、**无共享模块**，未来新增用户可控外链必须复制同一口径（见 §4 新-3） |
| R-16 | Worker 单件硬上限 | **已关闭** | PR #109（`884767f`）先加超时/复杂度/失败隔离/队列自愈 + **PR #114（`21c7aec`）改真子进程**：`worker/task-runner.mjs`（fork + 到点 `SIGKILL` + **只在 `close` 之后 settle**）、`worker/task-child.mjs`、`worker/limits.mjs` 扩到顶点/primitive/节点/accessor/纹理解码/STL 八类边界；`worker/pb.mjs` 未改动（租约与 `*.processed.v1*.glb` 版本化键保留）。测试 `tests/worker/task-hardening.test.ts`（13 例）、`tests/worker/task-subprocess.test.ts`（3 例，真实 fork，断言 `claimB > exitA`）、`tests/worker/complexity-bounds.test.ts`（23 例） | 父进程在 fork 与 kill 之间被 SIGKILL 时子进程可能短暂存活（`disconnect` 自退 + 容器重启兜底）；`backfillPieces` 存量分件回填仍在父进程；临时目录清理 best-effort（Windows 句柄占用可能残留）；纹理边界是解码前估算的预防性闸门；ASCII STL 估算会高估（偏保守）；生产长跑压测未做 |
| R-19 | 备份与 OSS | **部分关闭** | PR #101（`scripts/lib/deploy-checks.mjs` 的 `LEMO_BACKUP_ACL_VERIFIED` 回执闸门 + `scripts/preflight.mjs`）；测试 `tests/scripts/deploy-preflight.test.ts`；文档 [OPERATIONS.md](OPERATIONS.md)、[SECURITY-MANUAL-ACCEPTANCE.md](SECURITY-MANUAL-ACCEPTANCE.md) §4（含「无凭据 CI 不能验证，必须运维回执」的口径） | 备份桶 ACL/SSE 未在 OSS 控制台核查（无回执）；AK/SK 未轮换；恢复演练未执行 |
| R-20 | 帖子排序字段 | **部分关闭** | **PR #117（`f3e257d`）**：`backend/pb_hooks/moderation.pb.js` 内（未新增注册）create 时非管理员强制 `time`/`lastReplyTime`=服务端时刻、`isAd=false`、`adLabel=""`；update 时对四字段改值续行静默回滚；管理员/超管保留。测试 `tests/hooks/moderation.test.ts`（+4 例，修复前 2 红）、`tests/pocketbase/community.integration.mjs`（真实 PB：create 覆盖 2099、PATCH 回滚、管理员保留） | 存量被伪造的排序值无法批量区分（合法历史帖同样带 `time`）→ 需运营按异常时间抽查；`posts.featured` 客户端可写属设计内（见 §4 新-4）；`posts.time` 空值口径改为服务端时刻属行为变更（见 §4 新-5） |
| R-21 | 第三方头像 URL | **已关闭** | PR #112（合并 `cc716ad`）：`src/lib/api/core/media.ts` 读取端剥离 `avatarStyle.url`、`backend/pb_hooks/guard.pb.js` create/update 落库前剥离、`src/components/ui/Cover.tsx` 加 `referrerPolicy="no-referrer"`；测试 `tests/lib/avatar-cover.test.ts`、`tests/hooks/guard.test.ts`、`tests/pocketbase/community.integration.mjs`（真实 PB 探针） | 存量行里的 `url` 键仍在数据库（读取端已剥离，不构成渲染面），数据清理非必需 |
| R-23 | 内部错误信息 | **已关闭** | PR #112（合并 `cc716ad`）：`backend/pb_hooks/counters.pb.js`、`events.pb.js`、`messages.pb.js`、`userflags.pb.js`、`worker.pb.js` 的 JSON 500 改固定中文文案，`String(err)` 只进服务端日志；测试 `tests/hooks/counters.test.ts`、`tests/hooks/events.test.ts`、`tests/hooks/messages.test.ts`、`tests/hooks/userflags.test.ts`、`tests/hooks/workerretry.test.ts` | Next 路由侧是独立收口面（本轮抽查 `src/app/api/**` 无 `String(err)` 进响应体，只剩 console 日志）；新增路由须复用固定文案 |
| R-24 | handle 服务端校验 | **已关闭** | PR #112（合并 `cc716ad`）：`backend/pb_hooks/guard.pb.js` create 校验收 `^[a-z0-9_]{3,20}$` + 保留名黑名单；迁移 `backend/pb_migrations/1798700000_users_handle_format.js` 加 min/max/pattern 并在迁移内回读断言；测试 `tests/hooks/guard.test.ts`、`tests/pocketbase/community.integration.mjs`、`scripts/verify-security-docker.mjs` | 存量非法/空 handle 账号未清理（迁移刻意不设 `required`，空 handle 仍可保存其它资料）；清理需单独数据迁移 |

## 3. 未关闭事项（按能不能被代码解决分组）

### 3.1 必须由所有者/运维人工完成（代码/CI 无法代替）

| # | 事项 | 关联编号 | 证据/回执要求 |
| --- | --- | --- | --- |
| 1 | **MFA 未实现**：PocketBase 超管 2FA/Passkey 尚未启用，当前以 IP 白名单 + SSH 隧道替代 | R-01 | 在 [SECURITY-MANUAL-ACCEPTANCE.md](SECURITY-MANUAL-ACCEPTANCE.md) 记「未完成」，不得写成已启用 |
| 2 | **历史超管口令轮换未执行** | R-01 | 轮换后：外部超管登录 200、旧口令登录 400、`/opt/lemo/.env` 同步 |
| 3 | **OSS 备份桶 ACL/SSE 未核查** | R-19 | OSS 控制台截图/策略文本（不入仓库）；`.env` 写 `LEMO_BACKUP_ACL_VERIFIED=1` 后 `preflight --prod` PASS |
| 4 | **cast 账号凭据待处置**：24 个 `castseed*` 生产账号建议改随机口令或停用 | R-01 | 账号列表 + `backend/.seed-cast-creds.json` 不在服务器仓库 |
| 5 | 备份 AK/SK 轮换与恢复演练未执行 | R-19 | 轮换后 `BACKUP_OK` 日志；从 OSS 恢复临时实例后登录/帖子/图片检查 |
| 6 | 生产 Turnstile secret 未配置验收、demo 清理未核查、管理员绑定未配置 | R-01 / R-06 / R-25 | [SECURITY-MANUAL-ACCEPTANCE.md](SECURITY-MANUAL-ACCEPTANCE.md) §1/§3 逐项回执 |

### 3.2 存量数据/流程（需要单独的数据处置或运营 SOP）

| # | 事项 | 关联编号 | 说明 |
| --- | --- | --- | --- |
| 7 | **存量 legacyId 重复未清理** | R-15（仓库既有编号，不在本轮 canonical 映射内） | 只读诊断 `npm run ops:legacyid-diagnose` 可出报告；重复组的 canonical 行与关联重映射需所有者决策，**不盲删** |
| 8 | **存量店铺外链复核未做** | R-13 / R-14 | 迁移 `1798800002` 已把「非 https」行标 `needsReview=true` 并回读断言；被标行需运营在 `/admin`「店铺外链」面板逐条核准或改链，数量未统计（见 §4 新-2） |
| 9 | 存量排序值抽查未做 | R-20 | 伪造 `time`/`lastReplyTime` 与合法历史时间无法用 SQL 区分，需运营抽查异常时间（如大于 `created` 的 `time`） |
| 10 | 存量非法/空 handle 未清理 | R-24 | 迁移不设 `required` 是有意为之；清理需单独数据迁移 + 通知 |
| 11 | 复核 SOP 未定 | R-13 / R-14 | 谁在什么时限内核店铺改链、核准前的用户提示文案（当前显示「待复核」） |

### 3.3 产品策略性残留（已知取舍，不按缺口处理但要挂着）

| # | 事项 | 关联编号 | 说明 |
| --- | --- | --- | --- |
| 12 | **Caddy 2.4.6 未升级**（2021 年版本） | R-01 相邻 | 日志/SSE/响应头能力受限；升级需单独验证反代与 SSE，未纳入本轮 |
| 13 | **邮箱验证选填**（推广期策略） | R-06 相邻 | 批量注册只能靠 Turnstile 缓解；不标记关闭 |
| 14 | **Android 真机验收未完成** | 移动端（PR #105/#110/#111） | 代码侧已统一下载策略（`LemoDownloadPolicy` 唯一策略点 + `LemoDownloader` 唯一入队点）、原生单测在 CI 跑 `testDebugUnitTest`；但**真机负向回归未执行**，清单见 [mobile/TEST_REPORT.md](mobile/TEST_REPORT.md)（工作台/注册/上传/授权下载/前后台恢复、`http://`/非 443 端口/302 跳外域） |
| 15 | **Android 正式签名构建未验证** | 移动端 | 工作流已有 `Production release APK` job（手动触发 + keystore secrets 解码），但**本环境无 secrets、未执行**；正式签名/上架流程未跑过 |
| 16 | 封禁账号换 handle 重注册仍可能 | R-05 已知边界 | 需邮箱验证/IP/设备限制（与 #13 同源） |

## 4. 本轮新发现（临时编号 `新-N`，待确认后分配正式编号）

> 本节记录本次独立复核（posts 写权限 + 店铺外链协议）的结论。**不与 R-xx 混用**；
> `新-N` 只是临时编号，正式编号待所有者确认。

| 临时编号 | 发现 | 结论 | 证据 | 建议处置 |
| --- | --- | --- | --- | --- |
| 新-1 | **PocketBase 0.40.5 的 JSVM 没有 WHATWG `URL` 全局**：`new URL(...)` 在真 PB 抛 `ReferenceError: URL is not defined`；而本机 Node（`tests/hooks/` 的 vm 沙箱）有该全局 | 实现陷阱（非漏洞） | 2026-12-07 临时实例探针返回 `{"err":"ReferenceError: URL is not defined","typeUrl":"undefined"}`；`backend/pb_hooks/shopsguard.pb.js` 因此改为手工解析 authority | 已在钩子注释固化；**今后任何 URL/正则类服务端校验必须在真实 PB 实例跑一次**，单测绿不算数 |
| 新-2 | **`shops.url` 存量脏链规模未知**：迁移只把「非 https」行标 `needsReview=true`，未统计数量 | 待处置（风险已收窄：脏链不再可点击） | `backend/pb_migrations/1798800000_shops_url_review.js` 回填 + 回读断言 | 运营在 `/admin`「店铺外链」看「待复核」标记，逐条核准/停用；需要数字时跑只读 SQL 统计 `needsReview=1` |
| 新-3 | 店铺写路径现状：**前端没有任何建店/改店 UI 或 API**（`src/` 内只有读取 + 管理端 `setShopStatus`），店铺实际由运营种子/后台直建 | 非缺口（现状无攻击面） | 全仓 `shops` 引用扫描见 `src/lib/api/modparts/catalog.ts`（只读）、`src/features/admin/ShopsPanel.tsx`（管理端） | 将来开放店主自助建店/改店时，必须复用 R-14 的协议校验 + 待复核位（钩子已就位，不要绕过） |
| 新-4 | **`posts.featured` 客户端可写**（发布页 `featured: data.dest === "发现"`），广场/首页「精选」流按 `featured=true` 取数 | 非缺口（设计语义：作者选择发布到「发现」） | `src/app/publish/page.tsx`（发布/草稿快照两处）、`src/lib/api/posts/queries.ts` `getPlazaFeed`/`getPostsPaged` | 若「精选」未来改为纯运营口径，须按 R-20 同法在 moderation 钩子收权；改口径前不要动 |
| 新-5 | `posts.time` 空值口径变化：API 直写不带 `time` 时旧行为是空串（排序垫底），本轮改为服务端当前时刻 | 行为变更（正向） | `tests/pocketbase/community.integration.mjs`「未带 time 的创建也应落服务端时刻」 | 前端无需改（格式同为 ISO Z）；若有离线脚本依赖空 time 需同步 |
| 新-6 | `POST /api/lemo/mod-events` 的 `link` 是自由文本（前端传 `s.url` 做跳转统计），当前**不渲染为 href** | 非缺口（仅统计） | `backend/pb_hooks/events.pb.js`；消费端 `src/lib/api/modparts/catalog.ts` 不回读 `link` | 若未来把 `link` 消费成外链，必须复用 R-14 校验 |
| 新-8 | **Android 预检方法与被签名方法的兼容性**：OSS 预签名 URL 的签名按 `GET` 计算，用 `HEAD` 预检会得到 403 `SignatureDoesNotMatch` | 已用真实回归覆盖（非缺口） | `mobile/android/app/src/main/java/com/lemo67/app/LemoDownloadProbe.java`（HEAD → 403/405/501 时退化为 `Range: bytes=0-0` 的 GET）；测试 `mobile/android/app/src/test/java/com/lemo67/app/LemoDownloadProbeTest.java`（用 `ServerSocket` 手写最小 HTTP 服务端复现，CI `testDebugUnitTest` 执行） | **未打真实 OSS 桶**：回退路径由本地等价服务端验证，真桶兼容性仍建议随真机验收抽查一次 |
| 新-9 | **Android 下载入队后仍由系统 DownloadManager 自行跟随重定向（TOCTOU）**：壳层只能保证「入队前每一跳都合法且把校验过的终态 URL 交给 DownloadManager」，入队之后的行为不可观测 | 剩余风险（已收窄，未消除） | `LemoDownloader` 预检逐跳 `LemoDownloadPolicy.isAllowedRedirect`、最多 5 跳、`DownloadManager.Request` 用 `probe.finalUrl`；文档 [mobile/TEST_REPORT.md](mobile/TEST_REPORT.md) §4.1 | 彻底消除需自管下载器（V0.1 不做）；真机负向验收须覆盖「跳转到非白名单域名」场景 |
| 新-7 | 封禁账号换 handle 重注册（R-05 已知边界）与邮箱验证选填同源 | 未关闭（需产品/基础设施决策） | [SECURITY-BAN-MATRIX.md](SECURITY-BAN-MATRIX.md)「已知边界」；[SECURITY-MANUAL-ACCEPTANCE.md](SECURITY-MANUAL-ACCEPTANCE.md) §3 | 需要邮箱验证/IP/设备限制，属独立批次 |

## 5. 怎么复核这张表（每项都能重跑）

| 想验的东西 | 命令/入口 | 通过判据 |
| --- | --- | --- |
| 钩子契约（拒绝分支不 next、回滚集、状态流转） | `npm test`（`tests/hooks/`） | 全绿；新增用例必须在修复前先红 |
| 真实 PocketBase 行为（迁移、触发器、真实请求） | `npm run test:pb`（`PB_BINARY` 指向 0.40.5） | 全绿：当前基线 **109 例**（`community` 82 + `limits` 11 + `media-quota` 16）。⚠️ 本机 Windows 上三个文件并发跑**偶发**在 worker e2e 段被中断（已用基线提交 `fa13d86` 的独立工作树 A/B 复现，属既有环境/测试基建 flake，不是本表所列修改变动引起）；拆分单文件跑可全绿，CI 为 Ubuntu 单跑不受影响 |
| 迁移可升级、可幂等 | `node scripts/migration-drill.mjs` | `MIGRATION DRILL PASS（全新库 + 存量升级）` |
| 生产安全环境 | `npm run preflight -- --prod` | PASS；`LEMO_BACKUP_ACL_VERIFIED=1` 回执存在 |
| 生产镜像验收 | `npm run verify:security-docker` | 闸门数字与回执见 [SECURITY-MANUAL-ACCEPTANCE.md](SECURITY-MANUAL-ACCEPTANCE.md) §6 |
| 人工验收项 | [SECURITY-MANUAL-ACCEPTANCE.md](SECURITY-MANUAL-ACCEPTANCE.md) | 逐项勾选并留证据；未勾选不得把对应编号写成已关闭 |

## 6. 变更记录

| 日期 | 变更 | 说明 |
| --- | --- | --- |
| 2026-12-07 | 建立本表（分支 `fix/p10-risk-register`，合并 `f3e257d`） | 固化 R-01/R-05/R-06/R-10/R-11/R-12/R-13/R-14/R-16/R-19/R-20/R-21/R-23/R-24/R-25 的原始含义与关闭依据；登记两处独立复核（R-20、R-14）与 7 条 `新-N` 发现 |
| 2026-12-07 | **第五轮复审收尾同步**（本提交） | 把第五轮 6 个 PR 的落地结果并入关闭依据：R-10 → #106+#115、R-11 → #108+#116、R-12 → #107+#113、R-13 → #112+#117、R-14 → #117、R-16 → #109+#114、R-20 → #117、移动端 → #105+#110+#111；迁移号更正为 `1798800000_rate_counters` / `1798800001_media_usage` / `1798800002_shops_url_review`；新增 `新-8`（Android HEAD→Range-GET 兼容性，未打真实 OSS）与 `新-9`（DownloadManager 入队后重定向 TOCTOU）；`test:pb` 基线更新为 109 例。**R-13/R-14/R-20 仍为「部分关闭」**：存量数据处置与复核 SOP 未完成 |

### 附：其他在仓库中出现过的编号（不在本轮 canonical 映射内，仅记录现状）

| 编号 | 出现位置 | 现状 |
| --- | --- | --- |
| R-02 | `backend/pb_hooks/moderation.pb.js`（authorId/作者快照回滚）、`tests/hooks/moderation.test.ts` | 已落地并有测试（作者身份由服务端钉死）；未纳入本轮复核范围 |
| R-03 / R-04 | CHANGELOG「安全整改 PR1：身份归属与封禁边界（R-02/R-03/R-04/R-05）」标题 | 仓库内无独立定义文本，**原始含义待所有者补齐**，不猜测 |
| R-07 / R-08 | [SECURITY-MANUAL-ACCEPTANCE.md](SECURITY-MANUAL-ACCEPTANCE.md) 标题（入口/网络类人工项） | 同上：仓库内无独立定义，不猜测；对应人工项见该文档 §2 |
| R-15 | `backend/pb_migrations/1798600000_posts_legacy_unique.js`、`scripts/legacyid-diagnose.mjs`、`tests/scripts/legacyid-core.test.ts` | 新写入唯一约束已落地；**存量重复未清理**（见 §3.2 #7） |
| R-17 / R-18 / R-22 | 仓库内未检索到定义 | 未收录，待所有者补齐原始含义后再登记 |
