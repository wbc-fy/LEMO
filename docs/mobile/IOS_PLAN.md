# LEMO App · iOS 适配计划（V0.2 起）

V0.1 在 Windows 环境只交付 Android 技术验证版。iOS 不在 Windows 上生成半成品工程：
Capacitor iOS 工程必须由 macOS/Xcode 编译、签名和真机验证，提前提交未经编译的 `ios/`
目录会制造"看起来支持、实际不可用"的假象。本文件给出可直接执行的适配路径。

## 1. 前置条件

- macOS 14+，Xcode 16+（Capacitor 7 基线）
- CocoaPods 1.16+
- Apple Developer Program 账号与 App ID
- Node.js 20+（与 Android 共用 `mobile/`）

## 2. 生成工程

在 macOS 上、`mobile/` 目录：

```bash
npm ci
npx cap add ios
LEMO_APP_PROFILE=production npx cap sync ios
npx cap open ios
```

`capacitor.config.ts` 已与平台无关，iOS 会复用同一份远程 URL、白名单和离线页配置。
Bundle ID 使用 `com.lemo67.app`；开发包另设 `com.lemo67.app.debug` 方案（与 Android 对齐）。

## 3. 必须逐项验证的 WKWebView 差异

| 能力 | Android 现状 | iOS 风险 | 计划 |
| --- | --- | --- | --- |
| 登录持久化 | localStorage `lemo.pb.auth`，重启保留 | WKWebView 的 ITP/存储清理策略与 Safari 不同；长期未访问可能被驱逐 | 真机冷启动 + 杀进程 + 7 天模拟；必要时增加 Keychain 持久化适配（只存 PocketBase auth token，不改业务） |
| 图片上传 | Capacitor 文件选择器 + 压缩 | `accept` 过滤、HEIC 转码、相机/相册权限 | 真机相册与拍照；确认 HEIC 压缩后仍可上传 |
| 模型上传 | SAF + octet-stream 兼容 | iOS 文件 App 对 `.glb/.stl` MIME 识别不同 | 复用 `application/octet-stream` accept；Files App 选取验证 |
| 模型下载 | DownloadManager 落 `Downloads/LEMO/` | WKWebView 无 DownloadManager；`window.location.href` 可能只预览/空白 | iOS 14.5+ 用 `WKNavigationDelegate` 的 `.download` 策略 + `WKDownloadDelegate` 落 Documents，或加最小下载桥；不改站点取链逻辑 |
| 3D 工作台 | WebGL2 + 硬件加速 | WKWebView WebGL2 可用，但内存上限更严格，后台恢复会丢上下文 | 真机 iPhone SE/15 验证；补 `webglcontextlost` 恢复与低内存降级 |
| 外链 | 系统浏览器 | `target=_blank` 在 WKWebView 默认同窗口/无响应 | 用 `WKNavigationDelegate` 对非白名单 host 调 `UIApplication.open` |
| 状态栏/安全区 | 原生 inset padding | 刘海/灵动岛/Home Indicator | 用 `additionalSafeAreaInsets` 或容器 padding；保持 `viewport-fit=cover` |
| 键盘 | adjustResize + IME inset | 键盘避让、`position: fixed` 输入框 | 真机逐页验证；必要时启用 Capacitor Keyboard `resize: native` |
| 离线页 | `server.errorPath` + 自定义错误处理 | WKWebView 错误回调时机不同 | 复用 `offline.html`，在 `didFailProvisionalNavigation` 加载本地页 |
| Turnstile | 第三方 cookie 放行 | ITP 限制 iframe 存储 | 注册页真机验证；失败时按站点既有降级文案处理，不绕验证 |

## 4. 原生桥与白名单

- 沿用 `server.allowNavigation` 的 `lemo67.com` / `www.lemo67.com`；站外链接交给
  `UIApplication.open`，不进入 WKWebView。
- iOS 14+ 可启用 `limitsNavigationsToAppBoundDomains`，并在 `Info.plist` 的
  `WKAppBoundDomains` 写入 `lemo67.com`；启用后需回归所有站内跳转。
- 不引入 Filesystem/Camera/Contacts 等插件；下载若必须落盘，单独实现最小 WKDownload，
  仅允许 LEMO 域名与 OSS 桶的 `.glb/.stl`。
- 关闭 `NSAllowsArbitraryLoads`；只保留系统默认 ATS。

## 5. 发布链

1. Xcode Archive → TestFlight 内测（至少 10 台设备、iOS 16/17/18 覆盖）。
2. 修复 WKWebView 差异后，再走 App Store 审核。
3. 审核材料：隐私政策、用户生成内容举报/拉黑说明、账号删除入口（站点已有）、
   `PrivacyInfo.xcprivacy`（当前无跟踪、无第三方广告 SDK）。
4. 版本节奏：iOS 与 Android 共用 `LEMO_APP_PROFILE` 配置；App 只做壳层发版，
   页面功能仍随网站发版，不需要每次前端改动都提审。

## 6. 验收清单

- [ ] 冷启动进入线上首页，视觉与移动端 Safari 一致
- [ ] 登录成功；杀进程/重启 App 后仍登录；退出后不自动登录
- [ ] 发帖选图、压缩、上传成功；模型 `.glb`/`.stl` 可选可传
- [ ] 模型下载落到文件 App 可访问位置，文件名/大小正确
- [ ] 3D 工作台可旋转/缩放/换件；后台切回不白屏
- [ ] 外链在 Safari 打开，返回 App 后页面状态不丢
- [ ] 状态栏/灵动岛/Home Indicator 不遮挡顶栏与底栏
- [ ] 键盘弹起时输入框与发送按钮可见
- [ ] 断网显示本地离线页，恢复网络后可重试
- [ ] TestFlight 构建可安装，无崩溃/白屏

## 7. 预估

| 阶段 | 工作 | 预估 |
| --- | --- | --- |
| M1 | macOS 生成工程、跑通首页/登录/3D | 1–2 天 |
| M2 | 下载、上传、外链、键盘、安全区适配 | 2–4 天 |
| M3 | 真机矩阵回归、TestFlight | 2–3 天 |
| M4 | 审核材料与首发 | 按审核周期 |

V0.1 的 Android 壳层结构（配置、离线页、白名单、原生类分层）可直接复用到 iOS，
不需要重新设计前端。
