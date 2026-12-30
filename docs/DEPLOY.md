# LEMO 部署手册（本地生产化 批次5⑦ + 公网内测 批次6④）

## 配对完整站的独立存储

只对 services/backend-global 使用独立环境文件。网页构建需要 NEXT_PUBLIC_TURNSTILE_SITEKEY，运行时需要 TURNSTILE_SECRET。兼容 GLOBAL_TURNSTILE_SITEKEY 和 GLOBAL_TURNSTILE_SECRET，后者优先。更换站点公钥后重新构建网页。正式实例必须提供独立 GLOBAL_SUPERUSER_EMAIL 和密码，禁止使用测试账户。保持严格模式，账号验证和找回密码由账号站处理，不把国内 SMTP 密码下发到本站。

- 私有改件使用 R2_ENDPOINT、R2_MODS_BUCKET、R2_MODS_AK、R2_MODS_SK，桶限定 lemo-intl-mods。CORS 仅放行两条国际网页来源的 GET、HEAD、PUT，允许 Content-Type 和 If-None-Match。加工容器以 worker profile 运行。签名读取沿用原有权限，模型、加工件和受限文件不得放入公开桶。
- 需要公开缩略图时在 compose.yml 后叠加 media.compose.yml 并重新构建 web，默认项目名 lemo-global。仅为 thumbnails 提供 R2_MEDIA_BUCKET、R2_MEDIA_AK、R2_MEDIA_SK、R2_MEDIA_PUBLIC_URL、CF_ZONE_ID、CF_PURGE_TOKEN。令牌只需国际域名 Cache Purge。单副本运行，保留 global_media_state 卷及撤回记录。每轮结束后等待一分钟再扫描，先处理撤回，清理失败下轮重试。索引缺失时回到本站 PB。只发布匿名可见、已发布、明确 original 且授权 print 或 remix 的效果图静态缩略图。模型预览仍须签名。CDN 清理不能撤回浏览器已保存的副本。停用前应先撤回对应内容，核对索引与边缘响应后再停任务。
- backup.compose.yml 单独使用，不与运行站点叠加。仅给该任务提供 R2_BACKUP_ENDPOINT、R2_BUCKET、R2_BACKUP_AK、R2_BACKUP_SK。沿用香港的 HK01 生成器，只读挂载国际数据卷，只收集 global/data.db、global/auxiliary.db 和 global/storage。快照输出交给 docker compose --env-file <备份环境文件> -f services/backend-global/backup.compose.yml run --rm -T backup 的标准输入。上传到 lemo-intl-backup 的 international/pb/v1/，同日同密文重复运行仅校验，不覆盖。单包超过 23 MiB 时拒绝上传，必须先调整现有快照容量策略。恢复要另取私钥、校验密文和 SQLite 完整性并抽查附件。该快照不包含 R2 模型对象。定时和保留策略需独立启用，禁止复用国内备份计划。

> 共享展柜与模型目录沿用国内 CDN 与 OSS，国际改件使用独立存储。正式切换前完成[双站媒体和网关核验](../international/README.md)。本页单机步骤只适用于原站。外运镜像和服务器构建均从 Compose 配置读取版本、入口、静态前缀和媒体参数。修改这些公开参数后重新构建对应网页。

> 部署前体检 `npm run preflight`、迁移演练 `npm run drill:migrations`、备份恢复演练 `npm run drill:restore`；完整验收与回滚清单见 [RELEASE-CHECKLIST.md](RELEASE-CHECKLIST.md)。

> 目标形态：**一台机器（或 VPS）上 `docker compose up --build` 一条命令拉起全站**。
> 本文档覆盖：编排结构、环境变量、数据持久化、常见陷阱（尤其 `NEXT_PUBLIC_*`
> 构建期内联）、非 Docker 的裸机替代方案；
> 批次6④ 新增：**§7 公网内测部署**（国内轻量服务器 IP:端口直连）、
> **§8 /_/ 后台运营手册**（举报处理/敏感词/手动验证/官方认证）、
> **§9 生产域名、备案与 HTTPS**、**§10 隐私与数据说明**。
> 运营者日常注意事项速查见姊妹篇 **`docs/OPERATIONS.md`**（本文是操作手册，
> 那篇是"注意什么、为什么"）。

## 1. 编排结构

```
docker-compose.yml
├── pocketbase   后端单二进制（backend/Dockerfile）
│     entrypoint：superuser upsert → serve（自动应用 pb_migrations + 加载 pb_hooks）
│                 → 健康等待 → node setup.mjs（演示账号 + 种子归属收敛）→ 常驻
│     端口 8090：REST API + 管理后台（http://localhost:8090/_/）
│     数据卷 pb_data → /pb/pb_data（迁移记录/业务数据/上传的图片文件全在这）
├── web          Next.js standalone（根 Dockerfile，三段式 deps→build→runner）
│     node server.js，端口 3000，depends_on pocketbase healthy
│     非 root 运行（nextjs:1001）
├── backup       rclone sidecar（P0-1，官方镜像不构建）
      只读挂 pb_data → /pb/pb_data:ro，depends_on pocketbase healthy
      启动等 1800s → 每 BACKUP_SYNC_INTERVAL 秒 copy 备份+图片到 OSS（R2 选配双写）
└── caddy        阶段2 反代（官方镜像 caddy:2，profiles=["proxy"] 门控）
      ⚠️ 仅当 .env 里 COMPOSE_PROFILES=proxy 才参与 up/down——本机开发默认不起
      端口 80/443（80 自动跳 443，证书签发与续期自动化）
      配置目录 bind mount ./proxy:/etc/caddy:ro；证书落命名卷 caddy_data/caddy_config
      分流：主域 → web:3000，api 子域 → pocketbase:8090（详见 §9.1）
```

- PocketBase 版本由 `backend/Dockerfile` 的 `ARG PB_VERSION=0.40.5` 钉死，
  **与本地开发用的 `backend/pocketbase.exe` 版本保持一致**（升级两处同改）。
- 镜像从 GitHub 官方 release 下载 linux-amd64 二进制——仓库里的 exe 是
  Windows 版且被 gitignore，不参与镜像构建。

## 2. 快速起停

```bash
npm run docker:up      # = docker compose up --build -d
npm run docker:down    # = docker compose down（pb_data 卷保留，数据不丢）
```

首启完成后：

| 入口 | 地址 |
|---|---|
| 前端 | http://localhost:3000 |
| PocketBase API | http://localhost:8090/api/health |
| PB 管理后台 | http://localhost:8090/_/ （admin@lemo.local / lemo-admin-2026） |
| 演示账号 | demo@lemo.local / demo12345678（setup.mjs 自动创建） |

**生产环境务必改掉默认超管密码**：`.env` 里设 `SUPERUSER_EMAIL/SUPERUSER_PASSWORD`
（compose 已透传），或起容器后进后台修改。

## 3. 环境变量

样例：本机 `.env.example`；**生产内测 `.env.production.example`**（批次6④，
含 SMTP 全套注释）。compose 自动读同目录 `.env`。

| 变量 | 消费方 | 默认 | 说明 |
|---|---|---|---|
| `NEXT_PUBLIC_POCKETBASE_URL` | web（**构建期**） | `http://localhost:8090` | 浏览器可达的 PB 地址；阶段1 = `http://<公网IP>:8090`，阶段2 = `https://api.<域名>` |
| `LEMO_DOMAIN` / `LEMO_API_DOMAIN` | caddy 容器（阶段2） | 空 = 容器不起 | 反代站点地址（Caddyfile 里 `{$LEMO_DOMAIN}` 文本占位取用）；**缺一即空站点地址，caddy 启动即退出** |
| `COMPOSE_PROFILES` | compose 自身（阶段2） | 空 | 设为 `proxy` 才把 caddy 服务纳入 `up/down`（deploy.mjs 读同一份 .env，脚本零改动）；本机留空即完全跳过 |
| `TRUSTED_PROXY_HEADERS` | pocketbase 容器 → setup.mjs 步骤5 | 空 = 跳过注入 | 逗号分隔的真实 IP 依据头（反代后填 `X-Forwarded-For`）；`useLeftmostIP` 由代码固定 `false`，形状说明见上方「反代 / 公网部署注意」 |
| `NEXT_PUBLIC_LEMO_BACKEND` | web（**构建期**） | `auto` | `auto` 探测健康走远程，不可达回落 mock；`pocketbase` 强制远程；`mock` 纯前端 |
| `LEMO_PB_SERVER_URL` | web（**运行时**，批次6①） | `http://pocketbase:8090` | RSC 服务端组件访问 PB 的容器内网地址——SSR 数据不依赖构建期值 |
| `PB_PORT` / `WEB_PORT` | compose | `8090` / `3000` | 宿主机映射端口；改动同步防火墙放行 |
| `HOST_BIND` | compose | `127.0.0.1` | 宿主绑定地址。**默认 loopback = 公网不可达，生产别设这个变量**；仅本机复现 §八.41 破图配方时临时 `0.0.0.0`。阶段2 收口的落点（§9.3） |
| `SUPERUSER_EMAIL/PASSWORD` | pocketbase 容器 + setup.mjs | admin@lemo.local / … | entrypoint 幂等 upsert；setup.mjs 同名 env 跟随登录（批次6① 起不再硬编码） |
| `SMTP_HOST/PORT/USERNAME/PASSWORD/TLS/AUTH_METHOD` | setup.mjs 步骤5 → PB settings（批次6①） | 空=跳过 | 注册验证邮件发信；**SMTP_HOST 或 SMTP_PASSWORD 缺失则整段跳过**（本机零影响） |
| `MAIL_SENDER_ADDRESS/NAME` | 同上 → settings.meta | 空 / 乐模 LEMO | 发件人展示（建议与 SMTP_USERNAME 一致） |
| `APP_URL` | 同上 → settings.meta.appURL | `http://localhost:3000` | 验证邮件 `{APP_URL}` 占位符来源；生产 = 前端公网地址 |
| `BACKUP_CRON` / `BACKUP_MAX_KEEP` | 同上 → settings.backups | `17 3 * * *` / `7` | PB 原生自动备份（见 §4） |
| `OSS_BACKUP_AK` / `OSS_BACKUP_SK` | backup 容器（P0-1） | 空 | RAM 子账号 AccessKey（最小权限策略只读写备份桶）；经 `RCLONE_CONFIG_OSS_*` 注入，无需 rclone.conf |
| `OSS_BACKUP_ENDPOINT` / `OSS_BUCKET` | backup 容器 | `oss-cn-beijing-internal.aliyuncs.com` / `lemo-backup-hb2` | 同 region 用内网 endpoint = 零流量费；跨 region 改公网域名 |
| `BACKUP_SYNC_INTERVAL` | backup 容器 | `86400` | 异地同步间隔（秒）；容器启动后先等 1800s 再首次同步 |
| `R2_BUCKET` / `R2_BACKUP_AK` / `R2_BACKUP_SK` / `R2_BACKUP_ENDPOINT` | backup 容器（第二介质冷备） | 全空 = **整段跳过** | Cloudflare R2 双写；`R2_BUCKET` 留空即不推，填了才走 `r2:` remote（endpoint 形如 `https://<账户ID>.r2.cloudflarestorage.com`） |
| `NEXT_PUBLIC_TURNSTILE_SITEKEY` | web（**构建期**，P0-2） | 空 = 控件不渲染 | Cloudflare Turnstile Site Key；改值必须 `docker compose build web`，且 Dockerfile 的 `ARG`+`ENV` 要成对存在（只写 compose `build.args` 会被静默丢弃） |
| `TURNSTILE_SECRET` | web（**运行时**） | 空或 `<…>` 占位 = 降级放行 | Secret Key，只活在服务端；已填真值时**注册**（2026-10-24 起仅此一处）**必须**带有效 token（无 token → 400；容器到不了 Cloudflare → 502，判读见 OPERATIONS「Turnstile」节与 LESSONS §八 happy-eyeballs 条） |
| `ADMIN_USER_EMAIL` | pocketbase 容器 → setup.mjs 步骤6（批次7） | 空 = 跳过标记 | 只放 email，操作员密码永不进 env/仓库；改动需 `up -d pocketbase` 重建才重跑标记 |
| `PB_URL` | backend/setup.mjs（裸机直跑时） | `http://127.0.0.1:8090` | 容器内 entrypoint 已自动注入 |

### ⚠️ 头号陷阱：`NEXT_PUBLIC_*` 是构建期内联

Next.js 在 `next build` 时把 `NEXT_PUBLIC_*` 的值**静态替换进 JS bundle**，
运行时改环境变量**无效**。因此：

- 值必须是**浏览器**可达的地址（`localhost:8090` 是宿主机映射端口视角；
  **不要**填 `http://pocketbase:8090` 这种容器互访名——浏览器解析不到）；
- 改地址/端口/域名后必须 `docker compose build web` 重新构建；
- 前端连不上后端时，第一检查项就是构建时用的这个值。

### 反代 / 公网部署注意

- PocketBase 走反代（caddy/nginx/traefik）时须转发真实客户端 IP，并在
  PB 设置里配 `trustedProxy`——**0.40 的形状是 `{ headers: string[], useLeftmostIP: boolean }`，
  不是早期版本的 CIDR 字符串**（`backend/pb_data/types.d.ts` L13817/L14046）。本仓已把它 env 化：
  `.env` 的 `TRUSTED_PROXY_HEADERS=X-Forwarded-For` → setup.mjs 步骤5 注入，`useLeftmostIP` 固定
  `false`（取最右端=反代看到的真实对端；取最左端=信任客户端自填）。不配的后果是匿名浏览计数的
  `e.realIP()` 全部折叠成反代地址，同日只计一次（批次5⑥ 的去重键语义）；
- **配套安全账**：开了头信任就必须收掉 `PB_PORT` 的公网直连映射，否则访客绕过反代直接自填
  `X-Forwarded-For`，去重键任其伪造（收法见 §9.3）；
- 反代分流用**子域名**而不是同域路径：`/api/*` 归 PocketBase 会吃掉 Next 自己的
  `/api/turnstile/verify`（§9.1）；
- 全站上 HTTPS 后 `NEXT_PUBLIC_POCKETBASE_URL` 同步换 `https://`，重建 web；
- PB 管理后台 `/_/` 建议用反代做 IP 白名单或 basic auth 加锁。

## 4. 数据持久化与备份

- 一切状态在命名卷 `pb_data`：SQLite 库（业务数据+迁移记录）+ `storage/`
  （上传的藏品/帖子照片）+ `backups/`（原生自动备份落点）；
- **自动备份（批次6① 已默认开启）**：setup.mjs 步骤5 注入 `backups.cron="17 3 * * *"`
  （每天 03:17）+ `cronMaxKeep=7`（滚动保留 7 份），PB 原生能力零钩子代码；
  `/_/` 后台 → Settings → Backups 可立即手动触发/下载；
- **异地备份（P0-1 已内置，2026-10-22 上线；V3.1.1 加固）**：`backup` 服务
  （`rclone/rclone:1.76.0` 固定版本，只读挂 `pb_data` 卷）每 `BACKUP_SYNC_INTERVAL` 秒把
  `backups/*.zip` 与 `storage/` 增量推到对象存储；**任一步失败即 `BACKUP_FAILED` + exit 1，
  不再假报成功**（`restart: unless-stopped` 负责重试，最近成功时间见 `/state/last-success`）。
  `OSS_*` 四个变量配好即推阿里云 OSS，`R2_BUCKET` 非空则再双写一份
  Cloudflare R2（第二介质，防同账号一起丢）。**不用再手写宿主机 cron tar**——
  验证与月度恢复演练步骤见 [OPERATIONS.md §四](OPERATIONS.md)（唯一真相源，别在此复制）；
- 手动整卷备份：`docker compose exec pocketbase tar czf - /pb/pb_data > backup.tgz`
  （或停服后直接拷卷）；恢复 = 解包回卷再起容器（迁移幂等，自动跳过已应用项）；
- `docker compose down -v` 会**删卷**（连同全部数据），慎用；
- 迁移是唯一 schema 真相源：新字段/新集合 = 追加 `backend/pb_migrations/`
  文件，重启容器自动应用（红线 §5）。

## 5. 裸机替代（不用 Docker）

1. 后端：下载对应平台 PocketBase v0.40.5 → `superuser upsert` → `serve`
   （自动迁移）→ `PB_URL=… node backend/setup.mjs`；
2. 前端：`npm ci && npm run build && npm run start`（standalone 产物同样可用：
   `node .next/standalone/server.js`，需手动拷 `.next/static` 与 `public/` 进
   standalone 目录——Docker runner 层做的就是这件事）；
3. Windows 本地开发快捷方式：`npm run pb:serve` + `npm run pb:setup` + `npm run dev`。

## 6. 故障排查

| 症状 | 排查 |
|---|---|
| web 起不来，日志 `EADDRINUSE` | 宿主 3000 被占（常见：`next dev` 还开着）；先停本地 dev |
| 前端页面能开但全部回落 mock 内容 | ①`NEXT_PUBLIC_POCKETBASE_URL` 构建值是否浏览器可达 ②pocketbase 容器 healthy？③`NEXT_PUBLIC_LEMO_BACKEND=mock` 误设？ |
| pocketbase 容器 crash-loop | `docker compose logs pocketbase`——常见：迁移报错（全批回滚，修迁移文件后 `up --build`）；entrypoint 在 setup 失败时不退出，可进容器排查 |
| 匿名浏览数不涨 | 同日同人只计一次是**预期**（post_views UNIQUE 去重）；反代未透传真实 IP 也会全员折叠成一个键，见 §3 |
| 上传的照片 404 | 图片文件存 `pb_data/storage/`——确认卷没被 `down -v` 删掉 |
| 注册后收不到验证邮件 | ①`.env` SMTP 段是否填全（HOST+PASSWORD 缺一即跳过注入，setup 日志有提示）②`/_/` → Settings → Mail 点 Test 发测试信看报错 ③QQ 邮箱必须用**授权码**不是登录密码 ④收件方垃圾箱 |
| 未验证用户登录报 403 | **仅验证门槛期预期**（批次6① authRule="verified = true"）；**推广期（1795600000）authRule 不读 verified → 未验证登录 200 是预期**。验证门槛期：点邮件链接完成验证；没收到邮件走登录页「重发验证邮件」；兜底 = /admin 用户管理开「邮箱验证」开关（§8.3）或超管 `/_/` 勾 verified（§8.6） |

## 7. 公网内测部署（批次6④：国内轻量服务器，阶段1 IP:端口直连）

> 用户拍板路线：**阶段1** 大陆轻量服务器（2C2G，¥99–199/年档）IP:端口直连
> 圈内内测（HTTP，不触发备案）→ **阶段2** 域名 + ICP 备案 + HTTPS（§9）。

### 7.1 服务器选型与初始化

- 系统：Ubuntu 22.04 LTS 或 Debian 12（x86_64）；2C2G 起步（PB + Next standalone 很省）
- 云控制台防火墙/安全组放行：`22`（ssh，建议限源 IP）、`3000`（前端）、`8090`（API+后台；
  上线稳定后可收紧为仅管理员 IP，或干脆关外网只留内网+ssh 隧道进后台）
- 一次性安装（root）：
  ```bash
  apt update && apt install -y git curl
  curl -fsSL https://get.docker.com | sh
  systemctl enable --now docker
  ```

### 7.2 首次部署（本机执行，ssh 密钥免密）

```bash
npm run deploy:init -- --host root@<公网IP>   # clone 到 /opt/lemo + 生成 .env 模板
ssh root@<公网IP> "vim /opt/lemo/.env"        # 人工填：公网IP、强超管密码、SMTP（密钥不过脚本）
npm run deploy -- --host root@<公网IP>        # pull + compose up -d --build + 日志判读
```

### 7.3 日常更新发版

本机 push → `npm run deploy -- --host root@<公网IP>`（可选 `--timeout-min 120` 调轮询预算）。
脚本 v3（2026-10-23 镜像外运定稿；v2 的 nohup 脱管 / 三查教训 §八.23/§八.39 全保留）：
- **镜像外运（默认路径）**：web 镜像在**本机**构建（分钟级）→ `docker save | gzip -1 | ssh | docker load`
  → 服务器只 `up -d` + 三查。旧路径在 2C2G 上跑 `next build` 实测 ~24min，是发版的全部成本
  （耗时模型见 LESSONS §1.8/§1.9）。前置硬校验三条，任一不过直接退出：工作区干净、
  `HEAD == origin/main`（镜像必须等于已推送的 commit）、本地 Docker 守护进程在跑；
  `NEXT_PUBLIC_*` 三个构建期内联值从服务器 `.env` 现取（只取这三个公开键，密钥不过脚本）；
  回退旧路径加 `--server-build`；
- **nohup 脱管**：服务器侧流程不依赖本地 ssh 会话——本地客户端被杀（会话压缩/断网）照常推进；
  **重跑脚本自动检测远端流程仍在跑并续接轮询**，不会重复点火；
- **pocketbase 镜像仍在服务器构建**（上下文小、秒级）；构建期轻量机仍可能进饥饿窗口
  （ping 活/ssh banner 超时/HTTP 000），轮询会打印提示继续等，**别强制重启**；
- **三查硬闸门**：完成后自动比对「容器运行镜像 id == 最新 tag 镜像 id」+ git HEAD——
  饥饿期内核重启后 `restart: unless-stopped` 拉起旧镜像容器形成「部署成功」假象，三查 ✗ = 失败；
- 全量日志自动拉回本地打印，**人工判读**（LESSONS §八.14：exit 0 ≠ 成功）：三查两行全 ✓、
  pocketbase 段有 `Server started at` + 本批迁移「[migrate …] 就绪」直出
  且 setup.mjs 打出 `✓ 14 个业务集合齐备`/`✓ 设置注入`；web 段有 `Ready in`。

**上线必测闸门**（2026-10-19 首部署定型；2026-10-28 阶段2 收口后地址改域名，坑源详见 LESSONS §八.22–25）：
1. 本机（非服务器）`curl https://api.<域名>/api/health` = 200（收口前是 `http://<公网IP>:8090/…`，
   现在 8090/3000 只绑 loopback，公网打必拒——见 §9.3；服务器上自检仍可 `curl 127.0.0.1:8090/api/health`）；
2. **超管访问按来源验收**。按 [Caddy 规则](../proxy/Caddyfile) 核对 `LEMO_ADMIN_ALLOW_IPS`。
   非白名单访问 `/_/` 和 `/api/collections/_superusers/*` 均应返回 404，不能据此重置口令或放宽白名单。
   通过授权来源或 SSH 隧道验证超管登录返回 200。口令和令牌不输出、不落盘。
3. SMTP 闭环：文件级 `--data-binary @utf8.json` 建测试号（中文名可测，§八.24）→ `request-verification` 2xx（授权码真实有效）→ 登录态按**当期 authRule** 断言 → 超管删测试记录；
   **推广期口径（1795600000，2026-11-17 起）**：authRule 已摘 verified 子句 → 未验证登录 **200 是预期**（旧文案 403 过期）；闭环 = 建号 200 / 发信 204 / 登录 200 / 删 204。推广期结束 down 还原验证门槛后回 403 口径；
4. 浏览器抽查首页/登录页：localStorage 空（demo 未自动登录）、登录页无演示按钮/明文凭据、应用 console 0 error（浏览器扩展噪声除外）。

### 7.3.1 分步编排 `scripts/release.mjs`（2026-11-16 新增，可选）

把 commit → push → deploy → 验收串成六步、**每步执行前停下确认**的编排器。它不替代
`deploy.mjs`（step 3 直接 spawn 它，脱管/续接/三查自愈那套逻辑一行不重写），补的是
**步骤之间**的坑：并行会话的在途改动、ssh 瞬时抖动、bind-mount 配置静默不生效、验收探针手敲出错。

```bash
npm run release -- --host root@<IP> --files a.ts,b.yml --msg-file /tmp/msg.txt   # 全程分步确认
npm run release -- --host root@<IP> --yes --only 4      # 只跑 gates（线上体检，只读）
npm run release -- --host root@<IP> --only 0            # 只盘点工作区归属与前置条件
```

| 步 | 内容 | 关键设计 |
|---|---|---|
| 0 preflight | HEAD vs origin/main、工作区改动**按是否点名分组**、本机 Docker、ssh 免密、远端是否已有构建在跑 | 不猜归属，只报事实；远端在跑就直接退出，防 §八.39 双构建 |
| 1 commit | `git add -- <显式路径>` → 校验暂存区没多出文件 → `git commit -F` | **拒绝 `-A`/`.`/`*`**；message 必须走文件（本机 `-m "$(heredoc)"` 会炸） |
| 2 push | push 后用 `ls-remote` 比 SHA | 不看 push 的 stdout 判成功 |
| 3 deploy | spawn `deploy.mjs`；前置再探一次远端构建状态 | 工作区不干净时**先说破**它会 exit 2，不替你 stash |
| 4 gates | 只读探针：域名 200 / http→https / www 归一 / api health / `/_/` / 人机验证 400 / 游客 list / 照片直链走 api 域 / 无明文 http 残留 / **Caddyfile 与运行中 Caddy 的时间比对** / **测试凭据是否落进访问日志** / setup 注入行 | 后两条就是 11-16 踩过的两个坑，现在自动发现 |
| 5 report | 汇总 + **固定打印"脚本代不了的五项"** | 绿灯 ≠ 验过了 |

断点按工作目录、主机、文件清单、提交消息路径和写探针选项隔离。失败后用相同参数重跑，脚本核对 HEAD 后续接；完成后删除断点。`--fresh` 清除本次断点，`--from N` 指定起点，`--only N` 独立执行一步。步骤编号为 0–5。推送前须位于 main；两次远端进程检查均须明确返回空闲。
验收会核对 Caddy 配置修改时间和进程启动时间；缺少时间证据按失败处理。该项属于时间比对，配置内容与线上行为仍按功能探针验收。
会写生产的两条 trustedProxy 两源对照默认**不跑**，要 `--with-write-gates` 显式开。

⚠ 三条如实说明：① step 1/2/3 **尚未端到端实跑过**（跑一次就是一次真发版），只验过它们的
拒绝分支与 gates 全链；第一次真实发版请人工盯 step 1–3 的输出。② `package.json` 不在
`.dockerignore` 里，为挂 `npm run release` 改了它 → **下一次发版会重跑 `npm ci` + `next build`**
（本机几分钟，不占服务器）。③ 后端真相面仍归 `npm run verify:m1`，gates 不重复它，避免第二套口径。

### 7.4 双地址语义（最容易搞混的一处）


| 谁访问后端 | 用哪个变量 | 生产值 |
|---|---|---|
| **浏览器**（客户端 JS） | `NEXT_PUBLIC_POCKETBASE_URL`（构建期内联） | `https://api.lemo67.com` |
| **web 容器内 RSC**（服务端组件取数） | `LEMO_PB_SERVER_URL`（运行时） | `http://pocketbase:8090`（容器网络，默认即是） |

只改其一的症状：浏览器直连失败但 SSR 正常（或反过来，SSR 永远回落 mock 首页全是演示数据）。

## 8. 运营手册：/admin 中文后台（日常）+ /_/ 超管后台（低频深度设置）

> 批次7 起，日常运营全部在站内中文后台 **/admin**：入口
> `https://lemo67.com/admin`，用**打了管理员标记（isAdmin）的站内账号**登录
> （配置见 §8.5）。`/_/`（超管，`https://api.lemo67.com/_/`）只保留低频深度设置：
> SMTP 测试、备份、超管改密、删号、手动 verified 兜底（§8.6）。

### 8.1 举报处理（/admin → 举报处理页签）
- 默认「待处理」筛选即工作队列；行内展示中文原因、帖子/评论类型、补充说明、时间；
- [查看现场] 跳被举报内容所在帖；[驳回]=不成立；[处置]=违规成立（内容保留）；
  [删除内容并处置]=删被举报帖/评论并流转已处置（均有二次确认；目标已被作者
  自删 → 自动按「内容已不存在」补记已处置，可自愈）；
- 处置结果举报人在「我的 → 我的举报记录」可见（状态实时同步）。

### 8.2 敏感词维护（/admin → 敏感词页签）
- 增删即时生效（钩子每请求全表读，无缓存、无需重启）；`word` 小写化子串匹配，
  **只加多字词**（单字/常见组合会误伤模型圈正常用语，如"死漆"类）；
- 分类仅归档用，拦截逻辑不分类；重复添加会幂等提示「已在词库中」。

### 8.3 用户管理与封禁（/admin → 用户管理页签）
- 按昵称/handle 模糊搜索 → 每行三个特权开关：**邮箱验证**（verified，用户收不到
  验证邮件时兜底开启）、**官方认证**（official，徽章；仅人工核验过的身份才开）、
  **管理员**（isAdmin，指认/撤销；撤销即时生效——对方在线也立刻失去权限）；
- **封禁**：[封禁] → 选时长（1 天/7 天/30 天/永久）→ 封禁期间无法登录，
  **限时封禁到期自动解封**（authRule 日期比较，无需人工）；[封禁管理] 可立即解封；
- email 仅超管在 `/_/` 可见（面板刻意不展示）；删号（隐私请求）仍走 `/_/` 删 users 行。

### 8.4 内容巡查与公告（/admin → 内容巡查 / 公告页签）
- 巡查：全站帖子/评论按时间倒序真分页浏览，[删除] 任意内容（二次确认；
  不做级联清理，与作者自删同语义）；
- 公告：发布（标题必填 ≤60 字 / 正文纯文本 ≤500 字 / 置顶勾选）→ 首页顶部横幅
  展示**最新一条置顶公告**；用户可关闭（关闭记忆按公告 id，发新公告会重新展示）；
  取消置顶或删除后，用户下次访问首页即下线。

### 8.5 管理员配置与发版后闸门（批次7 新增）
- **首次配置**（顺序固定）：① 操作员用站内账号在前端注册并完成邮箱验证；
  ② 服务器 `.env` 加 `ADMIN_USER_EMAIL=<该邮箱>`（只放 email，操作员密码永不进
  env/仓库）；③ `docker compose up -d pocketbase`（env 变更需 recreate）→ setup
  日志出现 `✓ 运营管理员已标记`。日志为 `⚠️ 未找到` = 先完成①再重跑；
  后续追加管理员可不走 env，由现有管理员在 /admin 用户管理指认（env 只引导第一个）。
- 被标记的账号需**重新登录**，「我的」页才显示入口；/admin 直访始终以服务端
  实时校验为准（撤销权限即时生效）。
- **发版日志判读新增**：迁移 1792614400–03 已应用、serve 启动日志无 guard JSVM
  报错、setup 步骤6 三态日志之一（✓ 已标记 / · 跳过 / ⚠️ 未找到）。
- **提权自检五连**（每次发版涉及 users 规则 / guard / pb_hooks 后必测）：
  ① 普通用户 token PATCH 自己 `{official:true}` → 200 但回读仍 false（guard 回滚）；
  ② 注册 body 自带 `isAdmin/official/verified:true` → 201 且三字段全 false；
  ③ guest 拉 sensitive_words → **200 items=[]**（不是 403——list 拒绝即空集语义）；
  ④ 普通 token 删他人帖 → 404；
  ⑤ 在临时库用站内管理员通过 `POST /api/lemo/set-user-flag` 传入
  `{ id, patch: { isAdmin: true } }`，再用同一接口传 `false` 撤销。目标账号沿用原 token 调
  `GET /api/lemo/self-flags`，应先获得再失去权限，撤销后拉 reports 只剩本人行。
  直接 PATCH users 不会授予管理员权限，不能只看 HTTP 200。见[社区集成测试](../tests/pocketbase/community.integration.mjs)。
- 症状速查：**普通用户挂上「已认证」徽章 = guard 未加载/失效信号**（查 serve 日志，
  `docker compose up -d --force-recreate pocketbase`）；应急可 `/_/` 临时收紧
  users.updateRule 为 `id = @request.auth.id`。

### 8.6 超管与邮件自检（/_/ 深度设置）
- 上线第一件事：Settings → Admin → 改超管邮箱/密码（即便 .env 已设强密码也复核一遍）；
- Settings → Mail：SMTP 注入结果核对 + **Test email** 按钮实发测试信（最快排障入口）；
- Settings → Backups：手动 Create backup / 下载既有备份（自动 cron 已由 setup 注入）；
- 手动置 verified 兜底：users → 该用户 → `verified` 勾选保存（/admin 开关等效，
  后台不可用时用）。

## 9. 阶段2：域名 + ICP 备案 + HTTPS（2026-10-28 已上线）

> 主站和 API 已通过 Caddy 提供 HTTPS，[切换与验收记录](changelog/2026-10.md)见 2026-10-28 条。
> ICP 与公安备案的现行公示入口见[生产运维 §八](OPERATIONS.md)。
> 反代配置在 [proxy/Caddyfile](../proxy/Caddyfile)，编排接线在 `docker-compose.yml` 的 `caddy` 服务。

### 9.1 分流方式 = 子域名（不要改回同域路径分流）

| 站点 | 上游 | 说明 |
|---|---|---|
| `lemo67.com` / `www.lemo67.com` | `web:3000` | www 块 301 归一到主域；主域收下全部路径，含 Next 自己的 `/api/*` |
| `api.lemo67.com` | `pocketbase:8090` | `/api/*`（REST + 文件直链）+ `/_/`（超管后台） |

**为什么不用路径分流**：`/api/*` 归 PocketBase 会把 Next 的 [/api/turnstile/verify](../src/app/api/turnstile/verify/route.ts) 一起吃掉，注册人机验证静默失败（坑档 LESSONS §八「上域名反代三坑」①）。子域被主域备案覆盖，不需要单独备案。

### 9.2 域名切换与验收步骤

1. **DNS**：域名解析控制台加 A 记录 `@`、`www`、`api` → 服务器公网 IP（三条都给同一个 IP）。
   过闸：`nslookup lemo67.com` / `api.lemo67.com` 都返回该 IP。
2. **云防火墙**：阿里云轻量控制台放行 **80 / 443**（22/3000/8090 已有）。
3. **`.env`**（服务器 `/opt/lemo/.env`，只用 nano 编辑，见 §11 相关教训）：
   新增 `COMPOSE_PROFILES=proxy`、`LEMO_DOMAIN`、`LEMO_API_DOMAIN`、`TRUSTED_PROXY_HEADERS=X-Forwarded-For`；
   改 `NEXT_PUBLIC_POCKETBASE_URL=https://api.<域名>`、`APP_URL=https://<域名>`。
   ⚠️ 两个 LEMO_*DOMAIN 缺一 → Caddyfile 展开出空站点地址 → caddy 容器启动即退出。
   ⚠️ 行尾 CRLF / 缺换行会让 PocketBase 报 `missing or invalid email address`（§OPERATIONS）：
   改完 `cat -A .env | grep -E "LEMO_DOMAIN|APP_URL"` 看行尾只应是 `$`。
4. **先验配置再起服务**（Caddyfile 语法错 = 全站 80/443 无响应，不是"某功能坏了"）：
   ```bash
   cd /opt/lemo && docker run --rm --env-file .env \
     -v "$PWD/proxy/Caddyfile:/etc/caddy/Caddyfile:ro" \
     caddy:2 caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
   ```
   用裸 `docker run` 而不是 `docker compose run caddy`：后者在设了 `container_name` 的服务上行为我未实测
   （compose 是否接受 run 与固定容器名共存存疑），而这条命令是**切换当天的闸门**，必须无一失败。
   `--env-file .env` 让 Caddyfile 里的 `{$LEMO_DOMAIN}` / `{$LEMO_API_DOMAIN}` 拿到真实值。
5. **发版**：`npm run deploy -- --host root@<公网IP>`。deploy.mjs v3 从服务器 `.env` 现取
   `NEXT_PUBLIC_*` 三个构建期键本地构镜像外运，`up -d` 自动带上 caddy（同一份 .env 读 profiles）——**脚本零改动**。
   判读日志时多看一眼 `docker compose ps`：caddy 应 Up，且 `compose logs caddy` 里两条域名各自 `serving initial configuration` / 证书签发成功。
6. **上线闸门**（在 1–5 之后，逐条实测不许看过）：
   - `curl -I https://<域名>/` = 200 且 `location` 不是 http；
   - **照片直链**：`curl -s https://<域名>/ | grep -o 'https://api\.[^"]*api/files[^"]*' | head -3` 能取到且 `curl -I` 之 = 200（数据面/消费面分离教义 §八.41，域名换了这里最容易漏验）；
   - **人机验证**：`curl -X POST -H 'Content-Type: application/json' -d '{"token":""}' https://<域名>/api/turnstile/verify` → 400 = 走的是 Next（反代分流正确）且 Turnstile 已启用；若是 PB 的报错形状 = 分流写错了；
   - **CF 控制台把 Turnstile Widget 的域名白名单加上** `lemo67.com` + `www.lemo67.com`（Site Key 不变，不用重构镜像；不加 = 注册全挂，症状与"容器到不了 CF"同形，靠 CF error-codes 区分）；
   - 游客 `GET https://api.<域名>/api/collections/posts/records?perPage=1` = 200（跨源可达 + 规则能正常求值）；
   - **realtime（SSE 经反代）**：两个浏览器同开一帖，A 发评论 → B **即刻** append；再在 /admin 封 A → A 即刻被踢。
     PB 的 `/api/realtime` 是 SSE，反代把它缓冲住的症状是**广播永不达且零报错**，只能这样正向验，
     看 HTTP 状态码一律验不到（这也是 Caddyfile 里刻意不写 `encode` 的原因）；
   - **真实 IP**：两个不同出口各刷同一帖一次，浏览量应 +2（折叠成一个 IP 则 = `TRUSTED_PROXY_HEADERS` 没生效，查 setup 日志的 `✓ 设置注入…trustedProxy=` 字段）；
   - 验证邮件实发一封，链接域名应是 `https://<域名>/verify?token=…`（`APP_URL` 生效）。

### 9.3 公网端口与备案公示

- ✅ **公网直连已收口**：`docker-compose.yml` 两处 `ports:` 前缀加了 `${HOST_BIND:-127.0.0.1}`
  → 默认只绑回环，公网 `:3000`/`:8090` 一律拒绝；容器间走 docker 网络，**caddy 不受影响**，
  本机 `localhost:3000`/`localhost:8090` 也不受影响（开发形态不变）。
  动机不只是收窄暴露面——**开着 8090 直连 = 访客可绕过反代自填 `X-Forwarded-For` 伪造浏览去重键**（§9.2 第 3 步刚开了头信任，这条是它的对账）。
  需要局域网可达（§八.41 复现生产破图的配方）时临时 `HOST_BIND=0.0.0.0`，**别写进生产 .env**。
  云控制台那两条 3000/8090 入方向规则建议一并删掉做纵深防御——代码层已经自己站得住，
  防火墙那层是"就算哪天忘了 `HOST_BIND` 也进不来"的第二道。
  `docker compose down -v` 纪律照旧（§4）。
- **`/_/` 后台现在只在 `https://api.<域名>/_/`**：仍是公网可达的登录页，强密码底线不变；
  想再收紧就在 Caddyfile 的 api 块加 `@admin path /_/*` + `remote_ip` 白名单。
- **合规两件**：ICP 号签发后 30 天内做**公安备案**（beian.mps.gov.cn），并在站内页脚同时挂 ICP 备案号与公安备案号（都链到官方查询页）。
  - **2026-12-01 已落地**：`src/components/ui/SiteFooter.tsx` 由 `MainShell` 挂在所有非全屏页末尾（全屏页=3D 工作台/发布/帖子详情/私信会话，不渲染）；`© 2026 乐模 LEMO` + ICP + 公安三行。号码与链接集中在 `src/lib/config.ts` 的 `filingConfig`，换主体或换域名只改这一处。
  - **2026-12-02 移动端改挂「帮助与反馈」**：`< 960px` 不渲染页脚（`.lm-footer` 媒体查询隐藏），备案公示移到 `/help`「备案信息」一节（`FilingLinks` 组件，与页脚共用同一份号码）——用户令「公安信息在移动端集成进帮助与反馈，现在太影响观感」。合规仍成立：移动端两步内可达（我 → 帮助与反馈），桌面端 ≥960px 页脚常驻。
  - 现用号码：`黑ICP备2026013430号-1`（链 `beian.miit.gov.cn`）、`黑公网安备23018402000220号`（链 `beian.mps.gov.cn/#/query/webSearch?code=23018402000220`）。**公安号的数字必须与 `code` 参数一致**，否则官方查询页查不到本站。
  - **公安号前必须带官方图标**（办事指南硬要求）：图标取自备案平台「下载中心 → 备案编号图标」（20×20 PNG），已落库 `public/beian/gongan.png` 并随镜像分发，**不热链 `beian.mps.gov.cn`**——官方域名改版/证书异常不该让页脚变破图。换主体时如平台图标有更新，重新下载覆盖同名文件即可，代码无需改。
  - 可读性：说明文字 `#666`（5.2:1）、号码 `#333`（11.5:1）且常态下划线，过 WCAG AA 4.5:1（评审 P2 从 2.61:1 修回）；页脚与 `/help` 两处都适用。
  - 个人主体 + UGC 交互类目的驳回风险已在旧预告记录，规模上来前评估企业主体。


## 10. 隐私与数据说明（上线前建议）

- 用户数据全量存于**你自己的服务器** `pb_data` 卷：SQLite（账号/帖子/评论/举报等）
  + `storage/`（上传的照片原件）；无任何第三方托管；
- 收集范围：邮箱、密码（PB 加密存储）、句柄/昵称/简介、上传照片、行为数据
  （点赞/收藏/关注/浏览计数/举报记录）；
- 建议：站内加一页《隐私说明》并在注册页链接（内测规模小，但 UGC 站点收集邮箱
  即触发个保法告知义务）；删号请求 = `/_/` 后台删 users 行 + 其名下内容处置。

## 11. 发版演练与回滚预案（2026-10-20 记录，项目初期暂不启用）

> 背景矛盾：单机 compose 无预发环境——「不上线难发现生产形状问题，上线又有
> 秒级中断」。业界完整解法 = staging + 蓝绿/金丝雀 + feature flag + expand/
> contract 迁移 + 备份回滚。LEMO 已具备其中大半（docker:up 即生产同形环境、
> 迁移全带 down 且失败整批回滚、PB 原生自动备份、上线后闸门成文 §7.3/§8.5），
> 真正差距仅两条：**未用生产数据副本演练过迁移**、**recreate 瞬间秒级中断**。
> 内测规模下此代价可接受，故本节仅备案，待用户规模增长或批次D Caddy 落地后启用。

### 11.1 轻量演练流程（大迁移/大钩子改动的发版前，本机执行）

1. 生产 `/_/` → Settings → Backups 手动 Create backup 并下载 zip；
2. 恢复进本地 pb_data 卷（或用 `docker compose exec pocketbase tar czf - /pb/pb_data` 整卷拉取）；
3. `npm run docker:up` 用**生产真实数据**跑新迁移——验证回填分支（本地种子库太干净，
   走不到回填逻辑，如批次9 迁移 B 的 repliesCount/lastReplyTime 回填）+ 钩子无 JSVM 报错；
4. 对容器构建（standalone 产物，非 dev 模式）抽查关键页面；
5. 演练完毕丢弃本地数据卷，勿把生产数据留在开发机（隐私）。

### 11.2 正式发版窗口纪律

- 发版前 `/_/` 手动备份一份（不依赖凌晨 03:17 cron 那份）；
- 选低峰窗口执行 `npm run deploy`——`compose up -d --build` **构建期间旧容器仍在服务**，
  真实停服仅 recreate 的几十秒；
- 日志判读三件套（§八.29）+ §7.3 四项闸门 + 动过 pb_hooks 补跑 §8.5 提权五连；
- 回滚预案写死再动手：钩子/前端 = 单文件 git revert + 重部署；schema = down 迁移；
  极端情况 = 恢复发版前手动备份。

### 11.3 演进路线（批次D Caddy 落地后）

- 同机第二套 compose（不同端口 + 独立卷）当**常驻 staging**；
- Caddy 反代切流实现**准蓝绿**（新旧 web 并存，健康检查通过才切）；
- 功能开关先例已铺（批次11 `serverPagedForum` 一键回旧路径）——高风险 UI 改造沿用；
- 现阶段不过度建设：内测期沿用 §7.3 流程 + 本节纪律即可。

## 改件安全更新（待发布）

1. 发版前备份 PocketBase 数据，并在 OSS 控制台确认私有改件桶允许站点来源的 POST 表单上传。保留工作进程的内网读写和原有播放 CDN 配置。真实 OSS 用测试作品验证上传、播放、超额拒绝及放弃投稿后的清理。
2. 成套发布 web、PocketBase、worker。Compose 使用独立 worker_auth 卷保存服务密码；setup 初始化 processing_workers 身份，加工容器只读该卷。恢复数据库及凭据卷后用当前 setup 协调账号密码。检查 worker 启动日志与队列健康。
3. TURNSTILE_SECRET 由 Compose 同时传给 PocketBase 和 web。已启用验证时，注册会从 PB 调用内部 web 验证端点，验收包括真实注册、缺失验证码被拒和验证服务故障时不建号。旧页面在切换后重新加载。
4. 新上传先按声明大小预留，再由 OSS 强制同等字节数。票据 15 分钟有效、作品绑定窗口 1 小时，未绑定超过 24 小时进入日常回收。旧孤儿任务自迁移日获得新的 30 天保留期。旧版 worker 的清理语义不同，回滚时先停加工与清理，按备份和匹配的版本恢复。

## 网络日志留存与反代安全复核

按[《网络安全法》第二十三条](https://sdca.miit.gov.cn/zwgk/fgbz/art/2026/art_4815dd4ec11d454783b83a91502a3cc7.html)的网络日志不少于六个月要求，项目取 200 天作为技术下限。配置生效不代表历史覆盖已经达标。以实际最早记录、每日连续性、可检索性和恢复结果为准。

### 未来获准发版时

1. 限定运维访问。仅允许受控管理员接触含 IP、账号标识和 URL 的日志。先确认 PB 数据盘及 caddy_logs 卷均持久化。备份现有配置、PB 数据与辅助库、反代日志卷，使用受限加密存储并在隔离环境验证可读。不能假定业务备份覆盖辅助库或独立卷。不要把原始日志传到代码仓库、聊天、CI 或公开存储。
2. 根据近 7/30 日较高的每日平均增量分别估算 200 天用量，另计业务增长、数据库维护空间、备份与至少 30% 安全余量。同一磁盘需合计，空间不足先扩容。不要以减小保留窗口处理磁盘告警。
3. 生产必须启用 LEMO_SECURITY_STRICT=1，反代后核对 TRUSTED_PROXY_HEADERS=X-Forwarded-For 和 PB 端口仅回环开放。LOGS_MAX_DAYS 可设 200。旧值 180、0、空值均提升为 200，已有更长值保留。非法值或日志设置回读异常会阻止严格模式就绪。非严格开发环境留空仍跳过。PB 持久化普通请求、来源 IP、认证身份。反代主站及 API 分文件，每约 50 MB 轮转，按轮转时间保留 200 天。份数设为 32 位正整数上限，避免原有 20 份先触发清理。切勿改成 0，旧版会回退到 10。低流量下活动文件可能跨越窗口，按月复核过期数据及合法保全需求。
4. 使用仓库部署流程。首次切换挂载方式需重建 Caddy 容器并保留原卷，单独 restart 不能迁移挂载。后续配置变更需要重启使日志 writer 生效，可能短暂断连。部署脚本先校验、再检查启动摘要和实际日志配置。手动 reload 不会更新启动摘要。检查 docker compose ps 与 docker compose exec -T caddy sh /etc/caddy/check.sh，确认两站服务、安全头、内部短信路由拒绝及管理白名单仍有效。用非敏感随机标记核对两站新记录确实写入，验证模拟凭据不落盘。禁止用真实令牌做探针。
5. 失败时停止后续步骤。保留数据卷和故障时间段记录，修复挂载、容量或配置后复验。回退业务镜像时保留 200 天及以上的设置和过滤规则，旧版 setup 会重新写入旧环境值，须先校正。禁止 down -v 或用旧快照覆盖现有日志。

### 一人运营巡检

- 每分钟 Docker 检查 Caddy 启动摘要、两站 writer、敏感头删除和卷余量。使用率达到 85% 或剩余不足 2 GiB 触发失败。连续两次失败标记 unhealthy，不会自动扩容或发消息。可按[磁盘告警步骤](community-services.md#数据库和访问日志磁盘告警)监控 PB 和访问日志卷，上线前接通通知，另行监控写入错误和两站断流。容量告警应优先扩容，保全现场，确认写入恢复并登记缺口。
- 每天登记各来源最早/最新时间、每日条数、异常空档、增量和剩余空间。统计 PB 辅助库及主站/API 的活动和压缩轮转文件，只记录汇总。每天把已关闭分卷及一致性数据库快照加密备份到独立受限存储，保存校验摘要。每月隔离恢复抽检一次，核对日期连续性、可读性和脱敏。到期按必要性处置备份，依法保全的单列。既有空档据实登记，不补造日志。
- 本改动没有自动外传日志、变更云资源或升级 Caddy 镜像。公网旧版镜像、含查询参数的 URL、日志防篡改和异地灾备仍须单独复核。请勿把密码或令牌放在请求 URL 内。

### 独立日志归档

[日志归档、验签与恢复](LOG-VAULT.md)提供仅使用合成数据的演练和默认关闭的异地外运命令。现有 backup 服务继续按原策略复制业务备份。新命令不修改其授权或留存规则。未完成独立目的端锁定、离线恢复密钥托管及费用审批前，不开启外运。
