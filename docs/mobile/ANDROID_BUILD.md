# LEMO App V0.1 · Android 构建与架构说明

## 1. 目标与边界

V0.1 只把现有 `https://lemo67.com` 移动端页面放进 Capacitor 容器，验证 Android 真机可用性。

- **不重写前端**：没有第二套 React/Vue/Flutter/RN 页面。
- **不改现有业务逻辑**：登录、上传、下载、3D 仍由线上 Next.js + PocketBase + OSS 处理。
- **不影响网站部署**：`mobile/` 独立 `package.json`、独立 Gradle 工程、独立 CI workflow；
  根目录 `package.json`、`next.config.mjs`、Docker/Caddy 均未改动。
- **唯一前端兼容改动**：模型上传 `accept` 增加 `application/octet-stream`，原因见 §7。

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
| `MainActivity.java` | 系统栏/inset、启动遮罩、返回键、键盘、WebView 设置、下载权限回调 |
| `LemoWebViewClient.java` | 下载拦截、离线页、阻止 file/content 导航、渲染进程崩溃兜底 |
| `LemoWebChromeClient.java` | 保留 Capacitor 文件选择器；`target=_blank` 外链交给系统浏览器 |
| `LemoDownloader.java` | 把 `.glb/.stl` 下载落到系统 DownloadManager |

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

- 白名单只用于**页面导航**。`api.lemo67.com`、`assets.lemo67.com` 等是子资源请求，
  不进入 WebView 页面上下文。
- 外站链接（设计师小店、备案查询）由 `LemoWebChromeClient` / Capacitor
  `launchIntent` 交给系统浏览器；外部页面不会获得 `window.Capacitor` 桥。
- 没有安装 `@capacitor/filesystem`、`camera`、`contacts`、`share`、`browser` 等插件。
- `CapacitorHttp`、`CapacitorCookies` 显式关闭；`allowMixedContent=false`。
- WebView 禁止 `file://` / `content://` 导航；Release 禁止调试、禁止明文流量。
- 模型下载只接受：
  - `lemo67.com` 及其子域；
  - `lemo-mods-hb2.oss-cn-beijing.aliyuncs.com`；
  - 且路径以 `.glb` / `.stl` 结尾，或响应头为 `attachment` / `application/octet-stream`。

## 6. 开发/正式配置

| 项 | development（默认） | production |
| --- | --- | --- |
| `LEMO_APP_PROFILE` | 不设 / `development` | `production` |
| 加载地址 | 默认线上，可 `LEMO_APP_URL` 指向本机 | 强制 `https://lemo67.com/` |
| cleartext | 仅本机 URL 时允许；debug Manifest 放行 | 禁止 |
| WebView 调试 | 开 | 关 |
| applicationId | `com.lemo67.app.debug` | `com.lemo67.app` |
| 版本名 | `0.1.0-dev` | `0.1.0` |

`assembleRelease` 通过 `verifyReleaseConfig` 检查 `capacitor.config.json`：地址、cleartext、
调试开关、开发白名单任一不合规即失败，防止开发配置误发。

## 7. 前端兼容性改动（全部）

| 文件 | 改动 | 原因 | 风险 |
| --- | --- | --- | --- |
| `src/app/publish/mod-part/page.tsx` | 模型文件 `accept` 增加 `application/octet-stream` | Android SAF 按 MIME 过滤；部分文件管理器把 `.glb/.stl` 报成 octet-stream，原先选不中 | 仅放宽选择器过滤；`pickModel` 仍按 `.glb/.stl` 扩展名、大小、非空校验，浏览器端行为不变 |
| `src/features/build/useBuildSession.ts` | WebGL 探测从 `webgl2 \|\| webgl` 收紧为仅 `webgl2` | three r186 只支持 WebGL2；原逻辑在只有 WebGL1 的设备会误判可用，进入 3D 后抛错；收紧后回退现有 2D 色块层 | 仅影响"只有 WebGL1"的旧设备：从崩溃变为 2D 回退；支持 WebGL2 的浏览器/WebView 无变化 |

**没有改**：登录/会话、上传接口、下载取链、3D 渲染代码、布局、CSS、图片、导航结构。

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
- `npm ci` → `npx cap sync android` → `./gradlew assembleDebug`；
- 上传 `lemo-android-debug` artifact（14 天）；
- `workflow_dispatch` 勾选 `build_release` 时构建 production release（无签名则 unsigned）。

### 常见问题

| 现象 | 处理 |
| --- | --- |
| `Could not find installation of TypeScript` | `capacitor.config.ts` 需要 `typescript`，已列入 devDependencies；执行 `npm ci` |
| Gradle wrapper 下载超时 | 公司/代理网络下给 `GRADLE_OPTS` 增加 `-Dhttps.proxyHost/-Dhttps.proxyPort`，或预置 wrapper 缓存 |
| `release` 报地址/调试配置不合规 | 先 `LEMO_APP_PROFILE=production npx cap sync android` 再 `assembleRelease` |
| 真机 3D 黑屏/崩溃 | 确认设备支持 WebGL2；V0.1 `LemoWebViewClient` 在渲染进程被回收时提供重载对话框 |

## 9. 已知限制

- 站点顶栏本身没有顶部 safe-area padding；原生层用 WebView padding 规避，属于壳层适配，
  不需要改线上 CSS。
- 3D 工作台依赖 WebGL2 与硬件加速；低端机/模拟器 SwiftShader 可能较慢。
- 下载落在系统 `Downloads/LEMO/`，由系统通知栏展示进度；V0.1 不做 App 内下载列表。
- 未做推送、深链、应用内更新、崩溃上报，均列入后续版本。
