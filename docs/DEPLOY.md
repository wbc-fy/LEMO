# LEMO 部署手册（本地生产化 批次5⑦ + 公网内测 批次6④）

> 目标形态：**一台机器（或 VPS）上 `docker compose up --build` 一条命令拉起全站**。
> 本文档覆盖：编排结构、环境变量、数据持久化、常见陷阱（尤其 `NEXT_PUBLIC_*`
> 构建期内联）、非 Docker 的裸机替代方案；
> 批次6④ 新增：**§7 公网内测部署**（国内轻量服务器 IP:端口直连）、
> **§8 /_/ 后台运营手册**（举报处理/敏感词/手动验证/官方认证）、
> **§9 阶段2 域名+备案+HTTPS 预告**、**§10 隐私与数据说明**。

## 1. 编排结构

```
docker-compose.yml
├── pocketbase   后端单二进制（backend/Dockerfile）
│     entrypoint：superuser upsert → serve（自动应用 pb_migrations + 加载 pb_hooks）
│                 → 健康等待 → node setup.mjs（演示账号 + 种子归属收敛）→ 常驻
│     端口 8090：REST API + 管理后台（http://localhost:8090/_/）
│     数据卷 pb_data → /pb/pb_data（迁移记录/业务数据/上传的图片文件全在这）
└── web          Next.js standalone（根 Dockerfile，三段式 deps→build→runner）
      node server.js，端口 3000，depends_on pocketbase healthy
      非 root 运行（nextjs:1001）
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
- **异机备份（选配，强烈建议生产开启）**：备份落在数据卷内 = 与数据同生共死，
  磁盘级故障一起丢。宿主机 cron 每日拉出：
  `docker run --rm -v lemo_pb_data:/data -v /opt/backups:/out alpine tar czf /out/pb_data_$(date +%F).tgz -C /data .`
  （卷名前缀 = compose 项目名，`docker volume ls` 确认；再配 scp/对象存储外传）；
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
| 未验证用户登录报 403 | **预期行为**（批次6① authRule="verified = true"）：点邮件链接完成验证；没收到邮件走登录页「重发验证邮件」；兜底 = 超管 `/_/` 手动勾 verified（§8.3） |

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

本机 push → `npm run deploy -- --host root@<公网IP>`。脚本会自动 tail 两服务日志；
**人工判读**（LESSONS §八.14：exit 0 ≠ 成功）：pocketbase 段有 `Server started at`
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

## 8. /_/ 管理后台运营手册（批次6）

入口 `http://<公网IP>:8090/_/`，超管账号 = `.env` 的 SUPERUSER_EMAIL/PASSWORD。

### 8.1 举报处理（reports 集合）
1. Collections → reports → 按 `status=pending` 筛选；
2. 按 `targetKind/targetId` 定位内容：post → posts 集合搜 `legacyId=targetId`；
   comment → comments 集合搜 `legacyId=targetId`；`postId` 列可直接拼出现场
   `http://<公网IP>:3000/posts/<postId>`；
3. 核实：违规 → 删除对应帖/评（必要时 users 禁用），`status` 改 `resolved`；
   不成立 → 改 `rejected`。用户在「我的 → 我的举报记录」能看到状态流转。

### 8.2 敏感词维护（sensitive_words 集合）
- 增删词条即时生效（钩子每请求全表读，无缓存）；`word` 小写化子串匹配，
  **只加多字词**（单字/常见组合会误伤模型圈正常用语，如"死漆"类）；
- `category` 仅归档用（porn/abuse/ad/fraud/political/other），拦截逻辑不分类。

### 8.3 用户验证与认证（users 集合）
- **手动置 verified**：用户收不到验证邮件时（本机开发无 SMTP 是常态），
  users → 该用户 → `verified` 勾选保存，即可登录；
- **官方认证徽章**：`official` 勾选（批次6① 与邮箱验证解耦——verified 人人有，
  official 才是徽章）；仅人工核验过的身份才勾；
- 封禁用户：users → 该用户 → 右上角 Ban。

### 8.4 超管与邮件自检
- 上线第一件事：Settings → Admin → 改超管邮箱/密码（即便 .env 已设强密码也复核一遍）；
- Settings → Mail：SMTP 注入结果核对 + **Test email** 按钮实发测试信（最快排障入口）；
- Settings → Backups：手动 Create backup / 下载既有备份（自动 cron 已由 setup 注入）。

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
