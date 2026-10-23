# LEMO 部署手册（本地生产化 批次5⑦ + 公网内测 批次6④）

> 目标形态：**一台机器（或 VPS）上 `docker compose up --build` 一条命令拉起全站**。
> 本文档覆盖：编排结构、环境变量、数据持久化、常见陷阱（尤其 `NEXT_PUBLIC_*`
> 构建期内联）、非 Docker 的裸机替代方案；
> 批次6④ 新增：**§7 公网内测部署**（国内轻量服务器 IP:端口直连）、
> **§8 /_/ 后台运营手册**（举报处理/敏感词/手动验证/官方认证）、
> **§9 阶段2 域名+备案+HTTPS 预告**、**§10 隐私与数据说明**。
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
└── backup       rclone sidecar（P0-1，官方镜像不构建）
      只读挂 pb_data → /pb/pb_data:ro，depends_on pocketbase healthy
      启动等 1800s → 每 BACKUP_SYNC_INTERVAL 秒 copy 备份+图片到 OSS（R2 选配双写）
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
| `NEXT_PUBLIC_POCKETBASE_URL` | web（**构建期**） | `http://localhost:8090` | 浏览器可达的 PB 地址；生产 = `http://<公网IP>:8090` |
| `NEXT_PUBLIC_LEMO_BACKEND` | web（**构建期**） | `auto` | `auto` 探测健康走远程，不可达回落 mock；`pocketbase` 强制远程；`mock` 纯前端 |
| `LEMO_PB_SERVER_URL` | web（**运行时**，批次6①） | `http://pocketbase:8090` | RSC 服务端组件访问 PB 的容器内网地址——SSR 数据不依赖构建期值 |
| `PB_PORT` / `WEB_PORT` | compose（批次6④） | `8090` / `3000` | 宿主机映射端口；改动同步防火墙放行 |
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

- PocketBase 走反代（nginx/caddy/traefik）时须转发真实客户端 IP，并在
  PB 设置里开启 trustedProxy（否则匿名浏览计数的 `e.realIP()` 全部折叠成
  反代地址，同日只计一次——批次5⑥ 的去重键语义）；
- 全站上 HTTPS 后 `NEXT_PUBLIC_POCKETBASE_URL` 同步换 `https://`，重建 web；
- PB 管理后台 `/_/` 建议用反代做 IP 白名单或 basic auth 加锁。

## 4. 数据持久化与备份

- 一切状态在命名卷 `pb_data`：SQLite 库（业务数据+迁移记录）+ `storage/`
  （上传的藏品/帖子照片）+ `backups/`（原生自动备份落点）；
- **自动备份（批次6① 已默认开启）**：setup.mjs 步骤5 注入 `backups.cron="17 3 * * *"`
  （每天 03:17）+ `cronMaxKeep=7`（滚动保留 7 份），PB 原生能力零钩子代码；
  `/_/` 后台 → Settings → Backups 可立即手动触发/下载；
- **异地备份（P0-1 已内置，2026-10-22 上线）**：`backup` 服务（`rclone/rclone:latest`，
  只读挂 `pb_data` 卷）每 `BACKUP_SYNC_INTERVAL` 秒把 `backups/*.zip` 与 `storage/`
  增量推到对象存储；`OSS_*` 四个变量配好即推阿里云 OSS，`R2_BUCKET` 非空则再双写一份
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
| 未验证用户登录报 403 | **预期行为**（批次6① authRule="verified = true"）：点邮件链接完成验证；没收到邮件走登录页「重发验证邮件」；兜底 = /admin 用户管理开「邮箱验证」开关（§8.3）或超管 `/_/` 勾 verified（§8.6） |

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

**上线必测闸门**（2026-10-19 首部署定型，坑源详见 LESSONS §八.22–25）：
1. 本机（非服务器）`curl http://<公网IP>:8090/api/health` = 200；
2. **超管外部登录** = 200（内部 127.0.0.1 通≠外部通，§八.25；不一致 → 文件级 PATCH 重置纯字母数字密码 + 同步 .env）；
3. SMTP 闭环：文件级 `--data-binary @utf8.json` 注册测试号（中文名可测，§八.24）→ `request-verification` 2xx（授权码真实有效）→ 未验证登录 403 → 超管删测试记录；
4. 浏览器抽查首页/登录页：localStorage 空（demo 未自动登录）、登录页无演示按钮/明文凭据、应用 console 0 error（浏览器扩展噪声除外）。

### 7.4 双地址语义（最容易搞混的一处）

| 谁访问后端 | 用哪个变量 | 生产值 |
|---|---|---|
| **浏览器**（客户端 JS） | `NEXT_PUBLIC_POCKETBASE_URL`（构建期内联） | `http://<公网IP>:8090` |
| **web 容器内 RSC**（服务端组件取数） | `LEMO_PB_SERVER_URL`（运行时） | `http://pocketbase:8090`（容器网络，默认即是） |

只改其一的症状：浏览器直连失败但 SSR 正常（或反过来，SSR 永远回落 mock 首页全是演示数据）。

## 8. 运营手册：/admin 中文后台（日常）+ /_/ 超管后台（低频深度设置）

> 批次7 起，日常运营全部在站内中文后台 **/admin**：入口
> `http://<公网IP>:3000/admin`，用**打了管理员标记（isAdmin）的站内账号**登录
> （配置见 §8.5）。`/_/`（超管，`http://<公网IP>:8090/_/`）只保留低频深度设置：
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
  ④ 普通 token 删他人帖 → 404；⑤ admin PATCH 他人 isAdmin 生效，撤销后其旧 token
  立刻降级（拉 reports 只剩本人行）。
- 症状速查：**普通用户挂上「已认证」徽章 = guard 未加载/失效信号**（查 serve 日志，
  `docker compose up -d --force-recreate pocketbase`）；应急可 `/_/` 临时收紧
  users.updateRule 为 `id = @request.auth.id`。

### 8.6 超管与邮件自检（/_/ 深度设置）
- 上线第一件事：Settings → Admin → 改超管邮箱/密码（即便 .env 已设强密码也复核一遍）；
- Settings → Mail：SMTP 注入结果核对 + **Test email** 按钮实发测试信（最快排障入口）；
- Settings → Backups：手动 Create backup / 下载既有备份（自动 cron 已由 setup 注入）；
- 手动置 verified 兜底：users → 该用户 → `verified` 勾选保存（/admin 开关等效，
  后台不可用时用）。

## 9. 阶段2：域名 + ICP 备案 + HTTPS（预告，未实施）

- 备案期间站点可继续 IP 直连内测；备案下来后：域名 A 记录 → 服务器，
  前置 Caddy（`handle /api/* → pocketbase:8090`、`/_/* → pocketbase:8090`、
  其余 → web:3000，单端口 443 自动 HTTPS）；
- 上反代后**必须**配 PB `settings.trustedProxy`（否则匿名浏览计数全员折叠成反代 IP，
  §3 已有说明）；`NEXT_PUBLIC_POCKETBASE_URL`/`APP_URL` 换 `https://域名` 并重建 web；
- ⚠️ UGC 社区（发帖/评论/关注）属交互类目，个人备案有被驳回风险——圈内自测阶段
  控制规模，正式运营前评估企业主体备案。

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
