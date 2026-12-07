# 安全整改人工验收清单（R-01/R-06/R-07/R-08/R-19）

> 本清单是**部署前必须由所有者/运维人工完成**的事项。代码/CI/隔离容器测试只能证明
> 机制存在，不能替代生产配置与凭据状态的核查。未完成项不得标记为“已关闭”。

## 1. 生产凭据与账号

| 项 | 操作 | 证据 | 状态 |
|---|---|---|---|
| 旧超管口令轮换 | 控制台/`/_/` 改强口令，同步 `/opt/lemo/.env` 的 `SUPERUSER_PASSWORD`；不在对话/日志出现值 | 部署后外部超管登录 200；旧口令登录 400 | ☐ 待人工 |
| demo 账号清理 | 生产 `LEMO_ALLOW_DEMO=0`；部署后确认 `demo@lemo.local` 为 `isBanned=true`、`verified=false`、固定口令登录失败 | `/_/` 用户行 + 一次受控登录失败 | ☐ 待部署后核查 |
| cast 种子账号 | 24 个 `castseed*` 生产账号建议改随机口令或停用；`backend/.seed-cast-creds.json` 不进任何共享/备份 | 账号列表 + 凭据文件不存在于服务器仓库 | ☐ 待决策 |
| 管理员绑定 | `ADMIN_USER_ID` 填 15 位 users.id；不使用未验证邮箱 | `npm run preflight -- --prod` PASS；`/admin` 可进 | ☐ 待配置 |
| MFA | PocketBase 超管 2FA/Passkey 尚未实现；当前以 IP 白名单 + SSH 隧道替代 | 记录为**未完成**，不得写成已启用 | ☐ 未完成 |

## 2. 入口与网络

| 项 | 操作 | 证据 | 状态 |
|---|---|---|---|
| `/_/` 来源白名单 | `LEMO_ADMIN_ALLOW_IPS` 只列运维出口 IP/CIDR（默认回环需 SSH 隧道）；不允许 `0.0.0.0/0` | 外部 `curl https://api.<domain>/_/` = 404；隧道内 = 200 | ☐ 待配置 |
| 超管认证 API | 同一白名单覆盖 `/api/collections/_superusers/*` | 外部 POST = 404 | ☐ 待验收 |
| 安全响应头 | 主域/API 域返回 `frame-ancestors`/`XFO`/`nosniff`/`HSTS`/`Referrer-Policy` | 部署后 `curl -I` 逐项核对 | ☐ 待验收 |
| Caddy 版本 | 仍为 2.4.6（2021）；本轮未升级 | 记录为**已知未完成**；升级需单独验证 SSE/日志过滤 | ☐ 未完成 |

## 3. 限流与注册

| 项 | 操作 | 证据 | 状态 |
|---|---|---|---|
| PB 限流 | 部署后 `/_/` Settings → Rate limits `enabled=true`，规则为 `*:auth@guest` / `*:create` / `/api/` | 游客登录爆破出现 429；已认证 refresh 不 429 | ☐ 待部署验收 |
| Next 限流 | turnstile/upload/agent/job-status/play-url 进程内限流生效 | 单 IP 高频 429 | ☐ 待验收 |
| Turnstile | 生产 `TURNSTILE_SECRET` 真实值；缺失时严格模式拒绝注册/启动 | 无 token 注册 400；空 secret 启动失败 | ☐ 待配置 |
| 邮箱验证 | 推广期仍选填、无邮箱验证；批量注册只能缓解 | 记录为**残留风险**，不标记关闭 | ☐ 未完成 |

## 4. 备份与 OSS（R-19）

| 项 | 操作 | 证据 | 状态 |
|---|---|---|---|
| 备份桶私有 | OSS 控制台确认 bucket 无公共读/写，RAM 仅该桶最小权限 | 截图/策略文本（不入仓库） | ☐ 待人工 |
| 备份加密 | 开启 SSE-KMS 或 SSE-OSS | 桶属性截图 | ☐ 待人工 |
| 核查回执 | 完成后 `.env` 写 `LEMO_BACKUP_ACL_VERIFIED=1`，否则 preflight/deploy FAIL | `preflight --prod` PASS | ☐ 待回执 |
| AK/SK 轮换 | 轮换后同步 `.env`，重启 backup 容器 | `BACKUP_OK` 日志 | ☐ 待人工 |
| 恢复演练 | 从 OSS 拉最新备份到临时实例恢复；R2 另演一次 | 恢复后登录/帖子/图片检查 | ☐ 待人工 |

## 5. 数据库与内容

| 项 | 操作 | 证据 | 状态 |
|---|---|---|---|
| legacyId 诊断 | 生产只读运行 `npm run ops:legacyid-diagnose`（超管凭据仅环境变量） | 报告重复组/关联计数；有重复 exit 1 | ☐ 待运行 |
| 存量重复处理 | 按诊断报告由所有者决定 canonical 行与关联重映射；不盲删 | 单独迁移/修复记录 | ☐ 待决策 |
| 迁移演练 | 发版前 `npm run drill:all` | 全新库 + 存量升级 PASS | ☐ 每次发版 |

## 6. 验证记录（本轮代码/隔离环境已完成，不等于生产关闭）

- 限流真实 Docker：20 用户并发 auth-refresh 0 个 429；游客爆破 20/30 个 429；已认证读 0 个 429。
- `/_/` 真实 Docker：非白名单 404（页面 + 超管认证 API），白名单 CIDR 200，普通 `/api/*` 200。
- demo：生产模式 setup 后固定口令登出失败；管理员解封后固定口令仍失败（已轮换）。
- 以上均为**临时容器/合成账号**，不触及生产。

## 7. V3.0 第一批生产验收执行单（所有者）

> 本节只给步骤与判据；凭据、OSS 控制台、账号处置由所有者执行。执行时不得把
> `.env`、keystore、AK/SK、用户 token 贴进聊天或提交到仓库。

| 顺序 | 动作 | 命令/入口 | 通过判据 | 失败处理 |
| --- | --- | --- | --- | --- |
| 1 | 迁移演练 | `npm run drill:all` | 输出 `MIGRATION DRILL PASS`；全新库 + 存量升级均通过 | 停止部署，保留日志，按 LESSONS §六 排查 |
| 2 | 备份恢复 | 从 OSS 拉最新备份到临时实例，启动临时 PB | 登录/帖子/图片可读；恢复实例不接生产流量 | 不覆盖生产，先修恢复脚本 |
| 3 | 生产配置预检 | `npm run preflight -- --prod` | PASS；`LEMO_BACKUP_ACL_VERIFIED=1` 存在 | 按失败项修 `.env`，不跳过 |
| 4 | 安全镜像验收 | `npm run verify:security-docker` | `SECURITY_DOCKER_PASS`（限流/管理端/Next→PB） | 保留容器日志，修后重跑 |
| 5 | 部署前回归 | `npm run typecheck && npm test && npm run build` | 全绿 | 阻断发布 |
| 6 | 外部超管登录 | 外部网络打开 `https://api.<domain>/_/` | 白名单外 404；SSH 隧道内 200 | 不得用内网成功代替外部验收 |
| 7 | 安全头 | `curl -I https://<domain>/` 与 API 域 | HSTS/nosniff/XFO/frame-ancestors/Referrer/Permissions 齐全 | 修 Caddyfile 后重载 |
| 8 | 限流 | 游客登录爆破 / 已认证 refresh | 游客 429；已认证 refresh 不被误伤 | 查 PB rate limits 规则 |
| 9 | 备份 ACL | OSS 控制台确认桶私有、RAM 最小权限、SSE | 截图/策略文本（不入库） | 未确认不得标关闭 |
| 10 | 部署后复核 | `docs/SECURITY-MANUAL-ACCEPTANCE.md` §1–§5 逐项 | 全部勾选并留证据 | 未勾选项保持“待人工” |

**本批代码侧新增的自动门禁**（不能替代上表人工项）：

- `npm test`：R-11 行数配额、Android minSdk 兼容、生产安全头/Worker 隔离配置、reduced-motion 回归。
- `npm run drill:all` / `npm run preflight -- --prod` / `npm run verify:security-docker`：仍需在目标机执行。
- Android CI：`testDebugUnitTest` + `lintDebug` + `assembleDebug`；签名 release 为手动 workflow。
