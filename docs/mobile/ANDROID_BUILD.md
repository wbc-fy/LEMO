# LEMO App V0.1 · Android 构建与架构说明

## 1. 目标与边界

V0.1 只把现有 `https://lemo67.com` 移动端页面放进 Capacitor 容器，验证 Android 真机可用性。

- **不重写前端**：没有第二套 React/Vue/Flutter/RN 页面。
- **不改现有业务逻辑**：登录、上传、下载、3D 仍由线上 Next.js + PocketBase + OSS 处理。
- **不影响网站部署**：`mobile/` 独立 `package.json`、独立 Gradle 工程、独立 CI workflow；
  根目录 `package.json`、`next.config.mjs`、Docker/Caddy 均未改动。
- **前端兼容改动**：模型上传 `accept` 增加 `application/octet-stream`、工作台 WebGL 探测收紧为
  `webgl2`、`PartMesh` 的 reduced-motion 可见性修复；原因见 §7。没有重新设计 UI。

## 2. 技术选型

| 项 | 选择 | 原因 |
| --- | --- | --- |
| 容器 | Capacitor 7.6.11 | 原生工程可控；支持 `server.url` 远程加载；插件面可裁剪 |
| Android | compileSdk/targetSdk 35，minSdk 23 | Capacitor 7 基线；覆盖 Android 6+ |
| Java | 21 | Capacitor 7 Android 模块要求 |
| 构建 | Gradle 8.11.1 + AGP 8.7.2 | Capacitor 7 模板锁定版本 |
| 加载方式 | 远程 HTTPS URL | 复用线上 UI/接口/OSS/Worker，不产生第二套发布链 |

没有采用 iframe、PWA 或本地打包 `out/`：iframe 无法可靠承载登录、上传与 3D；
本地打包会把前端发布与 App 发版耦合，违背"保留现有部署"的约束。

## 3. 启动链路

1. `MainActivity` 继承 `BridgeActivity`，由 Capacitor 读取 `capacitor.config.json`。
2. `server.url=https://lemo67.com/`，WebView 直接加载线上站点。
3. `server.errorPath=offline.html` 指向 `www/offline.html`；主文档网络失败时
   `LemoWebViewClient.onReceivedError` 加载本地离线页。
4. 原生启动遮罩 `view_splash.xml` 覆盖远程首屏白屏，`onPageFinished` 后淡出。
5. 首屏完成后，站点仍按自己的 Next.js 路由运行。

### 原生类职责

| 文件 | 职责 |
| --- | --- |
| `MainActivity.java` | 系统栏/inset、启动遮罩、返回键、键盘、WebView 设置、下载权限、渲染进程恢复 |
| `LemoWebViewClient.java` | 导航/协议策略、下载拦截、离线页、HTTP 错误语义、渲染进程回调 |
| `LemoWebChromeClient.java` | 保留 Capacitor 文件选择器；仅用户手势的 `target=_blank` 外链 |
| `LemoSecurityPolicy.java` | 纯 Java origin/协议/主框架策略（JVM 单测） |
| `LemoDownloadPolicy.java` | 纯 Java 下载域名/扩展名/签名过期/文件名/授权决策/入队复核（JVM 单测） |
| `LemoDownloadProbe.java` | 纯 Java 网络预检：HEAD、Range GET 回退、逐跳重定向（JVM 单测，无 Android 依赖） |
| `LemoDownloader.java` | 唯一入队点：权限决策 + 预检 + 系统 DownloadManager 落盘 |

## 4. 状态栏、安全区、返回键、键盘

- **状态栏/导航栏**：透明 + 浅色图标，窗口背景 `#FAFAFA`；Android 15 强制 edge-to-edge
  时仍由原生 inset 处理。
- **安全区**：给 `android.R.id.content` 设置 `systemBars + displayCutout` 的
  `paddingLeft/Top/Right/Bottom`。站点自己的 `viewport-fit=cover` 继续生效，但 WebView
  已经位于系统栏下方，不会出现顶部被压住。
- **键盘**：Manifest `adjustResize`；`WindowInsetsCompat.Type.ime()` 作为底部 padding，
  页面可视区域缩到键盘上方。站点已有的 `interactiveWidget=resizes-content` 和
  `useKeyboardInset` 不会被原生层重复放大。
- **返回键**：优先 `WebView.canGoBack()`；离线页直接退出；根页面 2 秒内二次返回退出。
- **是否有 UI 改动**：没有新增导航、按钮或页面；仅系统级 inset 与启动/离线兜底页。

## 5. 域名白名单与原生桥限制

`capacitor.config.ts`：

```ts
server: {
  url: "https://lemo67.com/",
  androidScheme: "https",
  cleartext: false,
  allowNavigation: ["lemo67.com", "www.lemo67.com"],
  errorPath: "offline.html"
}
```

- 主框架只允许 `https://lemo67.com` / `https://www.lemo67.com`；debug 额外允许
  `10.0.2.2` / `localhost`；其他主框架外链打开系统浏览器，不进入带桥的 WebView。
- 子资源允许 HTTPS（`api/assets/mods/static.lemo67.com`、OSS、Turnstile 等）；release
  禁止明文 HTTP 与 `file/content`；不按主机名硬编码白名单，避免误杀未来合法 CDN。
- 外站链接（设计师小店、备案查询）由 `LemoWebChromeClient` 交给系统浏览器；外部页面
  不会获得 `window.Capacitor` 桥。
- 没有安装 `@capacitor/filesystem`、`camera`、`contacts`、`share`、`browser` 等插件。
- `CapacitorHttp`、`CapacitorCookies` 显式关闭；`allowMixedContent=false`。
- WebView 禁止 `file://` / `content://` 导航与文件 URL 跨域；Release 禁止调试、禁止明文。
- 旧 WebView：`android.minWebViewVersion=80`；minSdk 23，规避 Android 4.2 前
  `addJavascriptInterface` 风险。壳层 Java 禁止 Java 9+ 集合工厂（`Set.of` 等），
  由 `tests/scripts/android-api-compat.test.ts` 静态门禁。
- 主框架只允许 `https://lemo67.com`；`www` 规范到 apex，桥只注入唯一 origin。
- 下载只接受：
  - `mods.lemo67.com` 与 `lemo-mods-hb2.oss-cn-beijing.aliyuncs.com`；
  - 路径必须位于 `/mod-parts/` 且以 `.glb` / `.stl` 结尾；拒绝 userinfo、过期签名、路径穿越、非 HTTPS、非 443 端口；
  - 重定向最多 5 跳，每跳复验；子框架不能触发下载；授权后仍重新预检。

## 6. 开发/正式配置

| 项 | development（默认） | production |
| --- | --- | --- |
| `LEMO_APP_PROFILE` | 不设 / `development` | `production` |
| 加载地址 | 默认线上，可 `LEMO_APP_URL` 指向本机 | 强制 `https://lemo67.com/` |
| cleartext | 仅本机 URL 时允许；debug Manifest 放行 | 禁止 |
| WebView 调试 | 开 | 关 |
| minWebViewVersion | 80 | 80 |
| applicationId | `com.lemo67.app.debug` | `com.lemo67.app` |
| 版本名 | `0.1.0-dev` | `LEMO_APP_VERSION_NAME` 或 `0.1.0` |

`assembleRelease` 通过 `verifyReleaseConfig` 检查 `capacitor.config.json`：URL/appId/
androidScheme/cleartext/mixedContent/调试/minWebView/插件/导航白名单/errorPath/版本名任一
不合规即失败，防止开发配置误发。

签名/版本：

```bash
LEMO_ANDROID_KEYSTORE=/path/to/release.jks \
LEMO_ANDROID_KEYSTORE_PASSWORD=... \
LEMO_ANDROID_KEY_ALIAS=... \
LEMO_ANDROID_KEY_PASSWORD=... \
LEMO_APP_VERSION_CODE=42 LEMO_APP_VERSION_NAME=0.1.42 \
./gradlew assembleRelease
```

CI 使用 `LEMO_ANDROID_KEYSTORE_BASE64` 解码到 `$RUNNER_TEMP`，构建后 `apksigner` 校验，
`if: always()` 删除；版本号来自 `LEMO_APP_VERSION_CODE/NAME`。

## 7. 前端兼容性改动（全部）

| 文件 | 改动 | 原因 | 风险 |
| --- | --- | --- | --- |
| `src/app/publish/mod-part/page.tsx` | 模型文件 `accept` 增加 `application/octet-stream` | Android SAF 按 MIME 过滤；部分文件管理器把 `.glb/.stl` 报成 octet-stream，原先选不中 | 仅放宽选择器过滤；`pickModel` 仍按 `.glb/.stl` 扩展名、大小、非空校验，浏览器端行为不变 |
| `src/features/build/useBuildSession.ts` | WebGL 探测从 `webgl2 \|\| webgl` 收紧为仅 `webgl2` | three r186 只支持 WebGL2；原逻辑在只有 WebGL1 的设备会误判可用，进入 3D 后抛错；收紧后回退现有 2D 色块层 | 仅影响"只有 WebGL1"的旧设备：从崩溃变为 2D 回退；支持 WebGL2 的浏览器/WebView 无变化 |
| `src/features/build/PartMesh.tsx` | reduced motion 分支改为 `appear/fly = appearTarget`（可见=1，隐藏=0） | 旧分支把应显示零件也置 0；Android 开“移除动画”时 `prefers-reduced-motion=reduce`，预拼装工作台整场空白 | 仅修正无障碍动效分支；正常动画路径不变；已用 Playwright reducedMotion 与真实 WebView 验证 |

**没有改**：登录/会话、上传接口、下载取链、3D 相机/GLB/DRACO 代码、布局、CSS、图片、导航结构。

## 8. 构建

### 本地

```bash
cd mobile
npm ci
npx cap sync android
cd android
./gradlew assembleDebug
```

Windows 使用 `.\gradlew.bat assembleDebug`。

安装：

```bash
adb install -r mobile/android/app/build/outputs/apk/debug/app-debug.apk
```

### CI

`.github/workflows/android-app.yml`：

- 只监听 `mobile/**` 与本 workflow，不触发网站 CI；
- Ubuntu + JDK 21 + SDK 35 + Gradle 缓存；
- `npm ci` → wrapper SHA-256 校验 → `npm run sync` → `testDebugUnitTest` →
  `assembleDebug`；
- instrumentation job：API 35 模拟器跑 `connectedDebugAndroidTest`；
- 上传 `lemo-android-debug` artifact（14 天）；
- `workflow_dispatch` 勾选 `build_release` 时构建 production release；有
  `LEMO_ANDROID_KEYSTORE_BASE64` 则签名并用 `apksigner` 验证，最后删除临时 keystore。

### 常见问题

| 现象 | 处理 |
| --- | --- |
| `Could not find installation of TypeScript` | `capacitor.config.ts` 需要 `typescript`，已列入 devDependencies；执行 `npm ci` |
| Gradle wrapper 下载超时 | 公司/代理网络下给 `GRADLE_OPTS` 增加 `-Dhttps.proxyHost/-Dhttps.proxyPort`，或预置 wrapper 缓存 |
| `release` 报地址/调试配置不合规 | 先 `LEMO_APP_PROFILE=production npx cap sync android` 再 `assembleRelease` |
| `duplicate class kotlin...` | 已全局 force Kotlin 1.9.25；不要退回 1.8/1.6 混用 |
| 真机 3D 黑屏/崩溃 | 先检查 `prefers-reduced-motion`；再确认 WebGL2；恢复逻辑会销毁 WebView 后重建 |

## 9. 已知限制

- 站点顶栏本身没有顶部 safe-area padding；原生层用 WebView padding 规避，属于壳层适配，
  不需要改线上 CSS。
- 3D 工作台依赖 WebGL2 与硬件加速；低端机/SwiftShader 可能较慢。
- 下载落在系统 `Downloads/LEMO/`，由系统通知栏展示进度；V0.1 不做 App 内下载列表。
- 下载预检逐跳校验后把**终态 URL**交给 DownloadManager；DownloadManager 执行最终请求时
  仍可能自行跟随进一步重定向（壳层不可观测），存在二次重定向 TOCTOU 的理论窗口；
  逐跳预检降低但不消除风险，不等价于完全自管下载器。
- 应用内更新只做“发现新版本 → 打开下载页”，不做静默安装/差量更新；
- 未做推送、深链、崩溃上报，均列入后续版本。
- 版本检测输入是站点静态 `public/app-version.json`；发版时必须同步 `latestVersionCode`。

## 首次启动、版本与协议（2026-12-16）

- 入口为 ConsentActivity。协议随包保存在 mobile/www/policies.json，网站也从这里读取。协议修订时更新 revision，执行 npm run sync 后重新构建。新版包发现本地同意版本不一致时重新展示。旧包不会自动获得原生确认流程。
- 正式上线前由运营与法务核实运营主体、隐私和注销受理方式、数据保留与删除规则、第三方处理范围及未成年人条款。当前确认只保存在设备上，网页注册为前端勾选，未建立服务端同意记录。
- 安装包在 User-Agent 中附带 LemoAndroid/构建号/版本名，仅用于展示。版本检测比较构建号。发版时同步 public/app-version.json 的 latestVersionCode 和 latestVersionName。updateUrl 应指向站内 HTTPS 更新页，自 0.1.43 起指向官网签名 APK。

### 官网安装包发布

- 核验签名指纹与上个版本相同、包名为 com.lemo67.app、构建号递增，再把签名 APK 存在服务器 /opt/lemo-releases/android/downloads/lemo-版本名.apk。只放可公开下载的成品。Caddy 只读挂载，仓库不保存安装包。
- 保留官网版本化下载链接，旧客户端只信任主站。正式包先传到发布目录以外的同盘临时文件，验签后以新文件名原子移入 downloads，禁止覆盖已发布版本。GitHub 构建产物本身不代表发版。
- 服务器 android-cdn.path 监听该目录，android-cdn.timer 每五分钟重试。脚本核对签名、包名和版本，用 lemo-backup 内的 rclone copy 上传到 lemo-assets-hb2/downloads，再从 assets.lemo67.com 完整下载，逐字节比对成功才写入 cdn/downloads/同名.apk.sha256。主站对带标记版本返回 302，未切换版本仍从本机下载。验证公网下载与旧版覆盖安装后再发布 app-version.json。
- 安装时确认服务器有 apksigner、aapt、curl、Docker 和可写资源桶的 lemo-backup。独立工具可放在 /opt/lemo-releases/android/tools/bin。把 scripts/ops/android-cdn.sh 安装为 /usr/local/libexec/lemo-android-cdn（0755），同名 service、path、timer 安装到 /etc/systemd/system。执行 systemctl daemon-reload、systemctl enable --now android-cdn.path android-cdn.timer 和 systemctl start android-cdn.service。检查 journalctl -u android-cdn.service 及下游下载，再验证并热加载 Caddyfile。
- 回滚时先停 android-cdn.path、android-cdn.timer 和 android-cdn.service，再移走对应标记。原下载地址立即恢复本地文件，无需切换清单。修正后重新启动监听、定时器和服务。
- 已安装用户下次启动可选择更新，最低支持版本保持不变。网站用户在「关于乐模」点击「检查更新」后可获取安装包。
- 官网可先部署兼容页面，Android 包独立发布。回滚网站时已安装包继续使用随包协议。验证时还要覆盖无网络、系统手势与三键导航、键盘、长列表边缘滑动和横竖屏切换。

## 移动端交互与账号验收（2026-12-16）

- 首页左右划切换频道，顶部短下拉展开频道栏，发现流及改件市场长下拉刷新。二级页从左侧 18–48 CSS 像素处右划触发原返回按钮。系统边缘、横向列表、输入框、抽屉、图片查看器与 3D 工作台保留各自手势。
- 离线页仅对站内公开阅读路径恢复 GET，丢弃查询与片段。普通记录查询对网络失败或 502/503/504 最多补读一次，尊重取消与 Retry-After。提交、文件上传及私信不重放。
- 注销需要先部署迁移 1799600000 与 account.pb.js 并重启 PocketBase，再上线网页。未部署接口时客户端不会调用旧删除路径。回退时先撤下页面，保持直接删除关闭，避免放宽访问权限。安装包与站点各自构建，旧壳仍可用站点功能。
- 仅用新建临时账号测试注销，覆盖取消、错误密码与成功后退出。确认历史内容保留说明与实际一致，完成运营和隐私条款审核后再发版。
