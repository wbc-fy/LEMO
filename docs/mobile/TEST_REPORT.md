# LEMO App V3.0 第一批 · Android Alpha 与生产验收测试报告

- 分支：`codex/v3-alpha-hardening`（基于 `origin/main` `fa9a02a0`）
- 平台：Android，Capacitor 7.6.11，compileSdk/targetSdk 35，minSdk 23
- 测试日期：2026-12-08
- 口径：**已验证 / 未验证 / 需真机** 分开写；CI 通过不等于生产风险关闭。

## 1. 结论摘要

| 项 | 结果 | 证据 |
| --- | --- | --- |
| minSdk 23 兼容 | **已修复** | `Set.of` → `Collections.unmodifiableSet(HashSet)`；lint `NewApi` 清掉 5 处；`android-api-compat.test.ts` 静态门禁 |
| 主框架/桥边界 | **已收口** | 主框架仅 `https://lemo67.com`；`www` 规范到 apex；`allowNavigation=[lemo67.com]`；`LemoSecurityPolicyTest` 8 例 |
| 下载大小/Range/队列 | **已修复** | 1 线程 + 4 容量有界队列；未知长度拒绝；206 缺有效 `Content-Range` 总长直接拒绝；`LemoDownloadPolicyTest` 8 例、`LemoDownloadProbeTest` 10 例 |
| Release URL 精确校验 | **已修复** | `capacitor.config.ts` 校验 path/query/hash/userinfo；`verifyReleaseConfig` 精确等于 `https://lemo67.com/` |
| lint/低版本/reduced-motion | **已接入** | `lintDebug` 0 error；`partVisibility.test.ts` 4 例；`PartMesh` 使用纯函数 |
| 无媒体行数配额 | **已实现（并发仍有界）** | `LEMO_MEDIA_MAX_ROWS=2000`；3 张业务表按 owner 分页计数（**排除 users 身份表**）；`mediaquota.test.ts` 新增 6 例 |
| Worker 容器隔离 | **已加固** | `read_only`/`cap_drop ALL`/`no-new-privileges`/`pids_limit`/`tmpfs`；`production-security-config.test.ts` |
| 生产安全头/配置验收 | **已自动化** | Caddy HSTS/nosniff/XFO/frame-ancestors/Referrer/Permissions 断言；preflight 27 项 |
| 网站闸门 | **通过** | `tsc` 0 错；`vitest` **913 passed / 35 skipped**；`next build` 成功 |
| 迁移/恢复演练 | **通过** | `MIGRATION DRILL PASS`；`RESTORE DRILL PASS` |
| Alpha 真实设备 | **未执行** | 需所有者提供设备/测试账号；清单见 `ALPHA_ACCEPTANCE.md` |
| 生产部署/账号/OSS | **未执行** | 所有者操作；本报告只提供步骤与判据 |

## 2. 第一批逐项

### 2.1 R1 minSdk 23 与 `Set.of`

`Set.of` 是 Java 9 API，minSdk 23 的 Android 运行时没有。已改为
`Collections.unmodifiableSet(new HashSet<>(Arrays.asList(...)))`；同时用 `lintDebug` 清掉：

- `Map.putIfAbsent` / 双参 `Map.remove` → 同步 `containsKey+put`、单参 `remove`；
- `WebResourceRequest.isRedirect()` → `Build.VERSION.SDK_INT >= 24` 守卫；
- `RenderProcessGoneDetail.didCrash()` → API 26 守卫；
- `styles.xml` 的 `windowLightNavigationBar`/`forceDarkAllowed` → `tools:targetApi`。

判据：`tests/scripts/android-api-compat.test.ts` 扫描壳层 Java，禁止 `Set.of/List.of/Map.of/
List.copyOf/java.time` 等；`mobile/android/variables.gradle` 仍 minSdk 23/targetSdk 35。

### 2.2 主框架导航与原生桥

- `LemoSecurityPolicy.isAllowedMainFrame` 只接受 `https://lemo67.com`（默认/443，无 userInfo）。
- `isWwwMainFrame` + `canonicalMainFrame`：`https://www.lemo67.com/x?y#z` → `https://lemo67.com/x?y#z`；
  在 `shouldOverrideUrlLoading` 与 `onPageStarted` 两处执行，覆盖服务端 30x。
- `allowNavigation` 只保留 `lemo67.com`；`www` 不再直接获得 Capacitor 桥。
- 子资源仍允许 HTTPS（CDN/OSS/Turnstile），拒绝 `http/file/content`；外部窗口仅 HTTPS 且必须用户手势。

判据：`LemoSecurityPolicyTest` 8 例；`LemoWebViewClient` 主框架白名单/规范逻辑。

### 2.3 下载大小、Range、有界队列

- 预检线程池：1 线程 + `ArrayBlockingQueue(4)`；满时 `RejectedExecutionException` → “下载任务较多，请稍后再试”。
- `Content-Length <= 0` 直接拒绝；206 响应必须带可解析的 `Content-Range` 总长，缺失或 `*` 一律拒绝
  （不能退回分段 `Content-Length`）；200 响应用 `Content-Length` 作完整大小。
- 64MB 上限在预检与 `canEnqueue` 两处执行；`Content-Type: text/html` 拒绝。
- 重定向逐跳最多 5 跳，每跳复验域名/路径/签名；`DownloadManager` 只接最终 URL。
- `RECENT` 去重窗口 10s，超过 64 条时清理过期项。

判据：`LemoDownloadPolicyTest` 8 例、`LemoDownloadProbeTest` 10 例（本地 `ServerSocket` 模拟 HEAD 403→Range 206、206 缺总长拒绝、200 全量、重定向）。

### 2.4 Release URL 精确校验

`capacitor.config.ts` production：URL 必须是 `https://lemo67.com/`，禁止 path/query/hash/userinfo。
`verifyReleaseConfig` 同时校验精确字符串、appId、androidScheme、cleartext、mixedContent、
WebView 调试、minWebViewVersion、CapacitorHttp/CapacitorCookies、导航白名单、errorPath、版本名。

### 2.5 lint、低版本、reduced-motion

- Android CI `Native tests + debug APK` 增加 `./gradlew lintDebug`；`lint` 配置
  `checkDependencies=false`（只门禁 app，不把 Capacitor 第三方源码告警算进来），
  `abortOnError=true`。
- `partVisibility.ts` 把“目标可见性”和“是否过渡”拆开；`PartMesh` 使用该纯函数；
  `tests/build/partVisibility.test.ts` 覆盖 reducedMotion 可见/隐藏/总览 4 例。
- 真机 reduced-motion 仍需 A1 设备验收。

### 2.6 R-11 无媒体行数配额

`_mediaquota.js` 新增：

- `LEMO_MEDIA_MAX_ROWS`（默认 2000）；
- create 时按 owner 分页统计 `posts/owned_models/virtual_collectibles/mod_parts`（**不含 `users`**：
  每个账号恒有 1 行身份记录，计入会让配额基线整体偏移 1），纯文字帖子与空展柜行同样计入；超限 429；
- update 不重复计数；superuser 不受限；统计异常 503 fail closed。

测试：`mediaquota.test.ts` 新增 6 例（达上限 429、未达上限放行、users 排除且不被查询、
恰好 2000 拒绝、1999 放行、单集合 600 行跨页累加）；`modparts.test.ts` 53 例回归通过。
**剩余**：create 前读计数，极端并发可能略超；落盘/结算非同一事务，仍为“部分关闭”。

### 2.7 Worker 容器

`docker-compose.yml` worker 增加：

```yaml
read_only: true
init: true
cap_drop: [ALL]
security_opt: [no-new-privileges:true]
pids_limit: 128
tmpfs: ["/tmp:rw,noexec,nosuid,size=64m"]
```

`worker/Dockerfile` 固定 `NODE_ENV=production`、`TMPDIR=/tmp`，仍以 `USER node` 运行。
保留 `mem_limit: 512m`/`cpus: "1.0"`。未做 seccomp 自定义 profile、user namespace、每用户队列配额。

判据：`tests/scripts/production-security-config.test.ts` 5 例。

### 2.8 生产安全头/配置验收自动化

- Caddyfile 断言：HSTS、`X-Content-Type-Options: nosniff`、`X-Frame-Options: DENY`、
  `frame-ancestors 'none'`、Referrer-Policy、Permissions-Policy；API 子域同样有
  HSTS/nosniff/frame-ancestors。
- `preflight --env .env.production.example --prod`：27 项中 7 项 FAIL，均为待填/占位项
  （超管口令、Turnstile、ADMIN_USER_ID、备份 ACL 等）——证明预检能阻止示例配置直接上线。
- 真实 `.env` 预检、外部超管登录、限流、安全头 curl：由所有者在目标机执行，判据见
  `docs/SECURITY-MANUAL-ACCEPTANCE.md` §7。

## 3. 构建与签名

| 产物 | 大小 | SHA-256 | 说明 |
| --- | --- | --- | --- |
| `app-debug.apk` | 3,923,339 bytes | `B9E3934287C614D520E2DF10535FAE490DAD0D8F96EA6649719986CE64A392AB` | development 配置，可安装 |
| `app-release.apk`（Alpha 测试签名） | 3,011,048 bytes | `3E34C277F14AB329407ED8C85F20AC8B3DC5216F95756EC73DADA83778186E92` | versionCode 100 / 0.2.0-alpha.100；**临时测试证书，不是生产密钥** |

- `aapt dump badging`：`com.lemo67.app`，minSdk 23，targetSdk 35。
- `apksigner verify --print-certs`：`CN=LEMO Alpha Test`，证书 SHA-256
  `2953b17bffd36548ad6eec32a8e5a0e7919e75f7a4bf136952c1d2166609e179`。
- 正式 Alpha 签名必须由所有者用生产 keystore 重新构建；不同证书不能覆盖安装。

## 4. 演练与预检

| 项 | 命令 | 结果 |
| --- | --- | --- |
| 迁移演练 | `PB_BINARY=... npm run drill:migrations` | **MIGRATION DRILL PASS**：105 条迁移，全新库 + #91 存量升级；关键集合/索引/新字段齐全 |
| 恢复演练 | `PB_BINARY=... npm run drill:restore` | **RESTORE DRILL PASS**：PB 原生备份 → 独立临时实例；用户/改件计数、ID 集合、字段、文件 SHA-256 一致 |
| 生产预检 | `node scripts/preflight.mjs --env .env.production.example --prod` | 27 项，7 项 FAIL（占位/待填）；说明门禁有效，非代码失败 |
| 网站闸门 | `tsc --noEmit` / `vitest` / `next build` | 0 错；913 passed / 35 skipped；build 成功 |

真实 OSS 备份恢复、生产 `.env`、外部超管登录、OSS ACL/SSE 由所有者执行，本报告不声称完成。

## 4.1 Alpha 签名包安装与首屏（模拟器）

- Android 16 / API 36 模拟器安装 `app-release.apk` 成功；`MainActivity` 启动后加载生产站点，
  首页、底部导航、登录入口正常渲染（`.shots/alpha-home2.png`）。
- 系统首次启动出现 `System UI isn't responding`（模拟器冷启动负载，不是 App ANR）；
  关闭后 App 一直处于前台。
- 3D 工作台 `/build/lm01`：
  - 关闭系统动画（`animator_duration_scale=0` → `prefers-reduced-motion: reduce`）时，
    **生产站点仍然整场空白**——这正是 R01 的现场；修复代码在本分支，**未部署到生产**；
  - 恢复动画后同一页面 B01 躯干可见（`.shots/alpha-3d-anim.png`）。
  - 结论：R01 根因与修复方向再次被生产内容验证；**修复后的真机验证需要部署本分支或指向
    本地/预发站点**，不能拿生产页面当修复验收。

## 5. Android Alpha 真机清单

完整 A1–A12 见 [ALPHA_ACCEPTANCE.md](ALPHA_ACCEPTANCE.md)。摘要：

- A1 安装/覆盖；A2 注册 + Turnstile；A3 登录持久化；A4 图片上传；A5 GLB/STL 上传；
- A6 模型下载/过期链路；A7 3D 工作台（含系统“移除动画”）；A8 展柜同步；
- A9 弱网；A10 崩溃恢复；A11 外链；A12 键盘/安全区。

版本检测：启动后读 `https://lemo67.com/app-version.json`；发现新版本弹“去下载/问题反馈/稍后”；
反馈走 `/help` 或 GitHub Issues。发版时同步 `latestVersionCode`。

## 6. 未验证 / 剩余风险

1. **真实设备 A1–A12 未执行**：无设备/测试账号；需所有者按清单验收。
2. **生产签名未执行**：本次 signed APK 是临时测试证书；生产 keystore 由所有者保管。
3. **真实生产预检/部署/OSS ACL/账号处置未执行**：步骤与判据已给，不能以示例环境 PASS 代替。
4. **行数配额并发上界**：create 前计数，极端并发可略超 2000；需真实库压测。
5. **R-16 容器纵深**：seccomp/user namespace/每用户队列未做；worker 仍持有 PB/OSS 凭据与网络。
6. **下载 TOCTOU**：预检逐跳校验，但 DownloadManager 最终请求仍有理论窗口；彻底消除需自管下载器。
7. **iOS**：Windows 未构建，按 `IOS_PLAN.md` 在 macOS 执行。
