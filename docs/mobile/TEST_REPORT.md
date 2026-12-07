# LEMO App V0.1 · Android 技术验证测试报告

- 版本：`0.1.0`（debug `0.1.0-dev`）
- 平台：Android，Capacitor 7.6.11，compileSdk/targetSdk 35，minSdk 23
- 代码：`mobile/`（独立工作树，分支 `codex/mobile-app-v01`）
- 网站改动：模型上传 `accept` 增加 `application/octet-stream`；工作台 WebGL 探测收紧为仅
  `webgl2`。其余前端/后端/部署未改。
- 测试日期：2026-12-07
- **定位：Android V0.1 内测版**，仅用于受控技术验证；不是正式发布版本，不对外分发。

## 1. 结论摘要

| 项 | 结果 | 证据/说明 |
| --- | --- | --- |
| Android APK 构建 | **通过** | debug `BUILD SUCCESSFUL`；release unsigned `BUILD SUCCESSFUL` |
| APK 安装 | **通过** | Android 15/API35、Android 16/API36 模拟器 `adb install` 均 Success |
| 视觉一致性 | **通过（除 3D 画面）** | 线上页面原样加载；首页/我的/登录/发布页截图与站点移动端一致 |
| 登录持久化 | **通过** | 演示账号真实登录；force-stop 后重启仍为 `suzaku`，localStorage 仍在 |
| 图片选择/预览 | **通过** | 原生 Photo Picker 选择截图，页面生成 1080×2400 预览 |
| 模型选择 | **通过** | DocumentsUI 选择 4.56MB `sample.glb`，页面显示文件名与授权选项 |
| 模型下载 | **通过** | 点击「下载原始档」，系统 DownloadManager 落盘 `Downloads/LEMO/*.glb` |
| 3D 工作台 | **部分通过** | 改件详情页的 3D 舞台正常渲染模型；预拼装 `/build/lm01` 的 WebGL2 上下文与 4.5MB GLB 加载成功，但模拟器截图中模型画面未合成，需真机复核 |
| 离线页 | **通过** | 断网后加载本地 `offline.html`；恢复网络点「重新连接」回到站点 |
| 键盘/返回/安全区 | **通过** | 键盘顶起输入框；返回键先退 WebView 历史；顶栏/底栏避开状态栏与手势条 |
| 网站构建/部署 | **不受影响** | 根项目 `tsc`、`npm test`、`npm run build` 在新工作树全部通过 |

## 2. 审查结论

### 2.1 移动端布局

- viewport：`src/app/layout.tsx:28-37`，`viewportFit=cover`、`interactiveWidget=resizes-content`、
  `themeColor=#f5f5f5`。
- 底部安全区：`src/styles/tokens.css:73`，被 `.lm-main`、底栏、Sheet、FAB、吸底回复栏消费。
- **顶部安全区缺失**：`.lm-topbar` 没有 `env(safe-area-inset-top)`，只有 `/agent` 单独处理。
  壳层在原生侧给 WebView 加顶部 inset，避免状态栏压住顶栏；未改线上 CSS。
- 移动端主断点 960，底栏 60px；全屏路由隐藏底栏（`lib/config.ts:60-74`）。
- 无 PWA manifest / service worker；离线由本地 `offline.html` 兜底。

### 2.2 登录与会话

- `src/lib/pocketbase.ts:32,88-102`：`AsyncAuthStore` 序列化到 `localStorage["lemo.pb.auth"]`，
  `lemo.auth.choice` 区分 demo/user/out；不依赖 cookie。
- 壳层开启第三方 cookie 仅用于注册页 Turnstile iframe；PocketBase 仍走 Bearer token。
- 退出、封禁踢出、登录失败文案沿用线上逻辑，壳层不介入。

### 2.3 上传

- 图片：现有 `<input type=file>` + `compressImageFile` 链路未改；壳层保留 Capacitor
  `BridgeWebChromeClient.onShowFileChooser`，`LemoWebChromeClient` 只补 `target=_blank`。
- 模型：`publish/mod-part/page.tsx:368`；Android SAF 按 MIME 过滤，部分文件管理器把
  `.glb/.stl` 报成 `application/octet-stream`，已在该 input 的 accept 增加该 MIME；
  `pickModel` 仍按 `.glb/.stl` 扩展名、大小、非空校验。
- 本次未在生产环境点「发布」/「保存」，避免写入真实内容；选择器与预览已验证。

### 2.4 下载

- 现有唯一入口：`ModPartActions.tsx:50-57`，取限时 URL 后 `window.location.href`。
- 壳层 `LemoWebViewClient.shouldOverrideUrlLoading` 拦截模型 URL 并交给系统
  `DownloadManager`；`setDownloadListener` 只对同一模型白名单生效。
- 下载白名单（第四轮复审收紧）：域名仅 `mods.lemo67.com` 与
  `lemo-mods-hb2.oss-cn-beijing.aliyuncs.com`；路径必须以 `/mod-parts/` 开头且禁止
  `..`/反斜杠/双斜杠；类型仅 `.glb`/`.stl`；MIME 由壳层按扩展名定值，
  不再把 `attachment`/`octet-stream` 当下载许可。
- 第五轮复审：协议固定 HTTPS 且只接受默认端口/443；下载前在后台线程逐跳预检重定向
  （最多 4 跳，每一跳都必须命中同一白名单），任一跳不合格即取消下载并提示
  「下载地址不可用或跳转到非白名单站点」。系统 DownloadManager 最终仍会自行跟随
  重定向，故该预检只能降低而非消除风险，真机清单 A4 覆盖跳转用例。

### 2.5 3D 与外部源

- 工作台：`build/[modelId]` → `Viewport3D` Canvas；GLB 来自 `assets.lemo67.com`；
  DRACO 自托管 `/draco/`。
- three 0.186 仅 WebGL2；原 `useBuildSession` 用 `webgl2 || webgl` 判定（偏宽），
  已收紧为仅 `webgl2`，只有 WebGL1 的设备回退现有 2D 色块层。
- `LemoWebViewClient.onRenderProcessGone` 在渲染进程被回收时先把死 WebView 从视图树
  摘除并 `destroy`，再弹重载/退出对话框；启动屏延迟回调在 `hideSplash` 内移除。
- 外部源：`api.lemo67.com`、`assets.lemo67.com`、`mods.lemo67.com`、`static.lemo67.com`、
  `challenges.cloudflare.com`、OSS 桶域；均保持 HTTPS。

## 3. 构建与安装

环境：Windows，Node v24.16.0，Temurin JDK 21.0.13.1，Android SDK 35/build-tools 35.0.0，
Gradle 8.11.1，Capacitor 7.6.11。

```bash
cd mobile
npm ci
npx cap sync android
cd android
./gradlew assembleDebug
```

- debug：`BUILD SUCCESSFUL`；APK 见 §3.1。
- release：`LEMO_APP_PROFILE=production npx cap sync android` → `assembleRelease`，
  `verifyReleaseConfig` 通过；未配置签名，产物为 `app-release-unsigned.apk`。

### 3.1 APK 元数据

| 项 | debug | release |
| --- | --- | --- |
| 文件 | `app-debug.apk` | `app-release-unsigned.apk` |
| applicationId | `com.lemo67.app.debug` | `com.lemo67.app` |
| versionName | `0.1.0-dev` | `0.1.0` |
| minSdk / targetSdk | 23 / 35 | 23 / 35 |
| 体积 | 3,912,507 bytes | 2,957,153 bytes |
| SHA-256 | `C99D58D9B0833DA2CABAA0838479387F8420E9ADAA57C836CE96CF1A3A0CD492` | `AB736AE9DEB7BE1B14F7E2A513F7A6B3E90CD55F7FE459C96772A3BD97928917` |
| 签名 | Android Debug（v1/v2） | 无签名（需 secrets） |

`aapt dump badging`：launchable-activity `com.lemo67.app.MainActivity`，label `乐模 LEMO`。
`apksigner verify`：debug 为 `Verifies`，v1/v2 true。

安装：

```bash
adb install -r mobile/android/app/build/outputs/apk/debug/app-debug.apk
# Success
```

## 4. 功能验证

### 4.1 视觉与安全区

- 首页、`/me`、`/login`、`/publish`、`/build/lm01` 均与线上移动端一致：顶栏、底部五项导航、
  红主色、卡片/圆角/阴影未变。
- 内容区位于状态栏下方；底部导航位于手势条上方；没有新增导航或改版。
- 唯一新增视觉是壳层启动屏与本地离线页（需求 §7）。

### 4.2 登录持久化

用站点公开演示账号 `demo@lemo.local` 登录（未改密码、未发布内容）：

- 登录后进入 `/me`，localStorage：
  `lemo.pb.auth` 存在，`lemo.auth.choice="user"`，record.handle=`suzaku`。
- `adb shell am force-stop com.lemo67.app.debug` 后重新启动，导航 `/me`：
  `auth=true`、`choice=user`、`user=suzaku`，无需重登。

### 4.3 图片选择

- `/publish` 点「+ 添加图片」→ 系统 Photo Picker → 选择截图 → Add。
- 页面出现封面缩略图与「调整封面取景」；`img.src` 为 `data:image/png;base64,...`，
  自然尺寸 1080×2400。
- 未点「发布笔记」。

### 4.4 模型选择

- 将 4.56MB `sample.glb` 放入 `Downloads`；`/publish/mod-part` 点「添加 3D 文件」。
- 系统 DocumentsUI 中 `sample.glb` 可选择（`lemo-test.png` 被 accept 过滤为不可选）。
- 选择后页面显示「更换 3D 文件」、文件名 `sample.glb`、移除按钮、权属确认与授权档。
- 未上传到 OSS / 未发布。

### 4.5 模型下载

- 打开公开改件详情 `/mod-parts/ze9i23ybledw36m`，点「下载原始档」。
- 壳层拦截后，系统 DownloadManager 落盘：
  `/sdcard/Download/LEMO/ticket-vqxzl871rzfke4v.glb`（292,760 bytes）。
- 说明：文件名只取限时 URL 最后一段，扩展名强制为 `.glb/.stl`；`LEMO/` 子目录由壳层固定。
  本次复测需在收紧后的域名/路径白名单下重跑。

### 4.6 3D

- `/build/lm01`：页面标题、步骤 1/234、播放/快速/自由/跳过、板件/步骤/工具/结构均正常。
- `canvas` 存在，`getContext("webgl2")` 为 true；GLB `parts.glb` 4,561,988 bytes 已请求。
- **改件 3D 舞台通过**：打开 `/mod-parts/ze9i23ybledw36m` 的「在线 3D 体验」，
  黄色菲尼克斯头部模型正常渲染、可见（截图见本地验证证据）。
- **预拼装工作台限制**：在 Android 15/16 模拟器（WebView 124/133，host GPU）中，
  工作台截图与 `Page.captureScreenshot` 均看不到模型；改件舞台同一 WebView 能渲染，
  说明 WebGL 本身可用，问题集中在预拼装工作台的场景/合成组合。此项需要真机复核，
  不能据此宣称"工作台模型画面已验收"。
- 代码侧已做：WebGL2 严格探测、渲染进程回收重载对话框、失败时回退现有 2D 色块层。

### 4.7 离线页

- 关闭 Wi-Fi/移动数据后刷新：WebView 加载 `https://localhost/offline.html`。
- 页面显示「网络好像断开了」、当前无网络提示、登录状态不会清除的说明、「重新连接」按钮。
- 恢复网络点「重新连接」后回到 `https://lemo67.com/`，首页正常。

### 4.8 键盘与返回键

- `/login` 聚焦用户名输入框，IME 弹出；输入框、登录按钮保持在键盘上方，无被遮挡。
- 返回键先收起键盘，再按返回回到上一页（`/publish`），不直接退出 App。
- 根页面双击返回退出；离线页返回直接退出。

## 5. 网站回归

在独立工作树 `E:\LEMO-mobile` 执行：

| 命令 | 结果 |
| --- | --- |
| `npx tsc --noEmit` | 0 错 |
| `npx vitest run --pool=forks --maxWorkers=2` | **86 个文件通过、1 跳过；710 passed / 34 skipped** |
| `npm run build` | 成功（Next.js 生产构建） |

首次跑 `npm test` 时 4 个 worker 测试因未安装 `worker/node_modules` 失败、2 个脚本测试
5s 超时；执行 `npm ci --prefix worker` 并降低并发后全绿。与本次改动无关。

## 6. 已知问题

1. **模拟器 `static.lemo67.com` IPv6 故障**：Android 15/16 模拟器 IPv6 路由不可用，
   WebView/Chrome 访问静态 CDN 报 `ERR_CONNECTION_CLOSED`，页面无 CSS/JS。禁用模拟器
   IPv6 后恢复正常；这是测试环境网络问题，不是 App 代码。真机需保留 IPv6 能力测试。
2. **3D 模型画面在模拟器不可见**：见 §4.6，需真机 + 真实 GPU 复核。
3. **Release 暂无签名**：CI 未配置 secrets 时产出 unsigned APK，不能直接安装；
   debug APK 可安装。正式发布需配置 keystore secrets。
4. **未做真实发布/上传**：为避免污染生产数据，图片/模型只验证选择与预览，未提交；
   注册 Turnstile、真实 OSS 上传需在专用测试账号/测试环境补验。
5. **下载落系统 Downloads**：V0.1 不做 App 内下载列表/断点续传；由系统通知栏展示。
6. 未做推送、深链、应用内更新、崩溃上报；均列入后续版本。

## 7. 真机验收清单（V0.1 内测，待执行）

> 以下必须在**真实 Android 手机**上逐项执行并留截图/日志；模拟器结果不能替代。
> 未完成前不得把 V0.1 当作正式发布版本，也不得对外分发 APK。

| # | 场景 | 通过标准 | 证据 | 状态 |
| --- | --- | --- | --- | --- |
| A1 | 3D 预拼装工作台 | `/build/lm01` 模型画面可见、可旋转/爆炸、步骤可推进；渲染进程被系统回收后弹窗可重载 | 录屏 + `chrome://inspect` 无异常 | ☐ 待真机 |
| A2 | 注册 | Turnstile 可完成、注册后自动登录；空邮箱/重复 handle 提示正确 | 截图 + 网络请求 | ☐ 待真机 |
| A3 | 上传 | 图片与 `.glb/.stl` 从系统选择器进入表单；授权档/权属确认可提交到**测试环境** | 测试账号 + 测试桶截图 | ☐ 待真机/测试环境 |
| A4 | 授权下载 | `online/display/original` 三档按 license 拦截；仅 `mods.lemo67.com`/OSS `mod-parts/` 路径且 HTTPS 默认端口可下载；非白名单 URL、http://、非 443 端口均不触发 DownloadManager；**跳转到非白名单域名时下载被取消** | 下载记录 + 负向 URL 尝试（含 `http://`、`:8443`、302 跳转到外部域名） | ☐ 待真机 |
| A5 | 前后台恢复 | 切后台 5 分钟/锁屏后返回：登录态、页面位置、输入内容保留；WebGL 上下文可恢复或给重载入口 | 录屏 + logcat | ☐ 待真机 |

## 8. 结论

V0.1 已证明：**同一套线上移动端页面可以原样运行在受控 Android WebView 壳中**，登录持久化、
原生图片/模型选择、模型下载、离线兜底、键盘/返回/安全区均可用；网站构建与部署未被改动。
3D 画面、真实注册/上传、三档授权下载与前后台恢复需按 §7 真机清单补验，不能以模拟器结果替代。
本版本定位为 **Android V0.1 内测版**，不是正式发布版本。
