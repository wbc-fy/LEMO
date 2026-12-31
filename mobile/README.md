# LEMO Mobile

在 mobile 目录运行 npm run android:global 即以 LEMO_APP_TARGET=global 复用正式壳，目标为 https://lemo67.net。默认 cn 沿用 https://lemo67.com。同步与 Gradle 构建必须选同一目标。每包只信任一个主域，保留共享展柜 API 和下载白名单。两者包名相同，不能并装。下文调试预览仍单独适用。

国际正式壳通过站内固定的原站授权链接打开临时网页窗口，窗口没有原生桥。核对乐模号后沿用网页确认和一次性换票，回到原窗口验证两端身份。关闭或交接失败可重新进入。正式登录仍需在真机核验，不能仅以单测代替。

**下列说明针对安卓原生调试预览。** 0.5.3 预览包沿用 `com.lemo67.app.debug`，保持升级时的本机数据。没有国内版安装包、地区推断或切换开关。正式发布的旧版容器本轮不切换。

0.5.4 起，进入「我 → 后台同步设置」，或在展柜有待同步内容时点「已存本机 · 后台同步设置」。页面提供本机对应的设置路径、当前账号的待同步数量和可读取的系统状态。点按钮后由本人调整，返回时重新读取系统状态。厂商的启动开关需在手机上核对。草稿需要主动提交，冲突记录需要本人处理。

账号、模型库、展柜、图片和迁移检查仍由原服务提供。国际社区与私信走单独的浏览器会话。点首页的「国际社区」后，App 只向原账号接口查询开通状态。服务未启用、地址不符、账号受限或离线时留在 App。符合条件后由固定入口 `https://lemo67.com/community` 在浏览器中完成账号核对、授权与换票。「我」中的授权管理走 `/community?manage=1`。页面需要网页双版功能和国际站已部署。浏览器账号可能不同，使用前请核对，退出 App 不会退出浏览器。

应用不向国际社区传递当前账号凭据、展柜或待上传内容。勿将社区域名加入 Capacitor 桥白名单，勿将原 API 或旧版存储来源整体改到国际站。

[安卓第四阶段专项验收](../docs/mobile/NATIVE_PHASE4.md)记录独立测试包、真机断网和模拟器锁屏、省电与重启测试。原生预览版在提交时登记跨重启恢复任务，首次解锁后核对待办。断网时即使 VPN 接口还在，也会检查是否有可用底层网络。若手机限制了后台运行，请联网打开应用并等待待同步标记消失，无需重新入柜。

Android 调试包提供 [Kotlin + Jetpack Compose 原生入口与本机迁移检查](../docs/mobile/NATIVE_PHASE1.md)、[原生登录、Room 离线展柜](../docs/mobile/NATIVE_PHASE2.md)和[拍照入柜、离线编辑与自动同步](../docs/mobile/NATIVE_PHASE3.md)。第一次请联网登录并等待展柜同步。草稿留在本机，提交后会写入当前账号的真实展柜。调试包与正式包分开安装，不能互读数据。

正式包继续使用受控 Capacitor 容器加载线上移动端：

```
WebView → https://lemo67.com  （现有 Next.js 站点）
```

## 目录

| 路径 | 用途 |
| --- | --- |
| `capacitor.config.ts` | 远程 URL、域名白名单、开发/正式配置分离 |
| `www/` | 仅本地兜底页：`offline.html` 与极小 `index.html` |
| `android/` | Capacitor Android 原生工程与壳层 Java 代码 |
| `assets/` | 1024 图标、启动图源文件 |
| `scripts/generate-assets.mjs` | 以 `public/brand/lemo-m15.svg` 为源生成网站与 App 图标、启动图。先在仓库根目录运行 `npm ci`，再运行 `npm --prefix mobile run assets`。产物随代码提交。 |

## 环境

- Node.js ≥ 22（CI 使用 22）
- JDK 21
- Android SDK Platform 35 / Build-Tools 35.0.0
- Android Studio（可选）

## 快速开始

```bash
cd mobile
npm ci
npx cap sync android
cd android
./gradlew assembleDebug
```

产物：`mobile/android/app/build/outputs/apk/debug/app-debug.apk`。

Windows：

```powershell
cd mobile
npm ci
npx cap sync android
cd android
.\gradlew.bat assembleDebug
```

## 两套配置

| 配置 | 触发 | 加载地址 | 调试 | applicationId |
| --- | --- | --- | --- | --- |
| development | 默认 | `https://lemo67.com`，可用 `LEMO_APP_URL` 指向本机 | WebView 调试开 | `com.lemo67.app.debug` |
| production | `LEMO_APP_PROFILE=production` | 固定为目标站 HTTPS 根地址 | 关闭 | `com.lemo67.app` |

正式构建：

```bash
LEMO_APP_PROFILE=production npx cap sync android
cd android && ./gradlew assembleRelease
```

`assembleRelease` 会校验 `capacitor.config.json`：地址必须是目标站 HTTPS 根地址、禁止
cleartext、禁止 WebView 调试、白名单严格为两个 LEMO host、关闭 WebView 调试/混合内容/
CapacitorHttp/CapacitorCookies，并校验 minWebViewVersion 与版本名；不满足直接失败。

## 签名与版本

本地 release：

```bash
LEMO_ANDROID_KEYSTORE=/path/to/release.jks \
LEMO_ANDROID_KEYSTORE_PASSWORD=... \
LEMO_ANDROID_KEY_ALIAS=... \
LEMO_ANDROID_KEY_PASSWORD=... \
LEMO_APP_VERSION_CODE=42 LEMO_APP_VERSION_NAME=0.1.42 \
./gradlew assembleRelease
```

CI 使用 `LEMO_ANDROID_KEYSTORE_BASE64`（base64 后的 keystore）解码到临时目录，构建后
`apksigner verify`，`if: always()` 删除。不要提交 keystore。

## 域名与桥接边界

- `server.allowNavigation` 只放行目标站主域名（开发配置额外放行
  `10.0.2.2` / `localhost` / `127.0.0.1`）。
- 主框架外链交给系统浏览器（仅 HTTPS），`javascript/file/content/data` 不进入 WebView；自动弹窗关闭。
- 设计师小店、备案查询等站外页面拿不到 Capacitor 桥。
- 未安装文件系统、相机、通讯录、剪贴板等插件；`CapacitorHttp` / `CapacitorCookies` 关闭。
- WebView 禁止 `file://` / `content://` 页面、禁止混合内容、Release 关闭调试；
  最低 WebView 版本 80。
- 模型下载只接受 LEMO 两个下载域名（`mods.lemo67.com` 与 OSS 桶）的 `.glb` / `.stl`，并检查
  签名过期、逐跳重定向、文件名和重复点击；授权后仍必须重新预检。

## 原生适配

- 状态栏/导航栏透明 + 浅色图标，WebView 通过原生 inset padding 避开状态栏、刘海和手势条。
- `windowSoftInputMode=adjustResize` + IME inset 让键盘顶起页面。
- 返回键优先 WebView 历史；根页面双击退出。
- 启动屏与 WebView 首屏遮罩使用统一品牌色。
- 主文档网络失败加载本地 `offline.html`；403/404 不覆盖站点错误页。
- 渲染进程崩溃/被系统回收时销毁失效 WebView，10 分钟内最多自动恢复 2 次。

## 版本检测与反馈

手动签名构建选择 release_target，global 和 cn 沿用同一版本号序列。工作流验证签名与版本后将 APK 和清单放在同一制品中，没有站点上传步骤。未发布时国际清单保持 available 为 false。更新时先核对安装包再更新对应清单，避免指向不可用版本。

App 启动首屏完成后后台读取当前目标站清单，国内为 `/app-version.json`，国际为 `/app-version-global.json`（5s 超时、64KB 上限、仅 HTTPS）。
`latestVersionCode` 大于当前 `BuildConfig.VERSION_CODE` 时弹原生对话框：

- 去下载：只打开 `当前目标站 HTTPS 地址` 的 `updateUrl`；
- 问题反馈：打开 `feedbackUrl`（默认 `/help`）；
- 稍后：关闭，不阻塞使用。

网络失败/JSON 非法/外域 URL 均静默忽略；不上报设备标识或用户行为。

## 测试

```bash
cd android
./gradlew testDebugUnitTest          # 策略 + 预检（本地 HttpServer）JVM 单测
./gradlew connectedDebugAndroidTest  # 策略冒烟（需模拟器/真机）
```

详细说明、测试记录与 iOS 计划见 [docs/mobile/](../docs/mobile/)。

## 安卓展柜本地保存

新增藏品时，WebView 将资料和最多九张处理后的照片写入 IndexedDB，事务完成后即可返回展柜。原生 CabinetQueue 按账号接收照片，写入应用私有文件和 SQLite。CabinetUpload 在后台发送，重试时按账号与藏品 ID 核对已有照片。前端确认云端结果、同步改件标签后清理待办。

后台上传依赖当前登录会话。切换账号会暂停原账号任务。系统限制后台活动、强行停止应用或登录过期时，重新打开应用并登录原账号后可继续。同步完成前请勿清除应用数据或卸载。调试包使用独立存储，连接本机服务时需要保留 USB 端口转发。
