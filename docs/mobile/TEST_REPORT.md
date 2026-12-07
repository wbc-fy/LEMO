# LEMO App V0.1 · Android 技术验证测试报告（第二轮）

- 分支：`fix/mobile-r01-r10`（PR #111；在 `codex/mobile-app-v01` 的验证结论上继续）
- 基线：origin/main（含 PR #103 `perf/workbench-drawer-drag`、PR #104 `perf/home-first-paint`、PR #105 第四轮复审、PR #106 公开路径分页化、PR #110 下载桥重定向预检；PR #111 统一 #110 与本分支的下载实现）
- 平台：Android，Capacitor 7.6.11，compileSdk/targetSdk 35，minSdk 23
- 测试日期：2026-12-07
- 结论口径：**已验证 / 未验证 / 需真机验证** 分开写，不把 WebGL2 创建成功等同于 3D 渲染通过。
- 本轮执行环境：Windows，**无 Gradle 可用的 JDK 21 / Android SDK**，未运行 Gradle、未构建 APK、未连真机；仅用 Android 工具链自带 JDK 8 + 缓存 JUnit 4.13.2 对纯 JVM 用例做了非 Gradle 手工校验（见 §7.2），Gradle/APK/真机仍未执行。

## 1. 结论摘要

| 项 | 结果 | 说明 |
| --- | --- | --- |
| R01 3D 工作台 | **已验证（本地 WebView）** | 根因是 `prefers-reduced-motion` 分支把可见零件归零，不是 Canvas/相机/GLB；修复后在关闭系统动画的 Android WebView 中模型可见 |
| R02 WebView 边界 | **已验证（单测 + 手测）** | 主框架仅 LEMO HTTPS；外链交系统浏览器；自动弹窗被关闭；CDN/OSS/Turnstile 子资源保留 |
| R03 下载器安全 | **已验证（单测 + 生产链，历史轮次）；本轮改动未执行** | 域名/扩展名/签名过期/重定向/文件名/重复下载；生产模型下载落盘且双击只产生一个文件。本轮统一策略点/入队点并抽出纯 JVM 预检，新增单测由 CI 执行 |
| R04 渲染进程恢复 | **代码完成，需真机** | 区分 crash/system kill、销毁 WebView、恢复次数上限、避免重复弹窗；未强制制造真实 renderer crash |
| R05 HTTP 错误 | **已验证** | 404 保留站点错误页，不再被 `offline.html` 覆盖 |
| R06 外部窗口 | **已验证（自动弹窗）/需真机（手势外链）** | `window.open` 不打开外部浏览器；主框架外链交系统浏览器 |
| R07 发布配置 | **已验证（历史轮次）；本轮未复验** | production sync + `assembleRelease` 通过严格校验 |
| R08 签名与版本 | **已验证（临时 keystore，历史轮次）；正式签名构建本轮未执行** | base64/路径签名配置、`apksigner`、版本号注入、清理流程；生产 secrets 未配置 |
| R09 完整性 | **已验证（配置层）** | Gradle distribution SHA-256、wrapper jar SHA-256、Actions 固定 SHA、`npm ci` 锁文件 |
| R10 原生测试 | **历史轮次 单元 11/11、Instrumentation 1/1 通过；本轮 JUnit 未跑 Gradle（JDK8 手工：7/7 + 8/8）** | 本轮新增 `LemoDownloadProbeTest` 与策略用例，本机用 JDK8 + junit-4.13.2 手工跑通；CI `testDebugUnitTest` 仍未执行 |
| 网站闸门 | **通过（历史轮次）** | `tsc` 0 错；744 passed / 34 skipped；`npm run build` 成功 |
| 真实上传/注册 | **未验证** | 无隔离测试账号/OSS 测试桶；未向生产写入图片/模型；Turnstile 注册未执行 |
| iOS | **未构建** | Windows 环境，计划见 `IOS_PLAN.md` |

## 2. R01：3D 工作台不可见

### 2.1 现场与排除项

在 Android 16 / WebView 133、host GPU 模拟器中打开 `/build/lm01`：

- 工作台 UI、步骤 1/234、播放/抽屉均正常；
- Canvas 存在，`getContext("webgl2")` 返回有效上下文；
- `parts.glb` 4,561,988 bytes 已请求；
- **但** B01 的 `PartMesh` 父 group `visible=false`，场景只画出 `ContactShadows` 的 6 顶点平面；
- 同一 WebView 打开改件详情页「在线 3D 体验」时模型正常渲染，说明 WebGL/GPU 合成不是全局故障。

### 2.2 根因

`src/features/build/PartMesh.tsx` 的旧逻辑：

```ts
if (reducedMotion || appearTarget === 0) {
  appear.current = 0;
  fly.current = 0;
}
```

Android 模拟器把动画缩放设为 0 时，`prefers-reduced-motion` 变为 `reduce`。只要系统开“移除动画”，**所有应显示的零件都被设为不可见**，工作台整场空白。这不是 PR #103 的 `DrawerDragRenderGate`，也不是 GLB/DRACO 解码失败。

### 2.3 修复

reduced motion 只跳过过渡，不改变可见性目标：

```ts
if (reducedMotion) {
  appear.current = appearTarget; // 1=可见，0=隐藏
  fly.current = appearTarget;
  layoutCur.current = layoutTarget;
} else if (appearTarget === 0) { ... }
```

### 2.4 验证证据

- 本地 Next dev + Playwright `reducedMotion: "reduce"`：B01 模型可见（截图 `reduced-motion-fixed.png`）。
- Android WebView（指向本地 dev，关闭动画）：`/build/lm01` 模型可见（截图 `wb-fixed.png`）。
- 未在本次验证中修改相机、GLB、DRACO 或 Canvas 尺寸。

## 3. R02：WebView 安全边界

> 主分支持续收紧（#105 第四轮、#110 下载桥）：外部窗口仅用户手势 + HTTPS；下载仅
> `mods.lemo67.com` / OSS 桶的 `/mod-parts/` 下 `.glb/.stl`，MIME 由壳层定值；
> 渲染进程回收先摘除并销毁死 WebView。本轮在此基础上增加 origin/协议策略、
> HTTP 错误语义、恢复次数上限与原生测试，未回退上述收紧。

新增 `LemoSecurityPolicy`（纯 Java，可 JVM 单测）与 `LemoWebViewClient`：

| 边界 | 规则 |
| --- | --- |
| 主框架 origin | 仅 `https://lemo67.com` / `https://www.lemo67.com`；debug 额外允许 `10.0.2.2` / `localhost` |
| 协议 | 主框架只 HTTPS；外部窗口只 HTTPS（无 userInfo、默认/443 端口）；主框架 mailto/tel 交系统；javascript/file/content/data 不进入 WebView |
| 子资源 | HTTPS 放行（CDN/OSS/Turnstile 不被误杀）；release 明文 HTTP 拒绝，debug 仅本机 |
| 外链 | 主框架外站打开系统浏览器，不把外部页面放进带 Capacitor 桥的 WebView |
| 桥 | `allowNavigation` 严格为两个 LEMO host；`CapacitorHttp`/`CapacitorCookies` 关闭；无文件/相机/通讯录插件 |
| 旧 WebView | `android.minWebViewVersion=80`；低于此走本地 errorPath；minSdk 23 规避 Android 4.2 以前 `addJavascriptInterface` 风险 |
| 调试 | `WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)`；release 配置校验强制 false |

子资源不按主机名白名单硬堵，是为了保留未来新增的合法 HTTPS CDN/OSS/Turnstile 域名；真正的桥边界由“外部页面不进 WebView”保证。

## 4. R03：下载器安全

统一后只有两个落点（#110 与 #111 的分叉已消除）：

- **唯一策略点**：`LemoDownloadPolicy`（纯 Java）决定一个 URL 是否可下载、是否有存储权限门槛、是否允许入队；
- **唯一入队点**：`LemoDownloader.start(...)` → 成功预检后才在 `LemoDownloader.enqueue(...)` 构造 `DownloadManager.Request`；
- `LemoWebViewClient`（主框架导航）与 `MainActivity.setDownloadListener` 都调用同一个 `LemoDownloader.start(...)`，没有第二套白名单/重定向实现。旧版的 `isLemoHost` / `isModelUrl` / `resolveRedirects` / `isDownloadResponse` 与 `MainActivity` 授权后直接 `enqueue` 的路径已删除。

`LemoDownloadPolicy` + `LemoDownloadProbe` 预检：

1. **域名**：只允许 `mods.lemo67.com` 与 `lemo-mods-hb2.oss-cn-beijing.aliyuncs.com`；路径必须以 `/mod-parts/` 开头；
2. **协议**：仅 HTTPS（端口 443/默认）；拒绝 userinfo、路径穿越；
3. **文件类型**：仅 `.glb/.stl`；文件名只取 basename，过滤 `/ \ : * ? " < > |` 与控制字符，最长 120；
4. **签名过期**：解析 `Expires`（epoch 秒），已过期/5 秒内过期直接拒绝；入队前再查一次；
5. **重定向**：HEAD 逐跳校验，最多 5 跳；不支持 HEAD 时 Range GET 只读响应头；每跳都过同一策略；
6. **子框架**：`shouldOverrideUrlLoading` 只有主框架可触发下载，子框架提示“请从作品详情页下载”；
7. **重复下载**：PENDING + RECENT + DownloadManager active query 三重去重；双击只产生一个文件；
8. **大小**：预检 Content-Length/Content-Range，超过 64MB 拒绝；服务端 32MB 限制不变（`MAX_DOWNLOAD_BYTES` 单一常量）；
9. **授权顺序**：`decideStart()` 纯函数返回 `REJECT / REQUEST_PERMISSION / PREFLIGHT`；旧版 Android 授权回调只重新走 `start()`，已授权一律 `PREFLIGHT`，不再直接入队；
10. **入队复核**：`canEnqueue()` 要求成功预检的最终 URL 仍合规、长度未超限且非 `text/html`，阻止“没有预检结果也入队”。

### 4.1 预检重定向与残余风险（本轮更新）

- 预检从原始 URL 开始，对**每一跳**调用 `LemoDownloadPolicy.isAllowedDownloadUrl`：非白名单 host、`http://`、非 443 端口、过期签名、非 `/mod-parts/`、非 `.glb/.stl` 都会在发起下一跳前拒绝；超过 5 跳直接失败。
- DownloadManager 拿到的是**预检通过的终态 URL**（`probe.finalUrl`）；原始 URL 只作为 RECENT/PENDING 去重键，文件名也只从终态 URL 推导。
- **残余风险**：入队后 DownloadManager 仍可能自行跟随服务端返回的进一步重定向，这一步壳层不可观测。因此逐跳预检**降低但不消除** TOCTOU 风险；完全消除需要自管下载器（V0.1 不引入）。
- 本轮新增的 `LemoDownloadProbeTest` 用 JDK `HttpServer` 复现 OSS 预签名 GET：HEAD 403（`SignatureDoesNotMatch`）→ `Range: bytes=0-0` GET 206；并覆盖重定向到非白名单 host、明文 http、非 443 端口与 6 跳链路的拒绝。**Gradle 门禁未执行**；本机已用 JDK 8 + JUnit 4.13.2 直接跑通该测试类（§7.2），CI 的 `./gradlew testDebugUnitTest` 仍为准。

历史轮次实测（**本轮未复测**）：生产演示账号打开 `/mod-parts/ze9i23ybledw36m` 点「下载原始档」，落盘
`/sdcard/Download/LEMO/ticket-vqxzl871rzfke4v.glb`（292,760 bytes）；连续点击两次仍只有一个文件。

## 5. R04：渲染进程恢复

`MainActivity.onRendererGone(RenderProcessGoneDetail)`：

- `didCrash()` 与系统回收分开处理；
- 先 `stopLoading` → 从父容器移除 → `removeAllViews` → `destroy` → `Bridge.onDestroy` → `bridge=null`，避免继续操作失效 WebView；
- system kill 前两次静默 `recreate()`；crash 弹窗「重新加载 / 退出」；
- 10 分钟窗口内最多 2 次自动重载，之后只提供退出，防止无限重启；
- `recoveryDialogShowing` 防止重复弹窗；重建依赖 localStorage，登录态保留。

**未验证**：没有强制制造真实 renderer crash（Android 没有稳定公开命令）；该项需真机用显存压力/3D 场景验证。

## 6. R05 / R06

- **R05**：`onReceivedHttpError` 不再调用 `super`（父类会加载 `errorPath`），403/404/500 保留站点响应；`onReceivedError` 只在主框架网络错误时加载离线页。实测 404 页面仍显示站点「页面不存在」。
- **R06**：`onCreateWindow` 必须 `isUserGesture`；关闭 `setJavaScriptCanOpenWindowsAutomatically`；外部窗口仅 HTTPS（无 userInfo、默认/443 端口）；fallback 临时 WebView 5 秒后清理；自动 `window.open` 实测不打开外部浏览器。

## 7. R07–R10

### R07 verifyReleaseConfig

`assembleRelease` 前校验：URL 必须 `https://lemo67.com/`、appId `com.lemo67.app`、`androidScheme=https`、cleartext=false、mixedContent=false、WebView 调试=false、`minWebViewVersion>=80`、`CapacitorHttp/CapacitorCookies=false`、导航白名单严格等于 `[lemo67.com, www.lemo67.com]`、`errorPath=offline.html`、版本名不以 `-dev` 结尾。

### R08 签名/版本

- CI 支持 `LEMO_ANDROID_KEYSTORE_BASE64` 解码到 `$RUNNER_TEMP`，`umask 077`，构建后 `apksigner verify --print-certs`，`if: always()` 删除 keystore；
- 版本号由 `LEMO_APP_VERSION_CODE` / `LEMO_APP_VERSION_NAME` 注入；
- 本地用临时 keystore 实测：`versionCode=42`、`versionName=0.1.42`，`apksigner` 显示 `CN=LEMO Test`；生产 secrets 未配置，因此未产出正式签名包。

### R09 完整性

- Gradle wrapper 固定 `gradle-8.11.1-bin.zip` + `distributionSha256Sum=f397b287...`；
- CI 校验 `gradle-wrapper.jar` SHA-256 `2DB75C...`；
- GitHub Actions 固定 commit SHA（checkout/setup-node/setup-java/setup-android/setup-gradle/emulator/upload）；
- `npm ci` 使用 `mobile/package-lock.json`；未用 `npm audit`（当前镜像不支持 audit API，不能假装有结果）。

### R10 原生测试

- JVM 单测（历史轮次）：`LemoSecurityPolicyTest` 7 例、`LemoDownloadPolicyTest` 4 例，共 **11/11 通过**；
- 本轮新增（**Gradle 门禁未执行**；已用 JDK 8 + junit-4.13.2 手工跑通，见 §7.2；CI 仍为准）：
  - `LemoDownloadPolicyTest` +4 例：`decideStart` 授权前后路由、非法/过期 URL 恒定拒绝、`canEnqueue` 终态 URL 复核、文件名取自终态 URL；
  - `LemoDownloadProbeTest` +7 例：OSS 预签名 HEAD 403 → `Range: bytes=0-0` GET 206、HEAD 405/501 回退、允许的重定向链、非白名单 host、明文 http、非 443 端口、5 跳允许/6 跳拒绝；
- Instrumentation：`LemoPolicyInstrumentationTest`（原 `MainActivitySmokeTest`，已改为纯策略冒烟）历史上 1/1 通过；本轮新增 `decideStart` 断言**未执行**；
- CI：`Native tests + debug APK` job 跑 `testDebugUnitTest` + `assembleDebug`；`Instrumentation smoke` job 用 API35 模拟器跑 `connectedDebugAndroidTest`（手动触发）。

### 7.1 验收清单（本轮未执行项，禁止标记为通过）

| 项 | 状态 | 说明 |
| --- | --- | --- |
| 正式签名构建验证 | **未执行（需 keystore secrets）** | 本机无 Gradle 可用的 JDK 21 / Android SDK，未跑 Gradle；需配置 `LEMO_ANDROID_KEYSTORE_BASE64` 等 secrets，手动 `workflow_dispatch` 勾选 `build_release`，并保留 `apksigner verify --print-certs` 证据 |
| A1 真机安装 debug APK | **待真机** | 安装、启动、登录、下载落盘 |
| A2 真机存储授权（Android ≤ 9）后仍走预检 | **待真机** | 首次点下载 → 系统权限弹窗 → 授权 → 确认仍出现预检（不是直接开始下载） |
| A3 真机 OSS 预签名下载 | **待真机** | 校验 HEAD 403 后 Range GET 回退能拿到 206 并成功落盘 |
| A4 真机重定向拦截 | **待真机** | 服务端构造非白名单 host / 明文 http / 非 443 端口跳转，确认下载被拒绝 |
| A5 真机正式签名包覆盖安装/升级 | **待真机** | 签名包升级安装、版本号与签名证书核对 |

### 7.2 本机补充校验（JDK 8 手工运行，非 Gradle 门禁）

本机没有 Gradle 可用的 JDK 21 / Android SDK，但 Android 工具链自带 JDK 8，Gradle 缓存里有 JUnit 4.13.2。据此做了两步补充校验：

1. **实际 JUnit 用例**（JDK 8 + junit-4.13.2.jar，非 Gradle）：
   - `LemoDownloadProbeTest` **原文件直接编译运行：OK (7 tests)**；
   - `LemoDownloadPolicyTest` 仅把既有用例里的 Java 11 语法 `"x".repeat(300)` 临时改成 JDK 8 等价 helper（其余逻辑不动）：**OK (8 tests)**；
2. **Probe 源码等价断言**：`LemoDownloadProbe.java` 原文 + `LemoDownloadPolicy` 的 `Set.of(...)` 临时替换为等价 `HashSet`（仅为 JDK 8 语法），20/20 PASS；
3. **桩编译**：用最小 Android API 桩 + JDK 8 编译真实 `LemoDownloader.java` 通过；`LemoPolicyInstrumentationTest` 用桩 Runner 在 JVM 上 **OK (2 tests)**。这只是签名/语法检查，**不是 Android SDK 编译，也不生成 APK**。

覆盖到的关键断言：

- OSS 预签名 URL：HEAD 403（`x-oss-err-code: SignatureDoesNotMatch`）→ 自动 `Range: bytes=0-0` GET 206；`finalUrl` 正确、`contentLength=292760`（取自 `Content-Range`）、`mimeType=model/gltf-binary`，请求顺序确认为 `HEAD → GET`；
- 重定向：允许的 2 跳链成功；非白名单 host、明文 http、非 443 端口均被拒绝；5 跳允许、6 跳拒绝；
- 纯函数：`decideStart` 未授权 `REQUEST_PERMISSION` / 已授权 `PREFLIGHT` / 过期 `REJECT`；`canEnqueue` 正例与 0 字节、超限反例；`fileNameFromUrl` 取终态 URL。

该结果只证明纯 JVM 逻辑与 HTTP 行为，**不能替代** `./gradlew testDebugUnitTest`（JDK 21 / AGP 真实编译）、APK 构建和真机验证；后者仍未执行。

## 8. 构建与安装

| 项 | 结果 |
| --- | --- |
| debug APK | 3,892,526 bytes；SHA-256 `C42547AC942CA5B406C5E589AC6D227321EB71A32971C28B96ED5A05C4CD3F78`；安装 Android 16/API36 成功 |
| unsigned release | 2,962,249 bytes；SHA-256 `B315BC78196079FF15107E4117304076EB6DC0684720B39524D9469A7A9DD653`；`assembleRelease` 成功 |
| signed release（临时测试 keystore） | 3,007,150 bytes，versionCode=42/versionName=0.1.42；`apksigner` 验证 `CN=LEMO Test`；**不是生产签名包** |
| 网站 | `tsc --noEmit` 0 错；`vitest` 744 passed / 34 skipped；`next build` 成功 |
| Android CI | 见 PR #105 Checks；Android workflow 独立构建，不触发网站 CI |

## 9. 联合验证 PR #103 / #104 / #105 / #106

- 已 rebase 到含 PR #103/#104 的 origin/main；
- PR #103 的 `DrawerDragRenderGate` 仍在工作台代码中；其 `frameloop=never` 只在 `drawerDragging=true` 生效，不是本次空白根因；
- PR #104 的首屏/懒加载改动不影响壳层；网站全量测试与构建通过；
- PR #106 的公开路径分页化只改服务端/列表，壳层仍加载同一 URL；本轮在含 #106 的
  origin/main 上重跑 `tsc`、734 项测试和 `next build`，全部通过；
- R01 修复只改 `PartMesh` 的 reduced-motion 可见性，未改 PR #103 的拖动性能逻辑，也未重新设计 UI。

## 10. 真实 Android 设备测试清单（待真机；本轮未执行）

- [ ] Android 10/12/14/15/16 各一台，覆盖 3 键/手势导航、刘海/挖孔
- [ ] 系统设置开启「移除动画」，进入 `/build/lm01` 确认模型可见
- [ ] 登录 → 杀进程 → 重启，确认会话；退出登录后不自动回登录态
- [ ] 相册选图/拍照上传，确认压缩后上传成功；文件管理器选 `.glb/.stl` 上传成功
- [ ] 模型下载：系统 Downloads/LEMO 可见、可打开；弱网/签名过期提示
- [ ] 模型下载：Android 9 及以下首次授权存储权限后，仍先预检再入队（A2）
- [ ] 模型下载：OSS 预签名 URL 的 HEAD 403 → Range GET 回退成功（A3）
- [ ] 模型下载：非白名单/明文/非 443 端口重定向被拒绝（A4）
- [ ] 3D：旋转、缩放、播放、总览、结构切换；后台切回不白屏
- [ ] 断网/恢复网络；403/404/500 不被离线页覆盖
- [ ] 外链在系统浏览器打开；返回 App 状态不丢；自动弹窗不打开
- [ ] 键盘弹起时输入框/发送按钮可见；返回键行为正确
- [ ] Android System WebView 版本低于 80 时 errorPath 生效；更新后可恢复
- [ ] 正式签名包覆盖安装/升级（A5，需 keystore secrets，本轮未执行）

## 11. 剩余风险

1. **真实上传/注册未验证**：没有隔离测试账号、OSS 测试桶和可收信邮箱；未向生产写入。需要测试环境凭据后补验图片上传、GLB 上传和 Turnstile 注册。
2. **R04 未强制崩溃**：恢复逻辑代码完成，但未制造真实 renderer crash；需真机验证恢复次数与重复弹窗。
3. **下载重定向为预检（降低但不消除）**：预检逐跳校验并把**终态 URL**交给 DownloadManager；入队后 DownloadManager 仍可能自行跟随服务端返回的进一步重定向（壳层不可观测），该 TOCTOU 窗口未消除，也未替换为完全自管下载器。
4. **本轮未执行的本机验证**：无 Gradle 可用的 JDK 21 / Android SDK，未跑 Gradle、未构建 APK、未连真机；新增单测与授权回归由 CI 与后续真机清单（A2–A4）兜底。
5. **子资源主机白名单**：为保留 CDN/OSS/Turnstile 未硬编码 HTTPS 主机；桥安全由主框架 origin + 外部浏览器策略保证。
6. **iOS**：Windows 未构建，按 `IOS_PLAN.md` 在 macOS 验证。
7. **CI instrumentation**：依赖 GitHub 托管模拟器，首次运行可能较慢；失败需看 UTP 报告。
