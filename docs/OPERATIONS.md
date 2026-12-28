# LEMO 生产运维注意文档（速查）

> 上线验收清单与故障恢复手册见 [RELEASE-CHECKLIST.md](RELEASE-CHECKLIST.md)（区分自动验证 / 人工验证 / 未覆盖）。

> 2026-10-19 生产首部署后定稿。本文是**运营者视角的注意事项汇总**——把
> DEPLOY.md（部署手册）、LESSONS.md §八（坑记录）、CLAUDE.md（开发红线）里
> 与"线上站点日常运转"相关的要点收拢成一页速查。细节与操作命令以
> **DEPLOY.md 对应章节为准**，本文只讲"注意什么、为什么、去哪查"。
>
> 生产运行在阿里云轻量服务器。Caddy 为主站和 PocketBase API 提供 HTTPS，
> Docker Compose 运行 web、PocketBase、改件加工 worker 和备份服务。代码在 `/opt/lemo`，
> PocketBase 数据在命名卷 `pb_data`。域名与反代验收见[部署手册 §9](DEPLOY.md)。

## 一、资产与凭据（先看这里）

| 资产 | 位置 | 注意 |
|---|---|---|
| 前端 | `https://lemo67.com`（`http://<公网IP>:3000` 已收口，只绑 127.0.0.1） | 浏览器侧后端地址是**构建期内联**的，改地址必须重建 web（§三.2） |
| API + 管理后台 | `https://api.lemo67.com/api/` · `/_/`（`<公网IP>:8090` 已收口） | 后台仍经 caddy 暴露公网，密码必须强（§五） |
| 超管账号密码 | 服务器 `/opt/lemo/.env` 的 `SUPERUSER_EMAIL/PASSWORD` | **唯一真相源是 .env**，见下方头号红线 |
| 运营管理员邮箱 | 同上 `.env` 的 `ADMIN_USER_EMAIL`（批次7） | 只放 email 不放密码；setup 据此给该站内账号打 isAdmin 标记，日常运营走 `https://lemo67.com/admin` 中文后台（DEPLOY §8.5） |
| QQ SMTP 授权码 | 同上 `.env` 的 `SMTP_PASSWORD` | 是授权码不是 QQ 密码；**永不进仓库** |
| 主站业务库与 PB 文件 | docker 卷 `pb_data`（SQLite + 上传照片 + 自动备份） | `down -v` 会连锅端，见 §四 |
| 卷外资产 | 私有改件、厂商图库、采价账本、模型发布快照等 | 分别核对保管位置与恢复证据，见[数据地图](DATA-MAP.md) |

> **仓库纪律**：`.env*`（除两个 example 模板）已 gitignore；任何真实密码、
> 授权码、公网凭据**一律不写进仓库任何文件**（包括本文）。本文出现
> `<公网IP>` 占位而不写死 IP，同一道理——敏感值只活在服务器 .env 里。

## 二、头号红线：超管改密必须双写

**症状**：在 `/_/` 后台改了超管密码，容器一重启（发版/重启服务器）密码又变回旧的，
后台登不上，像"密码被改回去了"。

**原因**：`backend/entrypoint.sh` 每次容器启动都按 `.env` 的
`SUPERUSER_EMAIL/PASSWORD` 执行 `superuser upsert`（幂等引导设计）——
.env 是事实上的密码真相源。

**正确姿势**（改密 = 两步，缺一不可）：
1. `/_/` → Settings → Admin 改密（或直接改 .env 后重启容器）；
2. 同步服务器 `/opt/lemo/.env` 的 `SUPERUSER_PASSWORD=` 为新值。

**连带注意**（LESSONS §八.25 实战教训）：
- 新密码**建议纯字母数字**：含 `!` 等符号经 shell/HTTP 多层转义极易被悄悄改写；
- 改完必须从**外部**（自己电脑，不是服务器上）登录一次 `/_/` 验证——
  内部 127.0.0.1 通 ≠ 外部通，这是上线必测闸门之一；
- 万一出现"内通外不通"的诡异 400：文件级 PATCH 重置为纯字母数字密码收口，
  别在命令行里嵌套引号硬刚（§八.24/§八.25 两个坑叠加过）。

## 三、日常发版（每次上线新代码）

标准流程只有一条：本机 push → `npm run deploy -- --host root@<公网IP>`。
但有三件事必须人工做：

1. **判读日志，别信 exit 0**（LESSONS §八.14）：deploy 脚本会自动 tail 两服务日志，
   人工确认三段标志——pocketbase 段 `Server started at` + setup 的
   `✓ 14 个业务集合齐备`/`✓ 设置注入`；web 段 `Ready in`。任一缺失 = 发版失败，排查。
2. **记住双地址语义**（DEPLOY.md §7.4）：浏览器走 `NEXT_PUBLIC_POCKETBASE_URL`
   （构建期内联进 JS），RSC 走 `LEMO_PB_SERVER_URL`（运行时容器内网）。
   改 IP/端口/域名 → 必须改 .env 并**重建 web 镜像**，只重启容器无效。
   症状区分：SSR 正常但浏览器直连失败 = 前者错；首页永远全是演示数据 = 后者错。
3. **过上线必测闸门 4 条**（DEPLOY.md §7.3，2026-10-19 首部署定型）：
   ① 本机 curl `https://api.<域名>/api/health` = 200（收口后公网 `:8090` 已拒，服务器上自检用 `127.0.0.1:8090`）；
   ② 超管**外部**登录 200；
   ③ 账号/邮件闭环（文件级注册测试号 → 注册 200 且可直接登录（推广期已暂停邮箱验证）→ 配置 SMTP 时密码找回发信 2xx → 删测试号）；
   ④ 浏览器抽查（localStorage 空 = demo 未自动登录、登录页无明文凭据、console 0 error）。
   闸门③的 curl 中文 body **必须走 `--data-binary @UTF-8文件`**，内联中文会被
   Windows GBK argv 损坏成 PB 静默 400 零日志（§八.24）。
   **批次7 起追加**：发版涉及 users 规则 / guard.pb.js / pb_hooks 时，必过
   **提权自检五连**（DEPLOY §8.5）+ /admin 六页签冒烟；日志判读多一眼——
   serve 启动无 guard JSVM 报错、setup 步骤6 打出三态之一（✓ 已标记/· 跳过/⚠️ 未找到）。

**长构建注意**（§八.23）：镜像构建含 GitHub 下载，服务器上可能跑几分钟。
ssh 里直接前台跑会随本地断线而死——用 nohup 子 shell 脱管写日志文件，
短连接轮询 tail。PB 二进制下载已走 `ARG PB_MIRROR`（默认 gh-proxy.com）+3 次
重试（§八.22）；若镜像站也失效，可换 `--build-arg PB_MIRROR=<其他前缀>`。

### 设计师认证和荣誉

将 PocketBase 服务的 `ADMIN_USER_ID` 绑定到主管理员的 users.id，部署 `1799970000_designer_honors.js` 与 `honors.pb.js` 后重建 PocketBase 服务。该账号须有运营管理员权限且未封禁。只配置邮箱时不会开放颁发权限。

在后台用户管理中点「荣誉与认证」，颁发「认证设计师」后，打开作品核对详情，逐件点「收录」。撤销认证会同时移出该作者的所有认证作品，仍保留独立荣誉。修改作品内容、关联机体或下架后需重新收录。颁发、撤销及系统自动移出的记录保存在私有集合 `designer_grants` 中。

## 四、数据与备份（唯一不可再生的东西）

- 主站卷 `pb_data` 包括 SQLite（账号、帖子、评论、举报等）、`storage/`（PB 上传照片原件）
  和 `backups/`（自动备份落点）。**`docker compose down -v` 会删除项目卷及其中的数据**，
  日常起停用 `docker:down`（不带 -v），永远别顺手加 -v。
- 自动备份已开（setup.mjs 注入 cron `6 19 * * *`，PB 容器 UTC = 北京次日 03:06，滚动保留 7 份），
  `/_/` → Settings → Backups 可手动触发/下载。
- **异地备份已启用（rclone sidecar，2026-10-22 P0-1）**：`backup` 容器每日在 **03:00–05:59（北京）** 把
  `backups/*.zip` 增量推到阿里云 OSS（bucket `lemo-backup-hb2`，华北2 内网 endpoint
  零流量费）+ `storage/` 图片同步。生命周期规则：`db/` 30 天滚动删除、`storage/`
  图片本体永久保留（历史版本 30 天清理）。RAM 子账号 `lemo1` 绑最小权限策略
  `lemo-backup-rw`（仅读写该 bucket）。环境变量见 `.env.production.example` 异地备份段。
- **R-19 备份权限 P0 核查（2026-12-07 安全整改）**：每次生产部署前确认
  ① bucket 为 **private**、无公共读/公共写；② 开启 SSE-KMS 或 SSE-OSS；
  ③ RAM 用户只绑该 bucket、无 `oss:*`；④ 轮换 AK/SK 后更新 `.env`。
  核查完成后才在 `.env` 写 `LEMO_BACKUP_ACL_VERIFIED=1`；`npm run preflight -- --prod`
  与 `deploy.mjs` 服务器端体检都会在缺失时 FAIL（不允许“未核查”当“已私有”）。
  同时确认 `/_/` 的 `LEMO_ADMIN_ALLOW_IPS` 只列运维出口 IP（默认回环需 SSH 隧道）。
  MFA、历史超管口令轮换、OSS ACL/SSE、cast 账号处置等**人工验收项**见
  [SECURITY-MANUAL-ACCEPTANCE.md](SECURITY-MANUAL-ACCEPTANCE.md)；代码/CI 通过不等于这些项已关闭。
  本地/预发可用 `npm run verify:security-docker` 在临时 Docker 网络复验限流与 `/_/` 访问控制。
- **第二介质冷备（Cloudflare R2，待开通）**：OSS bucket 与服务器同在阿里云同一账号，
  账号出事/欠费冻结会一起丢，3-2-1 要求另一厂商一份。开启方式 = CF Dashboard → R2 建
  bucket → 签 API Token（权限 Template=Include，只勾该 bucket 读写）→ `.env` 填
  `R2_BUCKET / R2_BACKUP_AK / R2_BACKUP_SK / R2_BACKUP_ENDPOINT` 四行 →
  `docker compose up -d backup`。**`R2_BUCKET` 留空即整段跳过**，不填不影响现有 OSS 链路。
  R2 出口流量免费、10GB 内不收费，就是"另一栋楼里的副本"。
- **验证备份在跑**：`docker compose logs backup` 看最近一次 `BACKUP_OK` 日志（开了 R2 会多一段
  `Syncing cold backups to R2...`）。**V3.1.1 起同步失败不再打印 `Done`**：任一条 `rclone copy`
  非零退出即打印 `BACKUP_FAILED` 并 `exit 1`，由 `restart: unless-stopped` 重试（日志里能直接看到
  失败原因）。最近一次成功时间落在卷 `backup_state` 的 `/state/last-success`：
  `docker compose exec backup cat /state/last-success`。阿里云 OSS 控制台 → `lemo-backup-hb2` →
  `db/` 前缀下应有当日 zip。
- **恢复演练（月度必做）**：
  1. 本地 `docker run -d --name pb-restore -v ./test_pb_data:/pb/pb_data pocketbase/pocketbase serve`
  2. `rclone copy oss:lemo-backup-hb2/db/<最新>.zip ./test_pb_data/backups/`（R2 已开通时把
     remote 换成 `r2:lemo-backup-cold/db/` 再演一次——**两个介质各自单独演练过才算备份存在**）
  3. 进 PB 容器 `unzip backups/<最新>.zip -d /pb/pb_data/`（或 `/_/` → Backups → Restore）
  4. 浏览器验证：登录 ✓ 帖子列表 ✓ 图片显示 ✓ admin 后台 ✓
  5. 清理：`docker rm -f pb-restore && rm -rf test_pb_data`
- 删号请求 = `/_/` 删 users 行 + 其名下内容处置（DEPLOY.md §10 隐私说明）。

## 五、安全面（阶段1 IP 直连的暴露面意识）

- **8090/3000 已收口为仅回环**（2026-10-28，DEPLOY §9.3）：compose 两处 `ports:` 前缀
  `${HOST_BIND:-127.0.0.1}`，公网直连一律拒绝，入口只剩 caddy 的 80/443。API 规则已收紧
  （用户只能改自己、举报仅本人可见、敏感词/设置仅超管），但 `/_/` 登录页经
  `https://api.<域名>/_/` 仍公网可达——**强密码是底线**；要再收紧就在 Caddyfile 的 api 块加
  `@admin path /_/*` + `remote_ip` 白名单。
  ⚠️ **别把 `HOST_BIND=0.0.0.0` 写进生产 `.env`**：PB 已信任 `X-Forwarded-For`，
  8090 一旦公网可达，访客绕过反代自填该头就能伪造匿名浏览的去重键。
- **Turnstile 人机验证（P0-2，2026-10-22；2026-10-24 收窄）**：**只挂注册一处**——登录与
  发帖的闸门已于 2026-10-24 摘掉（控件与 `/verify` 调用一并删除，判定逻辑与路由原样留着），
  注册提交前必过 `/api/turnstile/verify`。**闸门判定权在服务端**——前端无条件发一次校验，
  路由按 `TURNSTILE_SECRET` 决定：空值或仍是 `<…>` 占位符 = 降级放行（本地开发用），
  已填真 secret = 无 token 直接 400 拒绝。
  - 一眼判断生产上到底有没有生效（不会泄露密钥）：
    `curl -X POST -H 'Content-Type: application/json' -d '{"token":""}' https://lemo67.com/api/turnstile/verify`
    → **400 = 已启用**；**200 = 未启用**（secret 没填或还是占位符，需去 `.env` 补 + `up -d web`）。
  - 带**假 token** 打同一发：`-d '{"token":"a.b.c"}'` → **403 = 容器能到 Cloudflare**；
    **502 = 容器到不了 Cloudflare**（先看 `docker logs lemo-web-1` 里 `[turnstile] siteverify 不可达`
    那行的错误码；2026-10-24 那次是 Node happy-eyeballs 250ms 判死，已在 route.ts 顶部放宽到 2s，
    详见 LESSONS §八 happy-eyeballs 条）。
  - `NEXT_PUBLIC_TURNSTILE_SITEKEY` 是**构建期内联**：改值必须 `docker compose build web`，
    只重启容器无效；且 `Dockerfile` 的 `ARG` 与 `ENV` 必须成对存在，只写在 compose
    `build.args` 里会被静默丢弃（踩过：首轮构建全 CACHED，控件根本没烧进产物）。
  - **残余风险（未收口，别当已完成）**：只挡走前端页面的流量；脚本直打 PocketBase
    `/api/collections/users/auth-with-password` 或 `/_/` 后台登录不受影响。要封喉需把
    token 校验下沉到 PB `asAuthRequest` 钩子（见 LESSONS §三.5）。
- **`.env` 形态错误的次生灾害已被 entrypoint 拦住**（2026-10-22）：`.env` 变量被挤成一行时
  `SUPERUSER_EMAIL` 的值会包含 `SUPERUSER_PASSWORD=…`，PocketBase 报错时把整串回显进容器日志
  = **超管密码进日志**。`backend/entrypoint.sh` 现在 upsert 前先校验邮箱形态，不合规直接退出
  且提示不含值。服务器 `.env` 只用 `nano` 编辑、不从 Windows 传（§五.11/12）。
- **22 端口**：建议云防火墙限源 IP（自己常用的出口 IP）。
- **demo 演示账号已生产门控**：`isLocalBackend()` 保证生产后端不自动登录、
  不显示演示按钮/明文凭据——若某天在登录页看到演示凭据，说明构建变量错了
  （`NEXT_PUBLIC_POCKETBASE_URL` 指到了 localhost），立即停发排查。
- **settings PATCH 是 merge、GET 对 smtp.password 脱敏**（§八.19）：
  任何脚本改 `/api/settings` 只发要改的字段，**禁止把 GET 回显全量回发**
  （会把真 SMTP 密码清空成脱敏占位符）。
- 敏感词表在 **/admin → 敏感词**（或 `/_/` sensitive_words）增删即时生效；
  **只加多字词**，单字/常见组合会误伤模型圈正常用语（DEPLOY.md §8.2）。
- **guard.pb.js 是 users 特权字段的唯一防线**（批次7）：PB 无字段级写权限，
  isAdmin/official/verified 靠钩子静默回滚保护——guard 未加载 = 提权洞开。
  失效信号：**普通用户挂上「已认证」徽章**（自提 official 未被回滚）。
  处置：查 serve 日志 JSVM 报错 → `up -d --force-recreate pocketbase` →
  仍失败 `/_/` 临时收紧 users.updateRule；每次发版跑提权自检五连（§三/DEPLOY §8.5）。
- **撤销管理员即时生效**：/admin 用户管理关掉「管理员」开关后，对方即使在线、
  持旧 token 也立刻降级（服务端每请求实时读 DB）——无需等其登出。
- 封禁用户走 /admin 用户管理（选时长，到期自动解封）；被封者登录被 authRule 拒绝——
  推广期 authRule 只剩封禁子句，申诉时查 isBanned 即可（verified 已不是登录门槛）。

## 六、邮件（SMTP）注意

- QQ 邮箱必须用**授权码**（.env `SMTP_PASSWORD`），不是 QQ 登录密码；
  授权码在 QQ 邮箱设置里可作废重发——若某天发信全挂，先怀疑授权码被重置。
- 排障最快入口：`/_/` → Settings → Mail → **Test email** 实发一封看报错。
- **2026-11-17 推广期起注册即登录**：邮箱选填、`authRule` 不再要求 `verified`（迁移 1795600000），
  "注册后登录 403"不再属预期；若出现 403 先查 `isBanned`/`bannedUntil`。只有将来回滚该迁移
  （down 恢复 `verified = true && …`）才回到"未验证 403 → 引导邮件链接"的旧形态。
- 发件人 `MAIL_SENDER_ADDRESS` 建议与 SMTP_USERNAME 一致（QQ 对不一致发件人可能拒发）。
- 验证邮件里的链接域名来自 `.env` `APP_URL`——换域名/端口后记得同步，
  否则用户点链接跳错地方。

## 七、症状 → 排查速查（详表见 DEPLOY.md §6）

| 症状 | 第一反应 |
|---|---|
| 前端全回落演示内容（朱雀流满屏） | `NEXT_PUBLIC_POCKETBASE_URL` 构建值错了或 pocketbase 容器不 healthy |
| web 容器起不来 EADDRINUSE | 宿主端口被占（服务器上罕见；本机 = next dev 还开着） |
| pocketbase crash-loop | `docker compose logs pocketbase`，常见 = 新迁移报错（修迁移文件后 up --build） |
| 超管密码"失效" | 容器重启按 .env upsert 回去了 → §二 |
| 发版命令跑一半断了 | 长构建没脱管 → §三 nohup 模式 |
| curl 测注册返回 400 且 PB 零日志 | 中文 body 走了内联 argv → 改 `--data-binary @UTF-8文件`（§八.24） |
| 上传照片 404 | 卷被动过？查 `docker volume ls` + 是否有人跑过 `down -v` |
| 匿名浏览数不涨 | 同日同人只计一次是预期；上反代后 = `TRUSTED_PROXY_HEADERS` 没配好（判据：setup 日志「✓ 设置注入」行里没有 `trustedProxy=` 字段，DEPLOY.md §3/§9.2） |
| 普通用户挂「已认证」徽章 | guard.pb.js 未加载/失效 → §五 处置三步 + 提权自检五连 |
| /admin 显示「不是运营管理员」 | 该账号 isAdmin 未标记或已被撤销；配置见 DEPLOY §8.5（标记后需重登 /me 才显示入口，/admin 直访实时校验） |
| 被标记管理员后 /me 没入口 | authStore 快照语义——重新登录即出现（非 bug） |
| 首页公告横幅没出现 | 只展示**最新一条置顶**公告；用户关闭过 = 本机记忆（换浏览器/清 localStorage 复现）；RSC 服务端渲染，发布后刷新首页即生效 |

## 八、阶段2：域名 + ICP 备案 + HTTPS（**2026-10-28 已切换上线**，`lemo67.com` 对外服务）

操作步骤与上线闸门在 [DEPLOY.md §9](DEPLOY.md)（唯一真相源，别在此复制）。运营者视角的七条注意：

1. **备案 ≠ 解析**：备案只解决"80/443 允许对外"；域名可用 = DNS A 记录 + 云防火墙放行 + 反代接住，三件事各自独立，缺一各样症状（解析没生效=域名根本连不上；防火墙没放行=连上**超时**；反代没起=80/443 **拒连**——收口后 `:3000`/`:8090` 公网也已拒，所以"超时还是拒"是区分前两者的最快办法）。
2. **分流是子域名，不是路径**：`api.lemo67.com` → PocketBase、主域 → Next。别改回 `/api/*` 路径分流——会吃掉 Next 自己的 `/api/turnstile/verify`，注册静默失败（LESSONS §八「上域名反代三坑」①）。
3. **换域名那天必须同步的四处**，漏一处就是一种坏法：`.env` 的 `NEXT_PUBLIC_POCKETBASE_URL`（构建期，漏=浏览器直连失败）、`APP_URL`（漏=验证邮件链接跳旧地址）、**Cloudflare Turnstile Widget 的域名白名单**（漏=注册全挂且症状像"容器到不了 CF"，Site Key 不变故不需重构镜像）、`TRUSTED_PROXY_HEADERS`（漏=全站匿名浏览量每天只涨 1）。
4. **8090/3000 公网映射已收口**（2026-10-28，做法与"为什么必须收"见 §五 第一条与 DEPLOY §9.3）：入口只剩 caddy 的 80/443，探针与后台一律走域名，`npm run deploy` 不受影响。
5. **证书卷也是卷**：`caddy_data`/`caddy_config` 落命名卷，`down -v` 一样删掉（删了不丢业务数据，但要重新向 CA 签发，有速率限制）——§四 的「永不 `-v`」纪律范围扩大到四个卷。
6. **证书签发卡住 = 先催重试，别怀疑配置**：首次上线那轮 LE 的 `http-01` challenge **应答成功**（`validations succeeded; finalizing order`），但服务器出站访问 `acme-v02.api.letsencrypt.org` 反复超时，证书迟迟落不下来 → 症状是"域名解析对、80 通、可 https 就是没证书"。`docker compose restart caddy` 催一轮即成（Caddy 本身每 60s 自动重试，最长 30 天，所以多数情况等得起）。⚠️ **ZeroSSL 那条备援已经废了**——日志里的 `HTTP 422: caddy_legacy_user_removed (code 2977)` 是 ZeroSSL 停掉给 Caddy 的 legacy EAB，不是你的配置错，别去查它；实际只有 LE 一条路。
7. **合规两件别拖**：ICP 下来 30 天内做公安备案；ICP + 公安双号都要公示，**公安号前必须带平台下载中心提供的「备案编号图标」**（**2026-12-01 已落地**：`src/components/ui/SiteFooter.tsx` 由 `MainShell` 挂在非全屏页末尾，图标在 `public/beian/gongan.png`，号码在 `src/lib/config.ts` 的 `filingConfig`，换主体/换域名只改一处；**2026-12-02 移动端改挂 `/help`「备案信息」一节**——`< 960px` 页脚隐藏，桌面端保持页脚，两处共用 `FilingLinks`）。UGC 交互类目的个人主体驳回风险仍在（正式运营前评估企业主体）。

## 九、给协作开发者的一句话索引

- 动手前读 `docs/LESSONS.md` 对应小节（环境/构建 §一，浏览器验证 §二，表单 §三，加字段 §四 checklist，PocketBase §八）；
- 开发红线全文在 `CLAUDE.md`（构建互斥、schema 只写迁移、钩子四铁律、`finally{e.next()}` 等）；
- 踩新坑当天记 LESSONS，成果记 CHANGELOG 顶部小节，版本号不动。

## 十、互动关系对账（评论 / 点赞 / 收藏）

**何时跑**：发版后、批量导入/清理数据后、有人手工改过 `mod_parts.likeCount/favoriteCount/commentCount` 或 `posts.repliesCount` 之后；以及出现「某条评论作者能看见、匿名看不到」时。

**只读体检**

```bash
LEMO_PB_ADMIN_EMAIL=... LEMO_PB_ADMIN_PASSWORD=... \
  node scripts/comment-integrity.mjs --url https://api.<域名>
```

- `--json` 输出机器可读报告。退出码 `0` 表示无异常，`1` 表示发现异常，`2` 表示参数、快照或连接失败。
- `--snapshot snapshot.json` 离线分析。快照须包含 `posts`、`parts`、`comments`、`likes`、`favorites` 五个数组，集合为空时传 `[]`。
- 在线读取多个集合时，业务写入可能造成暂时差异。确认异常时优先使用一致的数据库副本或离线快照。

**判读**

- `orphan-target` 与 `ambiguous-target` 表示目标缺失或归属不确定，先核查原始内容。
- `relation-missing`、`relation-stale` 或 `relation-wrong` 表示关系缺失或不一致，核实归属和目标可见性后再制定修复方案。
- `count-drift` 表示计数与关系不一致。点赞和收藏已有服务端定时对账，确认持续异常后在数据库事务内重算，避免覆盖新的互动。
- `duplicate-legacy-id` 与 `legacy-id-missing` 表示标识异常。修正前须核查回复、互动等引用的实际归属。

报告供人工核查。工具不写评论、关系或计数，旧写入开关会作为非法参数返回退出码 2。


---

## 十一、夜间资源窗口（03:00–06:00）

2026-12-19 起，重负载定时任务统一收敛到北京时间 03:00–06:00，避开白天访问高峰。

| 任务 | 时间（北京） | 说明 |
| --- | --- | --- |
| rclone 异地备份（lemo-backup） | 04:00 | 仅 03:00–05:59 内同步；窗口外启动先睡到下一个 04:00；单次 30 分钟超时，失败不在同窗口重试 |
| PB 原生自动备份 | 03:06 | BACKUP_CRON 按 UTC 写：6 19 * * *（错开 03:17 日清理） |
| 模型目录持续发布（lemo-catalog） | 03:19–03:59、04:49–05:59 每 5 分钟，其余时段见右栏 | 00–02、06–23 时每小时第 37 分钟轻量轮查。备份期间不启动新一轮，运行中仍检查压力。详见[扩库手册](../scripts/ops/catalog/README.md) |
| 每日报价采集（lemo-quotes） | 03:10 | 原 02:15 |
| 镜像保留 / 回滚镜像清理（lemo-images） | 04:35（+≤5 分钟随机） | 原有 |
| PB 日清理：浏览 / 事件 / 回收站 / 限流 / 改件计数 | 03:17 / 03:23 / 03:41 / 03:43 / 04:11 | 原 11:17–12:11；cron 按 UTC 写 |
| 报价日合并（kit_prices_daily） | 03:05 | 原 00:05 |

**保持不变（轻量或影响功能时效）**：推送派发每分钟、封禁到期每 5 分钟、报价公开聚合每 5 分钟（保证当天审核的报价当天可见）、媒体配额重算每 10 分钟（负责清理崩溃残留预留，移走会阻塞用户上传）。

系统级任务（apt / logrotate / fstrim / motd / update-notifier / tmpfiles 等）用 systemd drop-in 移入同一窗口，示例：

`ash
sudo systemctl edit logrotate.timer   # 写入：
# [Timer]
# OnCalendar=
# OnCalendar=*-*-* 03:00:00
sudo systemctl daemon-reload
`

**核对命令**

`ash
systemctl list-timers 'lemo-*' --no-pager
systemctl cat lemo-catalog.timer lemo-quotes.timer lemo-images.timer
docker logs lemo-backup --tail 30
grep -E '^BACKUP_CRON=' /opt/lemo/.env
`

> PB 容器时区是 UTC：北京 03:00–05:59 = UTC 19:00–21:59（前一天）。改 PB cron 时不要直接写北京时间。

## 宿主机只读巡检

按[项目健康检查](PROJECT-HEALTH.md)核对定时器、报告时效和各项结果。宿主机每 15 分钟汇总展柜写入、加工队列、备份、异地复制和最近的生产恢复记录。报告只保存在本机，未接入后台控制接口，不增加 Web 权限。更新脚本、停用和恢复定时器均独立于 Web 发版。

## 自动化管理中心

入口在运营后台的全部功能。数据在打开面板和手动刷新时读取。宿主机不开放网络监听，Web 只挂载专用 Unix 套接字目录，不挂载 Docker 套接字、数据库、密钥或宿主机日志。每次请求由 Web 和宿主机分别向 PocketBase 核对账号权限。凭据只随本次请求传递，不进入日志。

### 部署与回退

适用于 Linux 生产宿主机。确认 PB 只在本机 8090 提供内部接口，Web 进程组为 1001，系统时区为北京时间。脚本和上级目录仅受信任的运维用户可写。先部署评审通过的脚本和单元，再更新 Web 镜像与挂载。独立机审容器需打包新版 green-review.mjs 后才会输出环节信息。

```sh
cd /opt/lemo
python3 -B scripts/ops/test_automation.py
install -m 0644 scripts/ops/lemo-automation.socket scripts/ops/lemo-automation.service /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now lemo-automation.socket
systemctl is-active lemo-automation.socket
```

首次访问按需激活服务。更新已有脚本后重启 lemo-automation.service。无组件时管理页显示连接失败，不影响已有任务。先用普通账号验证拒绝访问，再用管理员刷新，核对 systemctl list-timers 和最近备份时间。上线核验不点击执行。回退时先确认有无手动暂停的定时器，按原计划恢复，再停用 lemo-automation.socket 和 lemo-automation.service，回退 Web 与挂载。

### 操作范围

- 只允许扩库、分级行情和每日采价。暂停只停止定时器，已运行的任务继续，重启主机后按原启用状态启动。执行一次只提交给 systemd，须刷新核对任务结果。凌晨 3 至 6 点不接收手动执行，单次执行后五分钟限制重复操作。只在已批准的免费采集范围使用，不能用于付费接口、重试审核、删数据或发布版本。
- 近一天的运行记录取每个单元最近 500 行中的状态事件，最多列出六条，结束不代表产生新数据。审核错误数按作业表统计，连接异常按近一天最多 100 行容器日志统计。没有当天扩库回执时显示横线。
- 外部告警沿用磁盘监控容器已有的 LEMO_OPS_WEBHOOK。未配置时后台提示并保留本地日志。第二云备份和独立商品接口需要单独配置和验收，本面板不会创建账号或代为开通。
