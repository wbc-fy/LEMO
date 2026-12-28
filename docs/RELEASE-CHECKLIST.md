# 上线验收清单与故障恢复手册

> 适用范围：本仓库当前部署形态（Next.js web + PocketBase + 可选 worker/backup/caddy，Docker Compose）。
> 分三类标注：**[自动]** = CI 或脚本可复现验证；**[人工]** = 需要人看/需要生产环境；**[未覆盖]** = 目前没有验证手段，别再假装验过。

---

## 一、上线验收清单（按顺序执行）

按[项目健康检查](PROJECT-HEALTH.md)查看本次依赖、首载脚本和文档覆盖结果。上线后确认生产定时器实际触发，核对发版后采集且未满 20 分钟的报告。逐项复核展柜写入、加工等待、备份、异地复制与最近一次生产恢复演练。单独标明需复核项和证据缺失项。报告过期时查服务日志并手动复查。

### 1. 代码与检查

| # | 项目 | 方式 | 证据 |
|---|---|---|---|
| 1.1 | 单元/组件测试 | [自动] | `npm test`，记录本次提交的 CI 链接及通过、失败、跳过数。Windows 跳过的 POSIX 用例以 Linux 作业为准 |
| 1.2 | 类型检查 | [自动] | `npm run typecheck` |
| 1.3 | 生产构建 | [自动] | `npm run build`（独立工作树，勿在主工作树跑） |
| 1.4 | 真实 PocketBase 集成 | [自动] | `PB_BINARY=… node --test tests/pocketbase/community.integration.mjs`（当前 72 项） |
| 1.5 | 依赖高危漏洞 | [自动] | CI 内 `npm audit --omit=dev --audit-level=high` |
| 1.6 | 分支保护 / 必需检查 | [人工] | `gh api repos/:owner/:repo/branches/main/protection`；必需检查 = `Typecheck, tests and build`、`PocketBase integration`、`Browser E2E`（strict + enforce admins；2026-12-07 核实并加入 E2E） |
| 1.7 | Actions 固定版本与最小权限 | [人工] | 工作流内 `uses: …@<sha>` + 顶层 `permissions: contents: read` |
| 1.8 | main 合并后仍有验证 | [自动] | `push: branches: [main]` 触发同一套检查 |
| 1.9 | Git HEAD 文件完整性 | [自动] | `npm run verify:head`（`git fsck` + 冲突/删除/缺失/未提交改动四检；CI 在构建前跑）。**只覆盖已跟踪文件**：从未 `git add` 的新文件不在其范围，发版前仍需 `git status --short` 人工确认新增文件为零 |
| 1.10 | 浏览器端到端（认证 / 会话恢复 / A/B 切号 / A/B 旧请求竞态 / 旧查询隔离 / 搜索 / 设计师分页含第二页失败重试 / 运行时隔离 / 发布—详情—喜欢） | [自动] | `npm run test:e2e`：真实 `next build`+`next start`、临时 PocketBase（全量迁移）、真实 Chromium；**隔离构建目录 `.e2e-next`（无复用模式，普通 `.next` 构建前后 ID 必须不变）**；**PB 端口每轮动态**；宿主 env 先清洗（只回环、每轮随机内部密钥、AI/OSS/CDN/SMTP/Turnstile 全关）且 `__NEXT_PROCESSED_ENV=true` 阻止 Next 读取本地 `.env*`；**所有规格共用自动网络守卫，只允许本轮 Next/PB 的确切 origin**；0 retry、串行、无固定 sleep。失败留 trace/截图 + 前后端日志（CI 附件 `e2e-artifacts`，保留 7 天） |

### 2. 数据库迁移

| # | 项目 | 方式 | 说明 |
|---|---|---|---|
| 2.1 | 全新库初始化 | [自动] | `node scripts/migration-drill.mjs`：空目录跑全量迁移，断言关键集合/字段/索引 |
| 2.2 | 存量库升级 | [自动] | 同上：先跑「上一批」迁移集合 + 播种一行，再全量升级，断言旧行保留、新字段就位 |
| 2.3 | 迁移失败可定位 | [自动] | 演练失败时打印 PocketBase 输出尾部 + 未通过断言，退出码非零即阻断部署 |
| 2.4 | 生产库备份后再迁移 | [人工] | 部署脚本跑迁移前先确认当日备份已生成（`pb_data/backups/*.zip` 最新时间 < 24h） |

### 3. 备份与恢复

| # | 项目 | 方式 | 说明 |
|---|---|---|---|
| 3.1 | 备份产物可恢复 | [自动] | `node scripts/restore-drill.mjs`：播种 → PB 原生备份 → 解包到**全新临时目录** → 独立实例校验账号/计数/字段/文件 sha256 |
| 3.2 | 异地（OSS/R2）备份覆盖 storage | [自动] | compose `backup` 服务同时同步 `pb_data/backups` 与 `pb_data/storage`，失败即容器重启并打 `BACKUP_FAILED` |
| 3.3 | 异地复制最近成功时间 | [人工] | 在服务器 `docker compose logs backup` 找最近一次 `BACKUP_OK`，并核对 `/state/last-success` 时间戳。真实可读性另以 3.4 的隔离演练为准 |
| 3.4 | 生产恢复演练 | [人工] | `sh scripts/recovery-drill.sh`（宿主机，独立端口 8099，落 `ops_snapshots(kind=drill)`） |
| 3.5 | 只读快照/对象版本 | [未覆盖] | 依赖云厂商桶版本与生命周期策略，仓库无法验证 |

### 4. 配置与密钥

| # | 项目 | 方式 | 说明 |
|---|---|---|---|
| 4.1 | 部署前配置体检 | [自动] | **服务器端**就地检查目标机 `.env`（密钥不出服务器），在本地构建与镜像外运**之前**执行；失败 exit 91 中止。本地/CI 自检：`node scripts/preflight.mjs --prod` |
| 4.2 | 无故障注入残留 | [自动] | preflight 检查 `LEMO_FAULT_*` 全部为空 |
| 4.3 | 开发放行开关未开 | [自动] | preflight 检查 `LEMO_INTERNAL_ALLOW_OPEN` 为空、`LEMO_INTERNAL_SECRET ≥ 24` |
| 4.4 | 数据面不是 localhost | [自动] | preflight `--prod` 检查 `NEXT_PUBLIC_POCKETBASE_URL` |
| 4.5 | 超管弱口令 | [自动] | preflight 长度与默认词检查 |
| 4.6 | Turnstile/邮件/AI 密钥真实有效 | [人工] | 需真实账号，preflight 只能查"是否配置" |

### 5. 服务可用性

| # | 项目 | 方式 | 说明 |
|---|---|---|---|
| 5.1 | 容器跑的是新镜像 | [自动] | deploy 三查（容器 image id == 最新 tag id），不一致自动 force-recreate 复核 |
| 5.2 | PB 健康 | [自动] | deploy 内 `curl /api/health` 必须返回 HTTP 200 且 JSON 含 `"code":200` 与 `"message":"API is healthy."`（PB 0.4x 契约；旧文案 `"status":"ok"` 已过时） |
| 5.3 | Web 首页 200 | [自动] | deploy 内 `curl -w %{http_code}` 必须 200 |
| 5.4 | 登录 / 发帖 / 搜索 / 设计师分页 | [自动] | `npm run test:e2e`（真实 Next + 临时 PB + Chromium）；生产环境仍按 `docs/OPERATIONS.md` 冒烟清单点一次反代/OSS/真密钥相关项（这些不在本地 E2E 范围） |
| 5.5 | 反代 + HTTPS + 域名 | [人工] | `COMPOSE_PROFILES=proxy` 时 Caddy 改配置必须 `caddy validate` + `restart` |

### 6. 后台任务

| # | 项目 | 方式 | 说明 |
|---|---|---|---|
| 6.1 | worker 领取/租约/结算 | [自动] | 集成测试真实 `processing_workers` 身份 |
| 6.2 | 孤儿产物巡检 | [自动] | `npm run ops:orphans-patrol`（rclone 清单 + PB 只读快照，**只读**）；**不提供删除** |
| 6.3 | AI 额度长期 reserved 对账 | [自动/人工] | `/api/lemo/agent/usage/reconcile` + `npm run ops:ai-reconcile`（支持 `--alert-cmd`，**未内置 cron**） |
| 6.4 | 额度真实扣费金额 | [未覆盖] | 依赖供应商账单，仓库只保证"不重复结算/不伪造未知用量" |

---

## 二、部署失败与回滚

1. **部署脚本在任一闸门失败即非零退出**（与 `scripts/lib/deploy-checks.mjs#DEPLOY_EXIT` 一致）：
   `90` = 远端目录不存在；`91` = 服务器端配置体检未过（构建/外运前）；`92` = 版本核对/外运载荷失败；`93` = pocketbase 构建失败或三查未收口；`94` = web 构建失败；`96` = 服务器缺少外运镜像；其余 = ssh/远端命令失败。
2. **失败先看**：`docker compose ps`、`docker compose logs --tail 80 pocketbase`、`web`，再对照退出码。
3. **回滚步骤**（服务器上，`/opt/lemo`）：
   ```sh
   git log --oneline -5
   git checkout <上一个已验证 commit>
   docker compose up -d --build pocketbase web   # worker 启用时一并带上
   # 复核：容器 image id == 最新 tag、/api/health == ok、首页 200
   ```
4. **数据回滚**（仅在迁移破坏数据时）：
   ```sh
   docker compose stop web worker
   # 从 pb_data/backups 选部署前那一份
   docker compose exec pocketbase ls -t /pb/pb_data/backups | head
   # 走 PB 控制台 Settings → Backups → Restore，或按 recovery-drill.sh 的恢复路径
   ```
   恢复后必须重跑 `restore-drill` 等价校验（账号可登录、关键集合计数、文件可下载）。
5. **不要**在没有备份确认的情况下回滚迁移；迁移 down 不等于数据回滚。

---

## 三、故障恢复手册（按症状）

| 症状 | 先查 | 处置 |
|---|---|---|
| 全站 502 / 空白 | `docker compose ps`、caddy 日志 | 容器未起 → `up -d`；镜像旧 → 重跑 deploy |
| 登录 401/403 | `SUPERUSER_*`、`LEMO_INTERNAL_SECRET` 两侧一致、Turnstile | 跑 preflight；核对 web 与 pocketbase 的 secret 同值 |
| 上传 503 | `OSS_MODS_*` 四项是否齐全 | preflight 会报"要么全配要么全空" |
| 搜索/设计师全空 | PB `/api/health`、`mod_parts` 是否 published | 空结果是合法状态；异常看 `lemo.pb_hooks` 日志 |
| AI 对话 409/500 | `agent_usage_requests` 状态、内部密钥 | 409 = 重复请求幂等；500 看额度路由日志 |
| worker 长期 pending | `upload_jobs.leaseUntil`、worker 日志 `ev:reclaim` | 等周期回收（5 分钟）或手动 `reclaim`；确认 OSS 权限 |
| 备份连续失败 | `docker compose logs backup` | 凭据/桶权限；`BACKUP_FAILED` 会重启容器重试 |
| 恢复后文件 404 | 备份是否含 `storage/`、`LEMO_PB_SERVER_URL` | 用 `restore-drill` 复现；检查 URL 派生基址 |

---

## 四、明确未覆盖

- 浏览器 E2E 的边界：覆盖本地真实 Next + 临时 PocketBase + Chromium 的认证/会话恢复/A/B 切号/旧请求隔离/全局搜索/设计师分页/失败重试/发布—详情—喜欢；**不覆盖**生产反代、真实 OSS 对象、Turnstile 真密钥、邮件送达与第三方计费。`scripts/shot-routes.mjs` 等 CDP 脚本仍是取证工具，不是门禁。
- `Browser E2E` 已接入 CI，并于 2026-12-07 写入 `main` 分支保护的必需检查（与 `Typecheck, tests and build`、`PocketBase integration` 并列，strict + enforce admins）。若日后临时下线该 job，必须同步从分支保护移除，否则所有 PR 会被"Expected"卡住。
- 生产真实 OSS 对象删除/恢复：受"未经授权不得操作生产"约束，仓库不做。
- 第三方支付/邮件送达率/AI 供应商计费一致性：需外部系统对账。
- 多实例并发下的 PB 写竞争基准：见 §五（脚本化基准，CI 只跑小规模）。
